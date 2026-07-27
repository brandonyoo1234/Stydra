/**
 * Is there a Supabase session in localStorage? — answered before React hydrates.
 *
 * The homepage server-renders its signed-out marketing page, because that HTML
 * is the only thing a crawler ever sees and the first paint every new visitor
 * gets. It used to render nothing at all: `loggedIn` starts null and only an
 * effect resolves it, so on the server it was always null and the whole page
 * short-circuited to `return null`.
 *
 * But marketing is the wrong page for a returning user, and app/landing-page.tsx
 * can't know which visitor it has until it has read the session. So the inline
 * script in app/layout.tsx guesses from the presence of a token, CSS hides the
 * marketing shell while the guess says "signed in", and the page overwrites the
 * attribute with the truth as soon as it knows. A wrong guess costs one frame.
 *
 * The predicate lives here rather than only inside that script because it is
 * what decides whether the homepage is visible, and inline minified JS in a
 * template literal is the last place you want that logic to be untestable. The
 * constants are interpolated into the script, so the two cannot drift — the
 * same reason the language script interpolates LOCALES from lib/i18n/config.
 */

/** supabase-js writes `sb-<project-ref>-auth-token`, chunking to `.0`, `.1`… */
export const AUTH_TOKEN_PREFIX = "sb-";
export const AUTH_TOKEN_MARKER = "-auth-token";

/**
 * Matched by shape rather than against a specific project ref, so it keeps
 * working if the ref changes and still catches the numbered chunk keys
 * supabase-js writes when a session is too big for one entry.
 */
export function isAuthTokenKey(key: string): boolean {
  return key.startsWith(AUTH_TOKEN_PREFIX) && key.indexOf(AUTH_TOKEN_MARKER) > 0;
}

export type AuthHint = "in" | "out";

/** The guess, from whatever keys localStorage happens to hold. */
export function authHintFromKeys(keys: readonly string[]): AuthHint {
  return keys.some(isAuthTokenKey) ? "in" : "out";
}
