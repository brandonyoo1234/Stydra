import { isTokenRejected } from "@/lib/supabase-errors";
import { addressCarriesSignIn, authHintFromKeys } from "@/lib/auth-hint";

/**
 * What `/auth` knows about the reader before it draws an account form.
 *
 * "unasked" is the page before React has read anything: the static HTML, and
 * the hydration pass that has to match it. The form is in that HTML, so an
 * advert's visitor can start typing before the JavaScript arrives, but it is
 * drawn hidden and only CSS keyed on `data-auth="out"` (app/layout.tsx) and on
 * the page's own pre-paint script shows it — see lib/auth-prepaint.ts. Nothing
 * in "unasked" is a claim that the reader is signed out; the stylesheet is.
 */
export type AuthScreenState = "unasked" | "checking" | "failed" | "signedOut";

/** The outcomes of asking the auth server who is using this browser. */
export type AuthCheckResult = Exclude<AuthScreenState, "unasked" | "checking"> | "signedIn";

/**
 * Turn Supabase's combined user/error result into what the screen knows.
 *
 * No user is an answer only when the server answered. A rejected token is also
 * a signed-out answer: leaving it as "signed in" would send a revoked session
 * back and forth between this page and the protected-route gate forever. Every
 * other error means the question was never answered and must stay visibly
 * different from signed out.
 */
export function authCheckResult(hasUser: boolean, error: { status?: number } | null): AuthCheckResult {
  if (hasUser) return "signedIn";
  if (!error || isTokenRejected(error)) return "signedOut";
  return "failed";
}

/**
 * An account form says the reader is signed out. Draw it only after something
 * that can know has said so; "checking" and "failed" are not synonyms for no.
 */
export function showsAuthForm(state: AuthScreenState): boolean {
  return state === "signedOut";
}

/**
 * What this browser's own storage and address say before anybody is asked.
 *
 * - "none": storage was read and holds no Supabase token, and the address is
 *   not the end of a sign-in. Nothing the server could say would make this
 *   reader signed in, so this is the one hint that is allowed to be a no.
 * - "held": a token is in storage. It may be revoked, so the server is asked.
 * - "arriving": the address carries an OAuth code, an access token or an
 *   auth error — a sign-in that finishes on this page. Also asked.
 * - "unreadable": storage threw (a private window, blocked site data). Not a
 *   no: it keeps the slow way, which is the way that is right.
 */
export type SessionHint = "none" | "held" | "arriving" | "unreadable";

function browserKeys(): readonly string[] {
  return Object.keys(localStorage);
}

export function sessionHint(
  keys: () => readonly string[] = browserKeys,
  where: { search: string; hash: string } | null = typeof window === "undefined" ? null : window.location,
): SessionHint {
  if (addressCarriesSignIn(where)) return "arriving";
  try {
    return authHintFromKeys(keys()) === "in" ? "held" : "none";
  } catch {
    return "unreadable";
  }
}

/**
 * The hint the page acts on: what the browser said when the page opened.
 *
 * `useSyncExternalStore` calls its snapshot on every render, and a snapshot
 * that reads storage afresh each time is only right while nothing on the page
 * writes that storage. /auth does. Signing up or in stores the new session,
 * and every render after it — the button's own `setLoading(null)` is one —
 * read "held" where the page had read "none". The session check then woke for
 * a reader this page had just signed in itself, asked the server, heard
 * "signed in" and `router.replace`d the new account to /dashboard over the
 * sign-up handler's `router.push` to onboarding: no username, no language on
 * the profile, and no complete_registration, which is the event the advert
 * optimises for.
 *
 * So it is read once, the first time React asks, and kept for as long as the
 * page is mounted. Per call, not per module: a client-side navigation back to
 * /auth after signing in is a new visit and has to read again. Nor does a
 * `storage` event re-read it. That is a listener, and the sign-in and sign-up
 * handlers navigate themselves; a listener would race them (the session
 * check in app/auth/page.tsx says the same of `onAuthStateChange`).
 */
export function sessionHintAtOpen(read: () => SessionHint = () => sessionHint()): () => SessionHint {
  let first: SessionHint | null = null;
  return () => (first ??= read());
}

/**
 * The subscribe half of that `useSyncExternalStore` call: nothing to watch,
 * because the answer above is not allowed to change.
 */
export function unsubscribed(): () => void {
  return () => {};
}

/** Whether the hint leaves a question only the auth server can answer. */
export function asksServer(hint: SessionHint | null): boolean {
  return hint !== null && hint !== "none";
}

/**
 * The screen, from the storage hint, whether the query string has been read,
 * and what the server check has said so far.
 *
 * `hint` is null before the page has run in a browser (the prerender and the
 * hydration pass, which must render the same thing). The query string is read
 * after hydration too — a static page cannot know it — and until both are in,
 * the screen is "unasked". A storage read that found no token is signed out
 * without a round trip; every other hint waits for `checked`.
 */
export function authScreen(hint: SessionHint | null, queryKnown: boolean, checked: AuthScreenState): AuthScreenState {
  if (hint === null || !queryKnown) return "unasked";
  if (hint === "none") return "signedOut";
  return checked;
}

/**
 * Whether the account form is in the page, and how.
 *
 * "shown" once signed out is known. "prepaint" before anything has been read:
 * the form is in the markup but hidden unless the pre-paint stylesheet's
 * conditions hold, which are the same ones that make the hint "none". Every
 * other state has no form at all.
 */
export function formPresence(state: AuthScreenState): "shown" | "prepaint" | "absent" {
  if (showsAuthForm(state)) return "shown";
  if (state === "unasked") return "prepaint";
  return "absent";
}
