/**
 * What the classmate gets after they sign in.
 *
 * A shared pack is the one acquisition loop this app runs for free: a student
 * sends a link to people studying the same material. Packs are owner-only
 * under RLS, so /api/share answers an anonymous request with a 401 and a
 * teaser, and the full pack only ever reaches the page for a signed-in
 * visitor. Which made every call to action on that view wrong: all three said
 * "Sign up free" and pointed at /auth — a page with no signed-in redirect,
 * which would have shown an account holder a sign-in form.
 *
 * Underneath, the gate promised "you can study this pack and build your own".
 * Signing in bought a wall of read-only flip cards. Nothing on the page put
 * anything into the reader's account: no quiz, no spaced repetition, an empty
 * dashboard, and the pack gone the moment the tab closed.
 *
 * The four ways off this page now share one `signUpHref`. Three of them had
 * carried `?redirect=` back to the pack for a while; the nav's did not, and
 * the assertion below said so in as many words.
 *
 * There is no DOM here, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { withoutComments } from "./strip-comments";
import { signupPath } from "../lib/auth-intent";
import { signInHref } from "../lib/safe-path";

const ROOT = join(import.meta.dirname, "..");
const VIEW = "app/share/[share_id]/SharePackView.tsx";
const code = readFileSync(join(ROOT, VIEW), "utf8");

/** The JSX shown once the pack has loaded — i.e. shown only to a signed-in reader. */
function packBranch(): string {
  const start = code.indexOf("{!loading && pack && (");
  const end = code.indexOf("</main>");
  assert.ok(start > 0 && end > start, "the signed-in branch moved");
  return code.slice(start, end);
}

/** The JSX shown to a signed-out visitor, where /auth links belong. */
function gateBranch(): string {
  const start = code.indexOf("{!loading && gate && (");
  const end = code.indexOf("{!loading && pack && (");
  assert.ok(start > 0 && end > start, "the gate branch moved");
  return code.slice(start, end);
}

function saveBody(): string {
  const start = code.indexOf("async function runSavePack");
  const end = code.indexOf("const savePack =");
  assert.ok(start > 0 && end > start, "runSavePack moved");
  return code.slice(start, end);
}

// ── Nobody is asked to sign up for an account they already have ────────────

test("the pack view offers nothing to sign up for", () => {
  // Checked on the branch, not the file: the gate below legitimately sends a
  // signed-out visitor to /auth, and a file-wide match can't tell them apart.
  const branch = packBranch();
  assert.doesNotMatch(branch, /href="\/auth/, "a signed-in reader is being sent to the sign-in page");
  assert.doesNotMatch(
    branch,
    /t\("share\.signUpFree"\)/,
    'the pack view still says "sign up free" to someone who already signed up',
  );
});

test("the gate still sends a signed-out visitor to sign in", () => {
  // The other half of the pair — the fix must not have taken the sign-in link
  // off the one branch whose reader has no account.
  //
  // Per link, not per branch. There are two of them, "create an account" and
  // "log in", and a match anywhere in the branch stays green while one of
  // them leads somewhere a signed-out visitor can't go.
  const branch = gateBranch();
  const hrefs = branch.match(/href=[^\n]*/g) ?? [];
  assert.equal(hrefs.length, 2, "the gate's two buttons");
  // Both come back to this pack, and each asks /auth for the job its own label
  // offers, in the order the two are drawn. Both wore the signup mark once, so
  // "Log in" opened a page headed Create your account and a classmate who
  // already had an account was told their own email was taken. The rule is
  // tests/auth-label-matches-intent.test.ts.
  assert.deepEqual(
    hrefs, ["href={signUpHref}", "href={logInHref}"],
    "a gate button leads somewhere other than sign-in-and-come-back, or offers the wrong one of /auth's two jobs",
  );
  assert.match(branch, /t\("share\.createFreeAccount"\)/);
  assert.match(branch, /t\("share\.logIn"\)/);
});

test("the nav waits until it knows who is reading", () => {
  const nav = code.slice(code.indexOf("<nav "), code.indexOf("</nav>"));
  assert.notEqual(nav.length, 0, "the nav moved");
  assert.match(nav, /signedIn !== null &&/, "the nav guesses before the load settles");
  // This assertion used to read `: "/auth"`, which is the bug written down as
  // a requirement: the loudest control on a page showing a locked pack sent
  // the visitor to a sign-in form that forgot the pack. Three exits carried
  // the redirect, and the test froze the fourth in place.
  assert.match(nav, /href=\{signedIn \? "\/dashboard" : signUpHref\}/);
  assert.match(nav, /signedIn \? t\("share\.myDashboard"\) : t\("share\.signUpFree"\)/);
});

test("the one destination the four exits share still carries the pack", () => {
  // The indirection is only worth having if it points where the copies did.
  // Named here rather than only in tests/auth-return.test.ts, because that
  // guard checks the *shape* of every /auth link in the app; this one is the
  // single place that says which pack this page's link comes back to.
  //
  // One place says which pack, and the two builders both read it: `signupPath`
  // for the exits that offer an account, `signInHref` for the ones that offer
  // the account the reader already has. So the check is in three halves: the
  // source still names this pack, and each helper still hands back a link that
  // comes to it.
  //
  // What the destination is built out of is named — `/share/` and this page's
  // own id — and how, which is one interpolation, is not: the segment is
  // wrapped in `encodeURIComponent` (tests/link-segment-round-trip.test.ts owns
  // that rule) and the next thing to wrap it belongs to whoever writes it.
  const named = /const backHere = `(\/share\/\$\{[^`]*share_id[^`]*\})`;/.exec(code);
  assert.ok(named, "the shared destination stopped naming the pack the reader is looking at");
  assert.match(code, /const signUpHref = signupPath\(backHere\);/, "the signup exits stopped reading it");
  assert.match(code, /const logInHref = signInHref\(backHere\);/, "the log in exits stopped reading it");
  const here = named[1].replace(/\$\{[^}]*\}/, "abc123");
  for (const built of [signupPath(here), signInHref(here)]) {
    const url = new URL(built, "https://stydra.app");
    assert.equal(url.pathname, "/auth");
    assert.equal(url.searchParams.get("redirect"), "/share/abc123", `${built} no longer comes back to the pack`);
  }
  // And only the one about a stranger claims to know why they are there.
  assert.equal(new URL(signupPath(here), "https://stydra.app").searchParams.get("mode"), "signup");
  assert.equal(new URL(signInHref(here), "https://stydra.app").searchParams.get("mode"), null);
});

test("who is reading is settled by the answer, not by the guess", () => {
  // The first guess comes from the same session read that decides what we
  // send — not a second, separate read that could disagree with it. Then both
  // arms correct it from what the route said, because a token can be present
  // and expired and only the route knows.
  assert.match(code, /setSignedIn\(Boolean\(headers\.Authorization\)\)/);

  const packArm = code.slice(code.indexOf("if (r.ok && r.data.pack) {"), code.indexOf("else if (!r.ok && r.status === 401)"));
  assert.notEqual(packArm.length, 0, "the pack arm moved");
  assert.match(packArm, /setSignedIn\(true\)/, "a pack came back and the nav still offers to sign them up");

  const gateArm = code.slice(code.indexOf("if (g.requiresAuth) {"), code.indexOf("} else setLoadError(true);"));
  assert.notEqual(gateArm.length, 0, "the gate arm moved");
  assert.match(gateArm, /setSignedIn\(false\)/, "an expired token still reads as signed in");
});

// ── The pack ends up in their account ──────────────────────────────────────

test("the reader can take a copy", () => {
  const branch = packBranch();
  assert.match(branch, /t\("share\.saveToMyPacks"\)/, "there is no way to keep the pack");
  assert.match(branch, /onClick=\{\(\) => void savePack\(\)\}/);
});

test("the copy is owned by the reader and carries the cards they were shown", () => {
  const body = saveBody();
  assert.match(body, /\.from\("packs"\)\s*\.insert\(\{/, "nothing is written");
  assert.match(body, /user_id: userId,/, "the copy has no owner");
  // The name that was on the screen they pressed Save on, not the raw column.
  // A pack nobody named would otherwise land in a brand-new account as a blank
  // row — see tests/untitled-pack-is-still-a-pack.test.ts.
  assert.match(body, /title: packName\(pack\.title, t\("upload\.untitledPack"\)\),/);
  // pack.flashcards, not the raw response: the cards on screen have been
  // through coerceCards, and a copy of the unvalidated column would put a
  // pack that can't render into the reader's own account.
  assert.match(body, /flashcards: pack\.flashcards,/);
});

test("saving opens the copy, not the page they were already on", () => {
  // /pack/[id] is where the quiz, the scheduler and the tutor live. Staying
  // here would be the same dead end plus one row in the database.
  assert.match(saveBody(), /router\.push\(`\/pack\/\$\{data\.id\}`\)/);
});

test("a session that lapsed while they read comes back to this pack", () => {
  const body = saveBody();
  assert.match(
    body,
    /router\.push\(logInHref\)/,
    "an expired session drops them somewhere other than the pack they came for, " +
    "or asks /auth to open as a sign-up form for a reader whose lapsed session is evidence of an account",
  );
});

test("one click is one pack", () => {
  // `savingPack` is state and reads false for a frame after the click, which
  // is long enough for a double tap on a phone to make two packs.
  assert.match(code, /const savePack = useSingleFlight\(runSavePack\)/);
  assert.doesNotMatch(code, /void runSavePack\(/, "a call still bypasses the single-flight wrapper");
});

// ── A failed save is not a silent one ──────────────────────────────────────

test("a refused insert says so and gives the button back", () => {
  const body = saveBody();
  assert.match(body, /if \(error \|\| !data\) \{/, "a failed insert is treated as a success");
  assert.match(body, /setSaveError\(t\("share\.saveFailed"\)\)/);
  assert.match(body, /\}\s*catch\b/, "a dropped connection throws rather than returning an error");
  assert.match(body, /\}\s*finally\s*\{[\s\S]*?setSavingPack\(false\)/, "the button stays on Saving… forever");
});

test("PostgREST's own words never reach the student", () => {
  // Its text is English whoever is asking, and it names our columns and
  // policies while it does it.
  const body = withoutComments(saveBody());
  assert.doesNotMatch(body, /setSaveError\(\s*error/);
  assert.doesNotMatch(body, /error\.message/);
});

test("a failed save is announced, not just drawn", () => {
  const branch = packBranch();
  assert.match(branch, /\{saveError && \(/);
  assert.match(branch, /<p role="alert"/, "nothing moves focus, so without this the failure is silent");
});

// ── The strings ────────────────────────────────────────────────────────────

test("every new string is translated, not left in English", () => {
  // Typed against en.ts, so a missing key is already a compile error for the
  // other eight. What nothing else catches is one copied across untranslated.
  const keys = [
    "share.myDashboard",
    "share.saveIntro",
    "share.saveToMyPacks",
    "share.openMyCopy",
    "share.saveFailed",
  ];
  return Promise.all(LOCALES.map((l) => loadDictionary(l))).then(() => {
    for (const key of keys) {
      const english = translate("en", key);
      assert.ok(english.trim().length > 0, `en ${key} is blank`);
      for (const locale of LOCALES) {
        const out = translate(locale, key);
        assert.notEqual(out, key, `${locale} renders the key path for ${key}`);
        assert.ok(out.trim().length > 0, `${locale} ${key} is blank`);
        if (locale !== "en") assert.notEqual(out, english, `${locale} ${key} was left in English`);
      }
    }
  });
});

test("the promise the gate makes is one the page now keeps", () => {
  // share.gateBlurb tells a signed-out visitor they can study this pack. That
  // was false in every language until the save existed; this pins the two
  // together so the sentence can't outlive the button.
  const branch = packBranch();
  assert.match(branch, /t\("share\.saveIntro"\)/);
  return loadDictionary("en").then(() => {
    assert.match(translate("en", "share.gateBlurb"), /study this pack/i);
  });
});
