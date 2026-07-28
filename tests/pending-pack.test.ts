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
  hasPendingPack,
} from "../lib/pending-pack";
import { signupDestination } from "../lib/safe-path";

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

// ── the ordinary trip ─────────────────────────────────────────────────────
test("a pack written on /try is the pack /claim reads", () => {
  savePendingPack({ title: "Photosynthesis", flashcards: CARDS });
  const read = readPendingPack();

  assert.equal(read?.title, "Photosynthesis");
  assert.deepEqual(read?.flashcards, CARDS);
  assert.equal(hasPendingPack(), true);
});

test("clearing it means the next signup starts clean", () => {
  savePendingPack({ title: "Photosynthesis", flashcards: CARDS });
  clearPendingPack();
  assert.equal(readPendingPack(), null);
  assert.equal(hasPendingPack(), false);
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
  assert.equal(readPendingPack()?.title, "Photosynthesis");
});

test("a pack from eight days ago is dropped, and dropped for good", () => {
  // Someone who tried the demo last week and signs up today came for whatever
  // brought them back, not to be handed notes they've forgotten pasting.
  put({ title: "Photosynthesis", flashcards: CARDS, savedAt: Date.now() - 8 * DAY });
  assert.equal(readPendingPack(), null);
  assert.equal(store.has(KEY), false, "left behind, it would be re-judged on every read");
});

test("a pack with no timestamp is treated as stale, not as brand new", () => {
  // It wasn't written by this code, so its age is unknown — and "unknown"
  // must not win a seven-day argument by default.
  put({ title: "Photosynthesis", flashcards: CARDS });
  assert.equal(readPendingPack(), null);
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
  assert.deepEqual(readPendingPack()?.flashcards, CARDS);
});

test("a card whose halves aren't text is dropped, not rendered", () => {
  // `{question: {}}` reaching React is "Objects are not valid as a React
  // child" — a white screen on the first page of a new account.
  put({
    title: "Photosynthesis",
    flashcards: [{ question: {}, answer: [] }, CARDS[0]],
    savedAt: Date.now(),
  });
  assert.deepEqual(readPendingPack()?.flashcards, [CARDS[0]]);
});

test("a pack whose every card is unusable is no pack at all", () => {
  put({ title: "Photosynthesis", flashcards: [null, { question: "" }], savedAt: Date.now() });
  assert.equal(readPendingPack(), null);
});

test("nothing in storage, and nothing that parses, both read as no pack", () => {
  assert.equal(readPendingPack(), null);
  put("{not json");
  assert.equal(readPendingPack(), null);
  put([1, 2, 3]);
  assert.equal(readPendingPack(), null);
  put("null");
  assert.equal(readPendingPack(), null);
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
  assert.equal(readPendingPack(), null);
  assert.equal(hasPendingPack(), false);
  assert.doesNotThrow(() => clearPendingPack());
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
    /emailRedirectTo: `\$\{window\.location\.origin\}\$\{signupDestination\(redirect\)\}`/,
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
  assert.match(banner, /readPendingPack\(\)/);
  assert.match(banner, /href="\/claim"/);
  assert.match(
    src("app/signed-in-home.tsx"),
    /<PendingPackBanner\s*\/>/,
    "the recovery banner isn't mounted on the screen a confirmed signup lands on",
  );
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
  // runGenerate clears cards and title before it streams. A run that works
  // overwrites the stash on its own; this is about the run that doesn't — the
  // daily cap, an outage, a dropped stream. The signup panel that follows
  // offers to keep "your pack", and without this the only pack in storage is
  // the superseded one.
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
  assert.doesNotMatch(page, /localStorage/, "/try touches the key directly again");
});
