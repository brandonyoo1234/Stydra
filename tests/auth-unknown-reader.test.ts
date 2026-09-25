/**
 * The sign-in form is a claim about who is reading it.
 *
 * `/auth` asks the auth server whether the browser already belongs to a signed-
 * in student, but used to draw "Welcome back" or "Create your account", two
 * credential fields and a Login button while that request was still in flight.
 * A student who followed any `/auth` link while signed in therefore watched the
 * app deny their session until the request finished and redirected them. On a
 * slow mobile connection, that wrong screen stayed long enough to start using.
 *
 * A failed request was folded into the same claim. Supabase returns auth errors
 * beside `data`, rather than throwing all of them, so an outage produced no user
 * and left the form on screen even though nobody had learned that the student
 * was signed out. Asking for their password again is not a neutral fallback.
 *
 * The rule is about knowledge, not timing: the account form may be visible if
 * and only if an auth result has established "signed out". While the answer is
 * pending, or when it could not be read, the page must make neither identity
 * claim. A rejected or missing token is a real signed-out answer and still has
 * to expose the form, otherwise a stale browser session becomes a redirect
 * loop instead of a way back in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  AuthUnknownError,
} from "@supabase/supabase-js";
import { authCheckResult, showsAuthForm, type AuthScreenState } from "../lib/auth-screen";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const AUTH = withoutComments(src("app/auth/page.tsx"));

test("the account form is drawn only from a known signed-out state", () => {
  // "unasked" joined the list when the form moved into the static HTML: it is
  // the page before React has read anything, and it is not a no either.
  const states: AuthScreenState[] = ["unasked", "checking", "failed", "signedOut"];
  for (const state of states) {
    assert.equal(
      showsAuthForm(state),
      state === "signedOut",
      `${state} was treated as proof that the reader is signed out`,
    );
  }
});

test("the first paint has not invented an answer", () => {
  assert.match(
    AUTH,
    /useState<AuthScreenState>\("checking"\)/,
    "the auth screen starts by claiming the reader is signed out",
  );
  // The form is in the prerendered HTML now, so the gate is three-way: shown
  // once signed out is known, in the markup but hidden while "unasked" (the
  // stylesheet keyed on data-auth="out" decides — tests/auth-prepaint.test.ts),
  // and absent otherwise. What this still pins is that the heading is behind
  // that gate, and that the unasked form carries the attribute that hides it.
  assert.match(
    AUTH,
    /formPresence\(sessionState\) !== "absent"\s*\?\s*\(\s*<div data-auth-prepaint=\{sessionState === "unasked" \? "form" : undefined\}>[\s\S]{0,400}?<h1/,
    "the visible identity claim is no longer gated by the state that knows",
  );
});

test("a user returned by the auth server is signed in", () => {
  assert.equal(authCheckResult(true, null), "signedIn");
  // The user is direct evidence. An incidental error beside it cannot turn a
  // known student into a sign-in form.
  assert.equal(authCheckResult(true, new AuthRetryableFetchError("late error", 0)), "signedIn");
});

test("no session and a rejected session are signed-out answers", () => {
  assert.equal(authCheckResult(false, null), "signedOut");
  assert.equal(authCheckResult(false, new AuthSessionMissingError()), "signedOut");
  assert.equal(authCheckResult(false, new AuthApiError("invalid JWT", 401, "bad_jwt")), "signedOut");
  assert.equal(authCheckResult(false, new AuthApiError("user gone", 403, "user_not_found")), "signedOut");
});

test("not reaching the auth server is not a signed-out answer", () => {
  const failures = [
    new AuthRetryableFetchError("offline", 0),
    new AuthRetryableFetchError("unavailable", 503),
    new AuthApiError("server error", 500, undefined),
    new AuthApiError("slow down", 429, "over_request_rate_limit"),
    new AuthUnknownError("not JSON", new Error("html")),
  ];
  for (const error of failures) {
    assert.equal(authCheckResult(false, error), "failed", `${error.name} became signed out`);
  }
});

test("the page decides from both halves of Supabase's result", () => {
  assert.match(
    AUTH,
    /\.then\(\(\{\s*data,\s*error:\s*sessionError\s*\}\)\s*=>\s*\{[\s\S]{0,400}?authCheckResult\(Boolean\(data\.user\),\s*sessionError\)/,
    "the page stopped distinguishing no user from a user lookup that failed",
  );
});

test("a thrown lookup failure also stays unknown and offers a retry", () => {
  assert.match(
    AUTH,
    /\.catch\(\(e\)\s*=>\s*\{[\s\S]{0,400}?setSessionState\("failed"\)/,
    "a thrown session lookup is presented as proof that the reader is signed out",
  );
  assert.match(
    AUTH,
    /setSessionState\("checking"\);[\s\S]{0,400}?setSessionAttempt\(/,
    "retry does not withdraw the old failure before asking again",
  );
});
