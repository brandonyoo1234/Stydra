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

function browserKeys(): readonly string[] {
  return Object.keys(localStorage);
}

/**
 * The same guess, read from this browser now.
 *
 * The script above runs before hydration and there is no second copy of it; a
 * component that wants this answer after mount has to ask again, and asking the
 * auth server is a network round trip for a question about which control to
 * draw.
 *
 * `keys` is an argument so the answer is checkable without a browser, and the
 * read is wrapped because the caller that needs it most is app/error.tsx. That
 * screen is on the page because something already threw, and a localStorage
 * that refuses to be enumerated — a privacy mode, a policy — has to be an
 * answer here rather than a second exception on the one screen with nothing
 * left to catch it.
 *
 * "out" when it can't tell, which costs nothing: everything chosen on this
 * answer has a signed-out form that is right for anybody.
 */
export function authHint(keys: () => readonly string[] = browserKeys): AuthHint {
  try {
    return authHintFromKeys(keys());
  } catch {
    return "out";
  }
}

/**
 * Watch for the answer changing while a screen is open.
 *
 * This exists because the after-mount readers use `useSyncExternalStore`, which
 * needs a subscribe function — and it needs one for a good reason: the alternative
 * is an effect that calls setState on mount, which is a cascading render on every
 * one of these screens and is rejected outright by react-hooks/set-state-in-effect.
 *
 * `storage` fires in the *other* tabs when one of them writes, which is the case
 * that matters: signing in on a second tab with this one still open. It never
 * fires for this tab's own writes, and nothing on a screen that reads this hint
 * writes the session, so there is no gap left on that side.
 *
 * `target` is an argument so the unsubscribe can be run in a test — a listener
 * that is added and never removed is the kind of thing that only shows up as a
 * leak much later.
 */
export function subscribeAuthHint(
  onChange: () => void,
  target: EventTarget = window,
): () => void {
  target.addEventListener("storage", onChange);
  return () => target.removeEventListener("storage", onChange);
}

/**
 * The other two thirds of that `useSyncExternalStore` call.
 *
 * They are here rather than as two arrows inside the component because the
 * second one is a decision, not plumbing: it is the answer every server render
 * and every first paint uses, and on app/error.tsx it picks which of two links
 * a reader is shown before hydration. Written inline it was a `() => null` no
 * test could reach, on the exact screen whose bug was getting this answer
 * wrong.
 *
 * `null` is "nobody has asked yet", which is a third thing from signed out —
 * the caller is free to tell them apart, and lib/protected-routes.ts
 * deliberately doesn't.
 *
 * `readerNow` forwards the same `keys` seam `authHint` has, and for the same
 * reason: without it the only thing a test could say about this function is
 * that a browser with no localStorage isn't signed in, which is true of the
 * version with the comparison written backwards too. React calls it with no
 * arguments.
 */
export function readerNow(keys?: () => readonly string[]): boolean | null {
  return authHint(keys) === "in";
}

export function readerBeforeAsking(): boolean | null {
  return null;
}
