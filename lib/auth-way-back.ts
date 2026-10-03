/**
 * The two ways back in that used to lose the student on the way.
 *
 * 1. A password reset forgot where they were going. Every other door into an
 *    account carries the vetted `?redirect=` — the password login, Google,
 *    the signup confirmation — but "Forgot password?" sent the email link to a
 *    bare /reset-password, and that page's done link was a hard-coded
 *    /dashboard. So a student who pressed Buy signed out, or followed a shared
 *    pack, and then couldn't remember the password, ended on a generic
 *    dashboard: the purchase they came to make was lost at the last step.
 *
 * 2. An account made with Google, opened inside Instagram. Google refuses an
 *    embedded browser, so /auth hides its button there — and then a Google-made
 *    account trying the email form hears "doesn't match an account, create one
 *    below", and on Sign up "already an account, log in instead". The two
 *    answers point at each other and neither mentions Google.
 *
 * Plain functions, no React and no window, so both are checkable without a
 * browser: tests/password-reset.test.ts and tests/auth-google-webview.test.ts.
 */
import { authErrorKey } from "./auth-errors";
import { loginPath } from "./auth-intent";
import { safeInternalPath, signInHref } from "./safe-path";

/** Where a reset ends when nothing better was asked for. */
export const RESET_DEFAULT_DESTINATION = "/dashboard";

/**
 * The path the reset email's link lands on, carrying the destination.
 *
 * Vetted here as well as on the far side: this string goes into an email, and
 * a destination we would have had to repair is not one worth mailing.
 * The caller puts the origin in front and `?lang=` on after
 * (`urlWithLangParam` sets one parameter on a parsed URL, so the two merge).
 */
export function resetLandingPath(redirect: string | null | undefined): string {
  const dest = safeInternalPath(redirect);
  return dest ? `/reset-password?redirect=${encodeURIComponent(dest)}` : "/reset-password";
}

/** The vetted destination on /reset-password's own address, or null. */
function wantedAfterReset(search: string): string | null {
  try {
    return safeInternalPath(new URLSearchParams(search).get("redirect"));
  } catch {
    return null;
  }
}

/**
 * Where /reset-password's done link goes: the vetted `?redirect=`, else the
 * dashboard. An absolute or protocol-relative value is dropped, not repaired —
 * this page is one an email opens, which makes it worth the most to whoever
 * wants a trusted link that ends on their page.
 */
export function afterResetPath(search: string): string {
  return wantedAfterReset(search) ?? RESET_DEFAULT_DESTINATION;
}

/**
 * Whether the done link is going somewhere other than the dashboard, so it
 * can say "Back to where you were" rather than "Go to my dashboard" over a
 * link to a pack.
 */
export function resetReturnsSomewhere(search: string): boolean {
  const dest = wantedAfterReset(search);
  return dest !== null && dest !== RESET_DEFAULT_DESTINATION;
}

/**
 * The expired panel's "Send me a new link": back to /auth, still carrying the
 * destination, so the second email goes where the first one was going.
 */
export function resetAskAgainHref(search: string): string {
  const dest = wantedAfterReset(search);
  return dest ? signInHref(dest) : loginPath();
}

/**
 * Whether to tell a student, under a failed email sign-in, that Google is
 * their way in and doesn't work in this browser.
 *
 * Only where it is true and useful: Google sign-in is offered at all, the
 * page is inside an app's browser (where the button is hidden), and the answer
 * was one of the two that loop — "no such login" and "that address is taken".
 * Read off the same key the sentence above it came from, so `email_exists`
 * (the same event as `user_already_exists` from another endpoint) counts too,
 * and a rate limit or a bad address never grows a line about Google.
 */
export function googleInWebviewHint(
  err: unknown,
  where: { googleEnabled: boolean; inAppBrowser: boolean },
): boolean {
  if (!where.googleEnabled || !where.inAppBrowser) return false;
  const key = authErrorKey(err);
  return key === "auth.errInvalidLogin" || key === "auth.errEmailTaken";
}
