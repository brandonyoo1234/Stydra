/**
 * When the in-app splash lets go, counted from when the student asked for the
 * page and not from when React got round to hydrating it.
 *
 * The splash is in the server's HTML, so the logo is on screen from first
 * paint. The clock that takes it down used to start in the wrapper's mount
 * effect: 750 ms from hydration. On a phone that is the download, the parse and
 * the hydrate first — about a second, warm — and then the full 750 ms on top,
 * with the page already drawn underneath at opacity 0 and the bottom nav not
 * mounted. A student opening the app from the home-screen icon watched a logo
 * for 0.35–0.45 s after their dashboard was ready.
 *
 * The 750 ms is a floor on how briefly the logo may show, so that a fast load
 * does not flash it. It was never meant as a toll on a slow one. So the wait
 * is whatever is left of 750 ms since navigation, and nothing once that has
 * already passed. The 450 ms crossfade is unchanged and always runs in full.
 *
 * `sinceNavigationMs` is `performance.now()`, whose zero is the start of the
 * navigation that produced this document. A caller without it passes 0 and
 * gets the old timings.
 */

/** The least the logo is on screen before it starts to fade, from navigation. */
export const SPLASH_MIN_MS = 750;
/** The crossfade from the splash to the page. */
export const SPLASH_FADE_MS = 450;
/**
 * How long a hydrated page stays behind the logo waiting for its reader's
 * language before it is shown in English after all.
 *
 * The clock above is not the only thing the splash waits for. The page under
 * it is English until the reader's dictionary chunk lands, which is after
 * hydration, and the old 750 ms from hydration happened to cover that on a
 * good connection. Counting from navigation took the cover away: a Korean
 * student's dashboard was drawn in English and relabelled a moment later. So
 * the wrapper holds the exit until the provider says the words are in.
 *
 * This is the limit on that hold, counted from hydration, for the request that
 * never answers. Longer than the 750 ms it replaces, so no connection sees
 * English sooner than it did; short enough that a dead chunk costs a student
 * three seconds and not the app.
 */
export const SPLASH_WORDS_WAIT_MS = 3000;

export function splashTimers(sinceNavigationMs: number): { exitIn: number; doneIn: number } {
  // A clock that answers NaN, or a negative number, has told us nothing: wait
  // the whole 750 ms, which is what the app did before it could ask.
  const elapsed = Number.isFinite(sinceNavigationMs) && sinceNavigationMs > 0 ? sinceNavigationMs : 0;
  const exitIn = Math.max(0, SPLASH_MIN_MS - elapsed);
  return { exitIn, doneIn: exitIn + SPLASH_FADE_MS };
}

/** Milliseconds since this document's navigation began; 0 where the browser cannot say. */
export function sinceNavigation(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : 0;
}
