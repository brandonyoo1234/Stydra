/**
 * "Has this person asked for less movement?", asked in one place.
 *
 * Three things in the app move on their own — the confetti burst, the hero
 * reel on the landing page, and everything Framer draws — and until now each
 * one decided for itself whether to ask. Framer asks, through
 * `MotionConfig reducedMotion="user"`. The confetti asks, in its own spelling.
 * The hero reel did not ask at all, and the reason it is easy to see how that
 * happened is that it sits *inside* the MotionConfig: the panel looked covered,
 * and the thing that wasn't covered was the only part of it that isn't a Framer
 * animation. A question with two spellings is a question with a third one
 * missing, and nobody notices the missing one because the other two are there.
 *
 * So this is the spelling. The media query is `prefers-reduced-motion: reduce`
 * and not the boolean form `prefers-reduced-motion`, which matches on any value
 * of the feature — including `no-preference` in browsers that report it — and
 * would turn every animation in the app off for everyone.
 *
 * A function rather than a hook, because both callers ask from an effect. A
 * hook's advantage is being readable during render, and during render is
 * exactly where this cannot be read: the server has no media query, so a
 * component that branched on it would hydrate into a mismatch for the people
 * the branch is for. framer-motion's `useReducedMotion` has the same shape as
 * this underneath and doesn't re-run on a change either.
 */
export function prefersReducedMotion(): boolean {
  // `window.matchMedia?.(…).matches` — the spelling this replaces — throws
  // rather than answering when a browser has no matchMedia, because the
  // optional call returns undefined and `.matches` is then read off it.
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches === true;
}
