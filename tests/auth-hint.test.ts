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
  addressCarriesSignIn,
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

// ── The exception to "out" ──

const at = (search: string, hash = "") => addressCarriesSignIn({ search, hash });

test("an address with a sign-in to finish is one, wherever in the query the code sits", () => {
  // The visitor with no token in storage yet and one on its way. Read as "out",
  // the page never creates the client that would have written it.
  assert.equal(at("?code=abc"), true);
  assert.equal(at("?lang=si&code=abc&redirect=%2Fclaim"), true);
  assert.equal(at("", "#access_token=abc&refresh_token=def&type=recovery"), true);
});

test("an advert's address is not a sign-in", () => {
  // The visitor this whole file saves a download for. Every one of them arrives
  // carrying a query string, and none of it is a code.
  assert.equal(at(""), false);
  assert.equal(at("?lang=si&utm_source=ig&utm_campaign=ad1&fbclid=x"), false);
  assert.equal(at("?codes=1&promo_code=LAUNCH30"), false);
  assert.equal(at("", "#main"), false);
});

test("a recovery fragment counts only with the token it promises", () => {
  // Same rule lib/recovery-link holds the reset page to: `type=recovery` is a
  // string anyone can type, and on its own it names no sign-in to finish.
  assert.equal(at("", "#type=recovery"), false);
});

test("any access-token fragment is a sign-in to finish, not only a password reset", () => {
  // supabase-js's implicit flow puts the session in the fragment for more than
  // resets: a Google sign-in comes back with no `type`, an email confirmation
  // with `type=signup`, a magic link with `type=magiclink`. A confirmation link
  // falls back to the Site URL — the homepage — which skips the SDK for
  // everybody with no token yet. Counted as "out", the student who just
  // clicked the link in their inbox lands on the sales page, signed out, and
  // the token that would have signed them in is never read.
  assert.equal(at("", "#access_token=abc&expires_in=3600&refresh_token=def&token_type=bearer"), true);
  assert.equal(at("", "#access_token=abc&refresh_token=def&type=signup"), true);
  assert.equal(at("", "#access_token=abc&refresh_token=def&type=magiclink"), true);
  assert.equal(at("?lang=ko", "#access_token=abc&type=invite"), true);
});

test("a refused callback is the client's to read too", () => {
  // An expired confirmation link lands with the error in the fragment. The
  // client is what reads it and clears it; a page that skipped the client
  // leaves the student looking at an address full of an error nobody showed.
  assert.equal(
    at("", "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired"),
    true,
  );
});

test("a fragment that only names a token field is not one", () => {
  // `#access_token=` with nothing after it promises nothing, and an in-page
  // anchor is an anchor.
  assert.equal(at("", "#access_token="), false);
  assert.equal(at("", "#pricing"), false);
  assert.equal(at("", "#type=signup"), false);
});

test("with no window there is no address, and nothing to finish", () => {
  // The language provider's copy guarded for this before there was one copy,
  // and the guard moved here with it: no address answers "no", not a throw.
  assert.equal(typeof window, "undefined", "this runner grew a window — the case below no longer tests the default");
  assert.equal(addressCarriesSignIn(), false);
});
