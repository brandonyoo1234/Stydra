/**
 * Is this the app opened from its home-screen icon, rather than a browser tab?
 *
 * The question app/landing-page.tsx has to ask before it draws anything. "/" is
 * two pages — the pitch for a stranger and the home for a student — and
 * `public/manifest.json` makes it the address the icon opens. An iPhone gives a
 * home-screen app its own storage, so the first launch after Add to Home Screen
 * is always signed out, and the student who installed the app a minute ago was
 * shown the sales page for it, with "Start free" as the loudest button on the
 * screen and the way back into their account a small link in the header. Any
 * later sign-out or expired session does the same on Android. Nobody opens an
 * installed app to be sold it: signed out there means "sign in".
 *
 * Two signals, because there are two platforms. `(display-mode: standalone)` is
 * the manifest's own `display` value and what Android and desktop answer;
 * `navigator.standalone` is the older iOS flag, and the only one an iPhone that
 * predates the media query sets. Either is enough.
 *
 * There are hand-rolled copies of this pair in a few other files, each of which
 * asks it inside a larger question of its own. This one is exported because the
 * homepage needs the bare answer three ways — in a render, in a test, and as
 * the stylesheet rule below — and the three must not be able to disagree.
 */

/** The manifest's `display`, as the media query that is true while it applies. */
export const STANDALONE_QUERY = "(display-mode: standalone)";

/** The two things `isStandalone` reads. An argument so it is checkable without a browser. */
export type StandaloneEnv = {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: { standalone?: boolean };
};

function browserEnv(): StandaloneEnv | null {
  if (typeof window === "undefined") return null;
  return {
    matchMedia: typeof window.matchMedia === "function" ? (query) => window.matchMedia(query) : undefined,
    navigator: typeof navigator === "undefined" ? undefined : (navigator as unknown as { standalone?: boolean }),
  };
}

/**
 * True in an installed app, false in a tab, false on the server.
 *
 * False when it can't tell — a `matchMedia` that throws, a browser without one
 * — because false is "draw the page as you always have", which is right for
 * anybody, and true sends the visitor away from it.
 */
export function isStandalone(env: StandaloneEnv | null = browserEnv()): boolean {
  if (!env) return false;
  try {
    if (env.navigator?.standalone === true) return true;
    return env.matchMedia?.(STANDALONE_QUERY).matches === true;
  } catch {
    return false;
  }
}

/** What a server render answers: there is no window, so there is no icon. */
export function standaloneOnServer(): boolean {
  return false;
}

/**
 * Watch for the answer changing, for `useSyncExternalStore`.
 *
 * It all but never does — a display mode is a property of the window — but the
 * hook needs a subscribe function, and reading through it is what lets the
 * server and the first client render agree (both say "tab") without an effect
 * that sets state on mount.
 */
export function subscribeStandalone(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  try {
    const query = window.matchMedia(STANDALONE_QUERY);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  } catch {
    return () => {};
  }
}

/**
 * The rule that keeps the pitch off the screen before React is awake.
 *
 * The homepage's HTML *is* the marketing page — that is what a crawler reads —
 * and the browser paints it long before `isStandalone()` can run in a
 * component. app/layout.tsx's head script has already written
 * `data-auth="out"` by then, and the stylesheet can ask the display mode
 * itself, so the two together are the whole decision, made before first paint:
 * signed out, in the installed app, the marketing shell is not drawn. What is
 * left is the page's own background, which is the frame globals.css already
 * leaves a signed-in student looking at while their session loads.
 *
 * In a browser tab the media query is false and this rule matches nothing.
 */
export const STANDALONE_SIGNED_OUT_HOLD_CSS = `@media ${STANDALONE_QUERY}{html[data-auth="out"] [data-anon-home]{display:none}}`;

/**
 * Should "/" hand this launch to the sign-in page instead of drawing itself?
 *
 * `signedIn` is the homepage's settled answer: null while it is still asking,
 * and null is not a reason to leave — the address may be finishing a sign-in,
 * or a token may be about to prove good. Only a settled "nobody", in the
 * installed app, goes.
 */
export function launchesToSignIn(signedIn: boolean | null, standalone: boolean): boolean {
  return standalone && signedIn === false;
}
