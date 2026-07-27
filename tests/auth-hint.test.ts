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
import { isAuthTokenKey, authHintFromKeys } from "../lib/auth-hint";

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
