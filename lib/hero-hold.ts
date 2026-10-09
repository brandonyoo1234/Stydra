/**
 * Is `/`'s hero drawing on a page nobody is looking at?
 *
 * `/` renders its marketing page while it is still finding out who is here,
 * because that HTML is what a crawler and a first-time visitor get. For a
 * returning student the stylesheet keeps it hidden (`data-auth="in"`, see
 * lib/auth-hint.ts) until the session check swaps the signed-in home in. The
 * hero inside it is mounted the whole time, and what it does on mount is fetch
 * the animation library — so every cold open of the signed-in home paid 44 kB
 * for a reel that was unmounted before anyone saw a frame of it.
 *
 * `settled` is the page's own answer (`loggedIn`), and `reader` is the storage
 * guess the stylesheet hides on, read through `useSyncExternalStore`:
 *
 * - signed in: held. The home is what renders; the hero is on its way out.
 * - signed out: never held. This is the marketing page, on screen. It is also
 *   where a stored token the server refused ends up, which is what lets go of
 *   a hero that was held for it.
 * - not settled yet: held exactly when storage holds a token, the same test
 *   the stylesheet hides the page on — so the hero is held when, and only
 *   when, it cannot be seen. `null` is the hydration pass, before the browser's
 *   storage has been asked at all; that is held too, for the one render it
 *   lasts, so that nothing is started for a student and then called back.
 *
 * Kept apart from the component so each row above is a line in a test.
 */
export function heroHeld(settled: boolean | null, reader: boolean | null): boolean {
  if (settled !== null) return settled;
  return reader !== false;
}
