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
 * Is this address in the middle of signing somebody in?
 *
 * The exception every "out" above needs. An address carrying a sign-in to
 * finish — a `?code=` to exchange, or a fragment the client reads — belongs to
 * the one visitor for whom "no token in storage" is true and about to stop
 * being: the token is written when the client reads the address, and a page
 * that trusted the hint never creates the client, so it never would be. The
 * shell, the language sync, the homepage and /try all skip the auth SDK on
 * "out", and all four load it anyway for this.
 *
 * The fragment is any `#access_token=…`, whatever its `type`: supabase-js's
 * implicit flow hands one back for a Google sign-in (no `type`), an email
 * confirmation (`type=signup`), a magic link and a password reset alike, and
 * the Site URL those links fall back to is the homepage. `#error_description=`
 * is the same callback refusing — an expired confirmation link — and it is the
 * client that reads it and clears it, so it counts too. This is deliberately
 * wider than lib/recovery-link.ts, which asks a narrower question (was this a
 * *reset*?) and needs `type=recovery` to answer it; this one only asks whether
 * the page has something for the client to read.
 *
 * Asked synchronously, before anything is awaited. The client strips both
 * from the URL once it has consumed them, and another reader on the same page
 * may already have created it, so a read after an await can find a clean
 * address and a token not yet in storage — "out", for exactly the visitor this
 * exists for.
 *
 * One copy because there were four, and a fifth that spelled it slightly
 * differently would be the page a sign-in link lands signed out on. `where`
 * is an argument so the answer is checkable without a browser; with no window
 * there is no address, and nothing to finish.
 */
export function addressCarriesSignIn(
  where: { search: string; hash: string } | null = typeof window === "undefined" ? null : window.location,
): boolean {
  if (!where) return false;
  if (new URLSearchParams(where.search).has("code")) return true;
  const fragment = new URLSearchParams(where.hash.startsWith("#") ? where.hash.slice(1) : where.hash);
  return !!fragment.get("access_token") || fragment.has("error_description");
}

/**
 * What `data-auth` should say, for a homepage that knows `settled` and no more.
 *
 * The inline script runs once per document, and app/landing-page.tsx is reached
 * without one: sign in at /auth and every step after that — /dashboard, the
 * logo in its header, back to "/" — is a client-side navigation inside the
 * document that loaded before the sign-in, where the script wrote "out". The
 * homepage then mounts with a stale "out" on the element, nothing hidden, and
 * `getUser()` still in flight; a signed-in student reads "Start free" and three
 * pricing cards for the length of a network round trip.
 *
 * So the unknown state is not "leave the attribute alone" — that is a previous
 * page's answer to a question this page is asking again. It re-guesses from the
 * same storage the script reads, which is the answer the script would have
 * given had this been a document load, and is right about a student who just
 * signed in because supabase-js has already written the token by then.
 *
 * A stale token guesses "in" and hides the marketing page for the length of
 * that same round trip, which is the trade the script already makes on every
 * hard load and is documented up top as costing one frame. The difference is
 * that the guess is corrected by an answer, where the staleness never was.
 */
export function authAttrFor(
  settled: boolean | null,
  keys?: () => readonly string[],
): AuthHint {
  if (settled === null) return authHint(keys);
  return settled ? "in" : "out";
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
