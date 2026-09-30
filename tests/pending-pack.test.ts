/**
 * The demo pack's trip through signup.
 *
 * A stranger pastes notes into /try, watches six flashcards appear, and is
 * asked to make an account. Everything between that moment and their first
 * logged-in screen runs through this module — and it runs on a value a browser
 * has been holding, unattended, for up to a week. If the read is wrong the
 * visitor doesn't see an error; they see an empty library, having been told
 * their pack would be waiting. That is the most expensive way this product can
 * fail, because it fails the one person who had already decided to try it.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  savePendingPack,
  readPendingPack,
  clearPendingPack,
  pendingPackRefusal,
  rememberClaimedPack,
  readClaimedPack,
} from "../lib/pending-pack";
import { signupDestination } from "../lib/safe-path";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const KEY = "stydra-pending-pack";
const DAY = 24 * 60 * 60 * 1000;

const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const CARDS = [
  { question: "What splits water in photosynthesis?", answer: "Photolysis, in the thylakoid." },
  { question: "Where does the Calvin cycle run?", answer: "The stroma." },
];

/** Node has no Web Storage, and the point here is what survives a round trip. */
function installStorage(): Map<string, string> {
  const store = new Map<string, string>();
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  (globalThis as { localStorage?: unknown }).localStorage = fake;
  return store;
}

let store = installStorage();
beforeEach(() => {
  store = installStorage();
});

/** Write a raw value the way a stale build or a corrupted browser might have. */
function put(value: unknown) {
  store.set(KEY, typeof value === "string" ? value : JSON.stringify(value));
}

/** An account the auth server dates `ms` from now. Negative is an older one. */
function accountMade(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

/**
 * The read as the ordinary trip makes it: a visitor pastes notes, watches a
 * pack appear, and then signs up.
 *
 * Everything above the ownership section is about the value surviving rather
 * than about whose it is, so it reads as that person.
 */
const read = () => readPendingPack(accountMade(30_000));

// ── the ordinary trip ─────────────────────────────────────────────────────
test("a pack written on /try is the pack /claim reads", () => {
  savePendingPack({ title: "Photosynthesis", flashcards: CARDS });
  const got = read();

  assert.equal(got?.title, "Photosynthesis");
  assert.deepEqual(got?.flashcards, CARDS);
});

test("clearing it means the next signup starts clean", () => {
  savePendingPack({ title: "Photosynthesis", flashcards: CARDS });
  clearPendingPack();
  assert.equal(read(), null);
});

test("a pack with no cards is never written", () => {
  // /try only offers the save panel once cards exist, but the write also runs
  // from an effect — and an empty pack in storage would send a visitor to
  // /claim to be told, on their first screen, that there was nothing to save.
  savePendingPack({ title: "Photosynthesis", flashcards: [] });
  savePendingPack({ title: "", flashcards: CARDS });
  assert.equal(store.size, 0);
});

// ── age ───────────────────────────────────────────────────────────────────
test("a pack from six days ago still comes through", () => {
  put({ title: "Photosynthesis", flashcards: CARDS, savedAt: Date.now() - 6 * DAY });
  assert.equal(read()?.title, "Photosynthesis");
});

test("a pack from eight days ago is dropped, and dropped for good", () => {
  // Someone who tried the demo last week and signs up today came for whatever
  // brought them back, not to be handed notes they've forgotten pasting.
  put({ title: "Photosynthesis", flashcards: CARDS, savedAt: Date.now() - 8 * DAY });
  assert.equal(read(), null);
  assert.equal(store.has(KEY), false, "left behind, it would be re-judged on every read");
});

test("a pack with no timestamp is treated as stale, not as brand new", () => {
  // It wasn't written by this code, so its age is unknown — and "unknown"
  // must not win a seven-day argument by default.
  put({ title: "Photosynthesis", flashcards: CARDS });
  assert.equal(read(), null);
});

// ── what a week in a browser can do to it ─────────────────────────────────
test("half a card is dropped and the rest of the pack survives", () => {
  // The shape check this replaced asked only whether flashcards was a
  // non-empty array. A card missing its answer passed, /claim inserted it,
  // and the new account's very first pack had a card that could never be
  // studied — no error anywhere, just a blank back forever.
  put({
    title: "Photosynthesis",
    flashcards: [CARDS[0], { question: "Where does the Calvin cycle run?" }, CARDS[1]],
    savedAt: Date.now(),
  });
  assert.deepEqual(read()?.flashcards, CARDS);
});

test("a card whose halves aren't text is dropped, not rendered", () => {
  // `{question: {}}` reaching React is "Objects are not valid as a React
  // child" — a white screen on the first page of a new account.
  put({
    title: "Photosynthesis",
    flashcards: [{ question: {}, answer: [] }, CARDS[0]],
    savedAt: Date.now(),
  });
  assert.deepEqual(read()?.flashcards, [CARDS[0]]);
});

test("a pack whose every card is unusable is no pack at all", () => {
  put({ title: "Photosynthesis", flashcards: [null, { question: "" }], savedAt: Date.now() });
  assert.equal(read(), null);
});

test("nothing in storage, and nothing that parses, both read as no pack", () => {
  assert.equal(read(), null);
  put("{not json");
  assert.equal(read(), null);
  put([1, 2, 3]);
  assert.equal(read(), null);
  put("null");
  assert.equal(read(), null);
});

// ── storage refusing to work at all ───────────────────────────────────────
test("private mode is a funnel that doesn't carry over, not one that breaks", () => {
  // Safari in private browsing throws on setItem. Every entry point here is
  // on the path a paying-customer-to-be is walking; none may throw.
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };

  assert.doesNotThrow(() => savePendingPack({ title: "Photosynthesis", flashcards: CARDS }));
  assert.equal(read(), null);
  assert.doesNotThrow(() => clearPendingPack());
});

// ── whose pack it is ──────────────────────────────────────────────────────
//
// The one key in this app with no account in it, because at the moment /try
// writes it there is no account to name. So the question lib/user-scope.ts
// answers out of the key has to be answered from the clock instead: a pending
// pack is made by somebody who has no account, and the account that may claim
// it is therefore one that did not exist yet.

test("the account made after the pack is the account that gets it", () => {
  savePendingPack({ title: "Photosynthesis", flashcards: CARDS });
  assert.equal(readPendingPack(accountMade(30_000))?.title, "Photosynthesis");
});

test("coming back to /try keeps the pack's own date, not today's", () => {
  // The path this whole section exists for, walked by the student it exists
  // to protect. The pack is made, the account is created, and then the
  // browser lands back on /try — the confirmation link opened in a new tab,
  // the redirect that fell back to the site root. /try shows the visitor the
  // pack this browser is still holding and writes those same cards again. If
  // that write re-dates them, the pack now comes after the account about to
  // claim it, and /claim refuses the student their own cards as a stranger's.
  //
  // The stored date is asserted and not just the outcome, because the same
  // re-stamp slid the seven-day expiry along with it: a pack could never go
  // stale while anybody kept opening the page.
  const made = Date.now() - 2 * 60 * 60 * 1000;
  put({ title: "Photosynthesis", flashcards: CARDS, savedAt: made });

  savePendingPack({ title: "Photosynthesis", flashcards: CARDS });

  assert.equal(
    JSON.parse(store.get(KEY) ?? "{}").savedAt,
    made,
    "writing the same pack again moved its date to now",
  );
  // An account made an hour ago: after the pack, before the re-write.
  assert.equal(readPendingPack(accountMade(-60 * 60 * 1000))?.title, "Photosynthesis");
});

test("renaming the pack is the same pack, and keeps its date", () => {
  const made = Date.now() - 2 * 60 * 60 * 1000;
  put({ title: "Untitled pack", flashcards: CARDS, savedAt: made });

  savePendingPack({ title: "Photosynthesis", flashcards: CARDS });

  assert.equal(JSON.parse(store.get(KEY) ?? "{}").savedAt, made);
  assert.equal(readPendingPack(accountMade(-60 * 60 * 1000))?.title, "Photosynthesis");
});

test("a different pack in the same browser is dated when it was made", () => {
  // The date is what stands in for a name on this key, so only the pack that
  // earned it may inherit it — and inheriting it is the dangerous direction,
  // not the safe one. A pack that claims to be older than it is predates more
  // accounts, which is exactly what the rule below is trying to stop.
  //
  // The shared computer again, two days on. Someone's pack is still sitting
  // in this browser; a student who made their account yesterday pastes their
  // own notes into the demo today. Their pack was made after their account
  // and must be refused — and it is, unless it quietly took the date off the
  // pack that was here before it. Same number of cards, so nothing but the
  // text of them can tell the two visits apart.
  put({ title: "Someone else's revision", flashcards: CARDS, savedAt: Date.now() - 2 * DAY });

  savePendingPack({
    title: "Mitosis",
    flashcards: [
      { question: "What separates in anaphase?", answer: "Sister chromatids." },
      { question: "What forms in telophase?", answer: "Two nuclear envelopes." },
    ],
  });

  assert.equal(readPendingPack(accountMade(-DAY)), null, "a new pack wore an older pack's date");
  assert.equal(readPendingPack(accountMade(30_000))?.title, "Mitosis");
});

test("only the same cards are the same pack — a near miss is a new visit", () => {
  // What "the same cards" has to mean for the date to be worth anything.
  // Same questions under different answers is a different pack; so is one
  // that merely starts with these cards, which is also every write while the
  // stream is still arriving. Each of them is dated now, and an account that
  // already existed is refused.
  const nearMisses = [
    CARDS.map((c) => ({ ...c, answer: "Something else entirely." })),
    [...CARDS, { question: "What is ATP for?", answer: "The cell's spending money." }],
  ];

  for (const [i, flashcards] of nearMisses.entries()) {
    store.clear();
    put({ title: "Someone else's revision", flashcards: CARDS, savedAt: Date.now() - 2 * DAY });

    savePendingPack({ title: "Photosynthesis", flashcards });

    assert.equal(readPendingPack(accountMade(-DAY)), null, `near miss ${i} inherited the date`);
  }
});

test("an account that already existed was never the visitor who made this pack", () => {
  // The shared school computer. A stranger pastes their revision into the
  // demo, watches the cards appear, doesn't sign up, and walks away. The key
  // holding those notes has nobody's name on it, so for a week it answered to
  // whoever asked next — and the student who sits down and signs in is handed
  // a banner saying the pack is theirs and a button that copies it into their
  // account. They have had that account for a month. They were not here.
  savePendingPack({ title: "Someone else's revision", flashcards: CARDS });
  assert.equal(readPendingPack(accountMade(-30 * DAY)), null);
});

test("a browser clock a few minutes fast doesn't cost the visitor their pack", () => {
  // `savedAt` is this device's clock and `created_at` is the auth server's, so
  // this is the one comparison in the module that crosses two of them. A device
  // running three minutes ahead stamps the pack into the future, and the signup
  // ninety seconds later then looks like it came first.
  put({ title: "Photosynthesis", flashcards: CARDS, savedAt: Date.now() + 3 * 60_000 });
  assert.equal(readPendingPack(accountMade(0))?.title, "Photosynthesis");
});

test("the room left for a wrong clock is minutes, not hours", () => {
  // Nothing is destroyed by refusing: the notes are still in whatever the
  // visitor pasted them from, one paste from being a pack again. That is the
  // cheaper of the two mistakes on offer, so the window in which a stranger's
  // pack can still reach an account that already existed is kept narrow — and
  // a device ten minutes out is not a synced device drifting, it is a clock
  // somebody set.
  for (const fast of [10 * 60_000, 60 * 60_000, 6 * 60 * 60_000]) {
    put({ title: "Photosynthesis", flashcards: CARDS, savedAt: Date.now() + fast });
    assert.equal(
      readPendingPack(accountMade(0)),
      null,
      `a clock ${fast / 60_000} minutes fast was taken at its word`,
    );
  }
});

test("an account this can't date is not an account it hands a pack to", () => {
  savePendingPack({ title: "Photosynthesis", flashcards: CARDS });
  for (const nobody of [null, undefined, "", "yesterday"]) {
    assert.equal(
      readPendingPack(nobody),
      null,
      `dated an account from ${JSON.stringify(nobody)}`,
    );
  }
});

test("somebody else's pack is refused, not thrown away", () => {
  // The visitor who made it may still come back and create the account it was
  // being kept for. Deleting it on the way past would be one person's sign-in
  // destroying another person's work — the same bug this section is about,
  // pointed the other way.
  savePendingPack({ title: "Photosynthesis", flashcards: CARDS });

  assert.equal(readPendingPack(accountMade(-30 * DAY)), null);
  assert.equal(store.has(KEY), true, "a stranger signing in deleted the visitor's pack");
  assert.equal(readPendingPack(accountMade(30_000))?.title, "Photosynthesis");
});

test("the date reaches the banner from the auth server, three files away", () => {
  // The banner's entire judgement is this one value, and it is read three files
  // from where it is used: getUser() in the landing page, a prop through
  // signed-in-home.tsx, then lib/pending-pack.ts. Every break in that chain is
  // silent — the banner either stops appearing for the person it was built for,
  // or starts appearing for everyone.
  const landing = withoutComments(src("app/landing-page.tsx"));
  assert.match(landing, /createdAt: data\.user\.created_at/,
    "the landing page stopped asking the auth server when this account was made");
  assert.match(landing, /<SignedInHome[^>]*accountCreated=\{user\.createdAt\}/,
    "the date stops at the landing page");
  assert.match(withoutComments(src("app/signed-in-home.tsx")),
    /<PendingPackBanner accountCreated=\{accountCreated\}/,
    "the date stops at the home screen");
});

test("/claim asks whose the pack is, and asks it again for the retry", () => {
  // The retry button re-runs the same claim minutes later, off a ref. Holding
  // only the id there would make the second attempt ask the question with no
  // answer — and refuse a pack it had already agreed was this account's.
  const claim = withoutComments(src("app/claim/page.tsx"));
  assert.match(claim, /readPendingPack\(accountCreated\)/,
    "/claim inserts the pack in this browser without asking whose it is");
  // The session read and the auth event both hand the user to one `arrive`
  // (w22), which is what claims.
  assert.match(claim, /claim\(user\.id, user\.created_at\)/);
  assert.match(claim, /arrive\(user\)/, "the session read no longer claims with the whole user");
  assert.match(claim, /arrive\(session\.user\)/, "the auth event no longer claims with the whole user");
  assert.match(claim, /claim\(who\.id, who\.created\)/, "the retry lost the date it judged on");
});

// ── the route back to the pack ────────────────────────────────────────────
//
// Everything above is about the value surviving. These are about the visitor
// arriving somewhere that reads it. Neither can be checked at runtime without
// a live Supabase project and a real inbox, and both fail silently in a way
// nobody notices until a month of signups have come through empty-handed.

test("the confirmation email comes back to where the pack is claimed", () => {
  // Without emailRedirectTo, Supabase sends the confirmation link to the
  // project's Site URL. A visitor who watched /try build them a pack, clicked
  // "Save my pack", and signed up by email then landed on the homepage: /claim
  // never ran, and the pack they came back for expired in localStorage seven
  // days later. It is the one step of the funnel where the tokens were already
  // spent — and the only symptom is a new account with an empty library.
  const auth = src("app/auth/page.tsx");
  const call = auth.slice(auth.indexOf("auth.signUp("));
  assert.ok(call, "the signup call moved");
  assert.match(
    call.slice(0, call.indexOf("});")),
    /emailRedirectTo/,
    "signUp sends the visitor to the Site URL, not back to ?redirect=",
  );
  // The vetted path, never the raw parameter — this value is a URL we hand to
  // an email, which is the last place to discover an open redirect. It goes
  // through `signupDestination` rather than being used raw, because honouring
  // ?redirect= verbatim on the signup path skips onboarding and leaves the new
  // account without the username the friends list and shared packs are keyed on.
  assert.match(
    auth,
    /emailRedirectTo: withReadersLanguage\(`\$\{window\.location\.origin\}\$\{signupDestination\(redirect\)\}`, locale, ready\)/,
  );
  // And the pack's own destination is the one value that must survive that
  // detour untouched: /claim saves the pack before it hands the visitor on to
  // onboarding, so routing it through the form first is a form they can abandon
  // while the pack is still only in localStorage.
  assert.equal(signupDestination("/claim"), "/claim");
});

test("a pack stranded in the browser is still offered somewhere", () => {
  // The link in an email is opened on a phone while the pack sits on a laptop;
  // the redirect isn't allowlisted in the Supabase dashboard and the fallback
  // is silent; the tab gets closed and they sign in properly a day later. In
  // all three the pack is still here and still valid, so /claim must not be
  // the only door to it.
  const banner = src("components/PendingPackBanner.tsx");
  assert.match(banner, /readPendingPack\(accountCreated\)/);
  assert.match(banner, /href="\/claim"/);
  assert.match(
    src("app/signed-in-home.tsx"),
    /<PendingPackBanner accountCreated=/,
    "the recovery banner isn't mounted on the screen a confirmed signup lands on",
  );
});

/**
 * Every screen a fresh signup can be dropped on, and how the pack in the
 * browser reaches the person standing there.
 *
 *  - `claim`     — the screen whose whole job is the pack.
 *  - `carry`     — arrives with a `?carry=` mark the screen reads at first
 *                  render, which is /claim having already looked.
 *  - `banner`    — mounts components/PendingPackBanner.tsx, which asks
 *                  `readPendingPack` itself and draws nothing when there is no
 *                  answer.
 *  - `one click` — doesn't read the stash and shouldn't: a checkout screen with
 *                  a "your pack is waiting" banner over the price is an
 *                  interrupted purchase. The home screen it links to has the
 *                  banner, so the pack is one tap away rather than invisible.
 *
 * A destination with no entry here fails, which is the point: adding a
 * `signupPath("/somewhere")` is a decision about a pack sitting in localStorage
 * whether or not the person adding it knows that.
 */
const AFTER_SIGNUP: Record<string, "claim" | "carry" | "banner" | "one click"> = {
  "/claim": "claim",
  "/upload": "banner",
  "/upgrade": "one click",
};

test("no signup link drops a new account where the pack it came with is invisible", () => {
  // The link that made this test: "use a photo instead", under a finished demo
  // pack on /try, is `signupPath("/upload")` — no `carry`, no `draft`, while
  // its own sibling four lines up is `signupPath("/upload?carry=lost&draft=try")`.
  // Signup exempts only /claim from onboarding, onboarding hands `next`
  // straight on, and /upload's two notices both read the query string. So a
  // stranger who watched six cards being built arrived, named, on an empty
  // form with no sign the cards existed — on the first screen after signup,
  // which is the screen that decides whether they come back. Nothing was lost;
  // it was just never mentioned, for seven days, and then it was.
  const targets = new Set<string>();
  for (const [, source] of sources()) {
    for (const m of withoutComments(source).matchAll(/signupPath\(\s*"([^"]*)"\s*\)/g)) targets.add(m[1]);
  }
  // Non-literal arguments are out of reach of a scan — `signupPath(backHere)`
  // on the share screen, `signupPath(uploadHref(mode))` on the use-case pages.
  // The floor is here so the regex silently matching nothing reads as a
  // failure rather than a clean run.
  assert.ok(targets.size >= 6, `only ${targets.size} signup destinations found — the scan broke`);

  // What makes `next` the screen they end on rather than a stop before the
  // username step. If onboarding stops short-circuiting, every row below is
  // answering the wrong question.
  assert.match(
    withoutComments(src("app/onboarding/page.tsx")),
    /if \(next\) \{\s*router\.replace\(next\);/,
    "onboarding no longer hands `next` straight on — re-derive where signup lands",
  );

  for (const target of targets) {
    const dest = signupDestination(target);
    // `signupDestination` returns either /claim or /onboarding?next=<encoded>,
    // and the second is what the visitor is handed on to.
    const terminal = dest === "/claim" ? dest
      : decodeURIComponent(new URL(dest, "https://stydra.xyz").searchParams.get("next") ?? "");
    assert.ok(terminal, `${target}: signup resolved to ${dest}, which carries nobody anywhere`);
    const pathname = terminal.split("?")[0];
    const how = AFTER_SIGNUP[pathname];
    assert.ok(how, `${target} lands a new account on ${pathname}; add it to AFTER_SIGNUP and say how the pack gets seen there`);

    if (how === "carry") {
      assert.match(terminal, /[?&]carry=/, `${target} is marked "carry" but carries no mark`);
    }
    if (how === "banner") {
      // Not "the file mentions the component" — imported and mounted, and
      // mounted with the date, because the banner handed a null one refuses
      // every pack there is.
      const page = withoutComments(src(`app${pathname}/page.tsx`));
      assert.match(page, /<PendingPackBanner accountCreated=\{accountCreated\}/,
        `${pathname} is where ${target} lands and it no longer offers the stash`);
      assert.match(page, /setAccountCreated\(data\.user\?\.created_at \?\? null\)/,
        `${pathname} mounts the banner with a date it never reads from the auth server`);
      // Above the form, not under it: the question it answers — "where did my
      // cards go" — is the one they have before they have any other.
      assert.ok(page.indexOf("<PendingPackBanner") < page.indexOf("<textarea"),
        `${pathname} puts the offer below the box it is telling them not to retype into`);
    }
    if (how === "one click") {
      assert.match(withoutComments(src(`app${pathname}/page.tsx`)), /<Link href="\/"/,
        `${pathname} doesn't read the stash and no longer links home either, so the pack is unreachable`);
    }
  }
});

test("/claim throws the pack away only once it is safely in the database", () => {
  // Clearing first would turn a failed insert — a dropped connection, an RLS
  // policy, a full disk — into the permanent loss of the thing the visitor
  // created. The failure screen offers to build a new pack; there would be
  // nothing left to retry.
  const claim = src("app/claim/page.tsx");
  const insertFailed = claim.indexOf("insertError");
  const cleared = claim.indexOf("clearPendingPack()");
  assert.ok(insertFailed > 0 && cleared > 0, "the claim flow was restructured");
  assert.ok(cleared > insertFailed, "the pending pack is cleared before the insert is known to have worked");
});

test("the claim tab says what it is doing", () => {
  // It said "Claim your username", copied from /onboarding — the screen that
  // actually picks one. Worth a guard because of where this title is read:
  // someone arriving from a confirmation email has Stydra open in two tabs and
  // is looking for the one holding their pack.
  const file = src("app/claim/layout.tsx");
  // The exported object only — the comment above it names the mistake, and a
  // guard that forbade saying so would be a guard against explaining itself.
  const meta = file.slice(file.indexOf("export const metadata"));
  assert.ok(meta, "the metadata export moved");
  assert.ok(!/username/i.test(meta), "the /claim tab title is /onboarding's");
  assert.match(meta, /title: "Saving your pack"/);
});

test("a pack the visitor rejected is not the pack they get handed", () => {
  // "Try again" is the one control on /try that means "not this one". It
  // cleared the screen and left the stash, so the pack survived the rejection:
  // the recovery banner went on nagging about it from every other page, and a
  // visitor who signed up without generating a replacement had it inserted into
  // their brand-new account as the first thing they ever saw.
  const page = src("app/try/page.tsx");
  const again = page.indexOf('t("growth.try.again")');
  assert.ok(again > 0, "the Try again button moved");
  // Its handler sits above its label; take the block between the previous
  // onClick and the label rather than guessing at line offsets.
  const handler = page.slice(page.lastIndexOf("onClick={", again), again);
  assert.match(handler, /clearPendingPack\(\)/, "Try again keeps the pack it just discarded");
  assert.match(handler, /setCards\(\[\]\)/, "the block found isn't the Try again handler");
});

test("a second attempt that fails doesn't offer the first attempt's pack", () => {
  // runGenerate clears cards and title before it streams, and for an account
  // it clears the stash too. A run that works overwrites the stash on its own;
  // this is about the run that doesn't — the daily cap, an outage, a dropped
  // stream — after which the only pack in storage would be the superseded
  // one. A stranger's stash is deliberately not in this: the demo is one pack
  // per address for life, so for them the pack in the stash is the only one
  // the cap will ever let them make, and a second press is refused before
  // anything could replace it — clearing first turned that refusal into
  // losing the pack they had. So /try gates the clear on `accountId`, and the
  // catch puts a stranger's stash back on the screen when the run brings
  // nothing. What is matched below is the gated call.
  const page = src("app/try/page.tsx");
  const reset = page.indexOf("setStreaming(true);");
  assert.ok(reset > 0, "runGenerate's reset moved");
  const block = page.slice(page.indexOf("setError(null);"), reset);
  assert.match(block, /clearPendingPack\(\)/, "the stale pack outlives the run that replaced it");
});

test("the demo writes and clears through the same module", () => {
  // Both halves of the rule live in lib/pending-pack.ts, which is where the
  // seven-day bound and the coercion are. A page reaching past it to
  // localStorage would be a second implementation of the same key.
  const page = src("app/try/page.tsx");
  assert.match(page, /import \{ savePendingPack, clearPendingPack \} from "@\/lib\/pending-pack";/);
  // Comments stripped, for the same reason `tablesNamed` strips them: naming
  // the thing you are deliberately not touching is how the reason survives.
  // The page says the word once, in the sentence explaining why its stash
  // effect is allowed to set state — which is a use of this module's answer,
  // not of the key.
  assert.doesNotMatch(withoutComments(page), /localStorage/, "/try touches the key directly again");
});

// ── why the answer was no ─────────────────────────────────────────────────
//
// `readPendingPack` returns the same null for "this browser is holding
// nothing" and "this browser is holding somebody else's", and /claim used to
// tell both the same thing: your pack didn't survive signup. For the second
// one that is false twice over — nothing was lost, and the cards are still in
// this browser while the sentence denies it.

test("a browser holding nothing says so, and blames nobody", () => {
  assert.equal(pendingPackRefusal(accountMade(30_000)), "nothing");
});

test("a pack this account may not have is refused for a reason it can name", () => {
  savePendingPack({ title: "Someone else's revision", flashcards: CARDS });
  assert.equal(readPendingPack(accountMade(-30 * DAY)), null);
  assert.equal(pendingPackRefusal(accountMade(-30 * DAY)), "not-yours");
});

test("a pack that is this account's was never refused at all", () => {
  savePendingPack({ title: "Photosynthesis", flashcards: CARDS });
  assert.equal(pendingPackRefusal(accountMade(30_000)), "nothing");
});

test("an expired pack is a loss, not a stranger's", () => {
  // Seven days gone is the browser having thrown it away, which is the case
  // `carry=lost` was written for. Calling that one "not yours" would offer a
  // copy button over a key that no longer has anything in it.
  put({ title: "Photosynthesis", flashcards: CARDS, savedAt: Date.now() - 8 * DAY });
  assert.equal(pendingPackRefusal(accountMade(30_000)), "nothing");
});

// ── what the claim saved ──────────────────────────────────────────────────
//
// /claim and /onboarding both replace, so Back from the pack a signup just
// produced lands on /auth, which sends a signed-in reader to /upload?carry=lost
// — a banner saying the browser lost the pack they are one tap from. The mark
// is how /claim knows better.

test("the pack a claim saved is the pack Back comes home to", () => {
  rememberClaimedPack("user-a", 41);
  assert.equal(readClaimedPack("user-a"), 41);
});

test("the mark is one account's, not the browser's", () => {
  rememberClaimedPack("user-a", 41);
  assert.equal(readClaimedPack("user-b"), null, "the next person to sign in inherits a pack");
});

test("nothing that isn't a pack id becomes a URL", () => {
  // Whatever is in storage ends up in `/pack/…`, and `/pack/NaN` is a 404
  // dressed as a rescue.
  rememberClaimedPack("user-a", Number.NaN);
  assert.equal(readClaimedPack("user-a"), null);
  store.set("stydra-claimed-pack::user-a", "../../etc");
  assert.equal(readClaimedPack("user-a"), null);
});

test("no account is no mark, rather than a mark about nobody", () => {
  rememberClaimedPack(null, 41);
  assert.equal(readClaimedPack(null), null);
});

test("the three ways to arrive with nothing get three different answers", () => {
  // Order matters as much as the destinations do. The mark goes first because
  // it is the only one of the three that ends somewhere better than a form,
  // and the refusal reason goes before the fallback because `carry=lost` is
  // the sentence that is false for two of these three readers.
  const claim = withoutComments(src("app/claim/page.tsx"));
  const branch = /if \(!pending\) \{[\s\S]*?\n {6}\}/.exec(claim);
  assert.ok(branch, "the branch for an account with nothing to claim is gone");
  const order = [...branch[0].matchAll(/readClaimedPack\(|pendingPackRefusal\(|carry=lost/g)].map((m) => m[0]);
  assert.deepEqual(order, ["readClaimedPack(", "pendingPackRefusal(", "carry=lost"]);
  // And every exit still goes through the lander, which is what routes a
  // brand-new account through the username step instead of past it.
  assert.doesNotMatch(branch[0], /router\.replace/, "an exit skips the username step again");

  // The other half: /upload has to have somewhere for the honest case to land.
  const upload = withoutComments(src("app/upload/page.tsx"));
  assert.match(upload, /carry"\) === "notyours"/, "/claim sends a reason /upload can't read");
  assert.match(upload, /readStashedPack\(\)/, "the cards it offers to copy come from nowhere");
});

test("the claim writes the mark only once the row exists", () => {
  // Before the insert answers it is a link to a pack that isn't there, which
  // is the same lie pointed the other way.
  const claim = withoutComments(src("app/claim/page.tsx"));
  const remembered = claim.indexOf("rememberClaimedPack(");
  const insert = claim.indexOf(".insert(");
  assert.ok(insert > 0 && remembered > insert, "/claim remembers a pack it hasn't saved");
});

