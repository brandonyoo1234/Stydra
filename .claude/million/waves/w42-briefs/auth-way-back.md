# auth-way-back: a password reset returns the student where they were going, and a Google-made account inside Instagram is told Google is the way in

## Problem A: reset forgets the destination (verified in code)
- app/auth/page.tsx:534-535: `resetPasswordForEmail(address, { redirectTo:
  withReadersLanguage(`${origin}/reset-password`, wanted) })` — the vetted `redirect`
  (:233, `safeInternalPath(searchParams.get("redirect"))`) is not carried.
- app/reset-password/page.tsx:251-252: the done panel's link is hard-coded `href="/dashboard"`;
  the expired panel links to bare `loginPath()` (:197).
- Every other way back keeps the destination (password login :592, Google, CheckoutLink's
  signed-out Buy -> signInHref(hereNow()) at components/CheckoutLink.tsx:233).
Cost: a student who pressed Buy signed out (or followed a shared pack / a reminder to /review)
and forgot the password lands on a generic dashboard: purchase intent lost at the last step.

## Problem B: Google-only account loops inside Instagram (code verified, GoTrue answers assumed)
- app/auth/page.tsx:221-222: `showGoogle = GOOGLE_AUTH_ENABLED && !inAppBrowser`.
- lib/auth-errors.ts:43,49: invalid_credentials -> auth.errInvalidLogin ("…create an account
  below"), user_already_exists -> auth.errEmailTaken ("…Log in instead"). For a Google-only user
  in a webview, Login and Sign up point at each other and nothing mentions Google or Forgot password.
Cost: returning Google sign-ups opening a Stydra link in Instagram (most traffic) cannot reach
their cards or pay from there.

## Fix
A: in handleForgot append `?redirect=<encoded redirect>` to `/reset-password` before
withReadersLanguage (which adds `lang`; check it merges into an existing query). In
app/reset-password/page.tsx read it once with `safeInternalPath(new URLSearchParams(
location.search).get("redirect"))` and use it for the done link (default /dashboard); carry it on
the expired panel's sign-in link too (signInHref/loginPath with redirect, whichever lib/auth-intent
offers). Absolute or `//` redirects fall back to /dashboard.
B: when `GOOGLE_AUTH_ENABLED && inAppBrowser` and the error's code is invalid_credentials or
user_already_exists, render one extra line under the error, new key `auth.googleInWebview`
(e.g. "Signed up with Google? Google sign-in only works in Safari or Chrome — open Stydra there,
or use Forgot password? to add a password."), next to the existing BrowserHint escape. Add the key
to all ten dictionaries. Do not change lib/auth-errors.ts's mapping.

## Owned files
app/auth/page.tsx, app/reset-password/page.tsx, tests/sign-in-return.test.ts,
tests/password-reset.test.ts, new tests/auth-google-webview.test.ts; the ten dictionaries
(one new key).

## Reproduce / measure (fake Supabase, kill switch, heavy steps under flock)
A: unit/pin: the redirectTo built for /auth?redirect=%2Fupgrade contains redirect=%2Fupgrade and
lang. Harness: /reset-password?redirect=%2Fpack%2F101#access_token=…&type=recovery against the
fake; set a password; done href = /pack/101 (before: /dashboard); redirect=https://evil.example
and //evil -> /dashboard.
B: Instagram iOS UA, fake answering 400 invalid_credentials / 422 user_already_exists. Before: the
two messages, no Google mention. After: the extra line under both. Normal Chrome UA, and a webview
with Google disabled: nothing changes.

## Tests that must fail on main
redirect carried in the reset URL; done link uses the vetted redirect; the webview line shows only
for those two codes with Google enabled. Mutation-check each (shasum backup, exact restore).

## Must not change
/auth's first chunk (STYDRA_GATE=1 first-chunk check must pass), lib/auth-prepaint.ts, the
12,800-byte streaming headroom (tests/auth-streaming-headroom.test.ts), the sign-in navigation at
:592, the session-check redirect. Do not touch app/language-provider.tsx (another item).
