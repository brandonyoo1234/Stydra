/**
 * The guess that decides whether the homepage shows itself.
 *
 * app/layout.tsx runs this predicate as inline JS before React hydrates, and
 * globals.css hides the marketing shell whenever the answer is "in". So a false
 * positive here means a signed-out visitor lands on a hidden homepage for the
 * length of one session check, and a false negative means a returning user
 * gets a flash of the sales page. Both are one frame — but only because
 * app/landing-page.tsx always overwrites the attribute with the real answer.
 * The cases that matter are the key shapes supabase-js actually writes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isAuthTokenKey,
  authHintFromKeys,
  authHint,
  subscribeAuthHint,
  readerBeforeAsking,
  readerNow,
} from "../lib/auth-hint";

test("the plain session key is a session", () => {
  assert.equal(isAuthTokenKey("sb-abcdefghijklm-auth-token"), true);
});

test("chunked session keys count too", () => {
  // supabase-js splits a session across `.0`, `.1`… when it outgrows one entry.
  // Matching on `endsWith` would have missed every one of them, and a user with
  // a large session would have seen the marketing page on every visit.
  assert.equal(isAuthTokenKey("sb-abcdefghijklm-auth-token.0"), true);
  assert.equal(isAuthTokenKey("sb-abcdefghijklm-auth-token.1"), true);
});

test("it doesn't care which project ref it is", () => {
  // Hardcoding the ref would quietly stop working the day the project moves,
  // and the symptom — a flash on the homepage — would never be traced back.
  assert.equal(isAuthTokenKey("sb-somethingelse-auth-token"), true);
});

test("other supabase keys are not a session", () => {
  for (const key of ["sb-provider-token", "sb-abc-code-verifier", "sb-"]) {
    assert.equal(isAuthTokenKey(key), false, key);
  }
});

test("unrelated keys are not a session", () => {
  for (const key of ["stydra-theme", "stydra-lang", "auth-token", "-auth-token"]) {
    assert.equal(isAuthTokenKey(key), false, key);
  }
});

test("a key that only starts with the marker isn't one either", () => {
  // indexOf(...) > 0, not >= 0: a key literally named "-auth-token" has the
  // marker at index 0 and no project ref, so it isn't a session key.
  assert.equal(isAuthTokenKey("-auth-token"), false);
});

test("empty storage guesses signed out", () => {
  assert.equal(authHintFromKeys([]), "out");
});

test("one session key among many guesses signed in", () => {
  assert.equal(
    authHintFromKeys(["stydra-theme", "stydra-lang", "sb-abc-auth-token", "other"]),
    "in",
  );
});

test("a storage full of near-misses still guesses signed out", () => {
  assert.equal(authHintFromKeys(["stydra-theme", "sb-provider-token", "auth-token"]), "out");
});

// ── Asking the browser, after hydration ──

test("the after-mount read gives the same answer as the predicate", () => {
  // Same question, later in the page's life. If these two ever disagree, the
  // inline script and the component that re-asks it draw different screens.
  assert.equal(authHint(() => []), "out");
  assert.equal(authHint(() => ["stydra-theme", "sb-abc-auth-token"]), "in");
});

test("a browser that refuses to be read reads as signed out", () => {
  // A localStorage that throws on enumeration — a privacy mode, a policy — is
  // an answer, not an exception. The one caller that needs this most is
  // app/error.tsx, which is on screen precisely because something already
  // threw and has nothing left to catch a second one. "out" is the safe
  // answer: everything chosen on it has a signed-out form that works for
  // anybody, and see tests/public-exits.test.ts for what that costs.
  assert.equal(authHint(() => { throw new Error("access denied"); }), "out");
});

test("the subscription hears another tab, and lets go when it's told to", () => {
  const target = new EventTarget();
  let heard = 0;
  const unsubscribe = subscribeAuthHint(() => { heard++; }, target);
  target.dispatchEvent(new Event("storage"));
  assert.equal(heard, 1, "a sign-in in another tab went unheard");
  unsubscribe();
  target.dispatchEvent(new Event("storage"));
  assert.equal(heard, 1, "the listener outlived the screen that added it");
});

test("before anybody has been asked, the answer is nobody — not 'signed in'", () => {
  // This is what the server renders with and what the first paint shows, and on
  // app/error.tsx it picks between "My packs" and "Back to home". Guessing
  // "signed in" here would put a sign-in wall in front of a stranger for the
  // length of a hydration — a smaller version of the bug this whole pair of
  // functions exists to close. See tests/public-exits.test.ts.
  assert.equal(readerBeforeAsking(), null);
});

test("once asked, the reader is whoever the storage says", () => {
  // The hint is a two-word answer and this turns it into the boolean the
  // screens branch on. Written the other way round it still typechecks, still
  // returns a boolean, and shows every signed-in student the stranger's screen.
  assert.equal(readerNow(() => ["sb-abc-auth-token"]), true);
  assert.equal(readerNow(() => ["stydra-theme"]), false);
});
