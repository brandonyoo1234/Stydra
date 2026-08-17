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

/**
 * How this reader's scrolls should move — the fourth spelling of the question
 * above, and the one that was missing.
 *
 * Scrolling was the one kind of movement in this app nobody thought of as
 * animation, and it is the kind that makes people ill. The stylesheet had it
 * right: `html { scroll-behavior: smooth }` for the landing page's anchors,
 * and `scroll-behavior: auto !important` inside the reduced-motion query to
 * take it back. But a `behavior` passed to `scrollIntoView` or `scrollTo` in
 * JavaScript is not the CSS property — the spec consults `scroll-behavior`
 * only when the option says `"auto"`, so an explicit `"smooth"` from our own
 * code walks straight past the media query and every `!important` in it. The
 * promise was kept exactly where the browser was deciding and broken at all
 * three places where we were.
 *
 * The worst of the three was the tutor conversation, which followed every
 * message by sliding the list under the reader — so a person with a vestibular
 * disorder got the whole panel moving once per turn, for the length of a
 * conversation.
 *
 * `"auto"` rather than `"instant"` for the reader who asked. `"auto"` hands the
 * question back to the CSS, which is where the two answers this app wants
 * already live: pinned to `auto` by the reduced-motion block for anything the
 * stylesheet reaches, and `auto` by initial value for a scrolling box it
 * doesn't — the tutor list is its own overflow container, and `scroll-behavior`
 * does not inherit into it. Both land on a scroll that does not animate.
 * `"instant"` would say the same thing without the stylesheet's help, and is a
 * value old engines reject outright: an unknown enum member in a scroll options
 * dictionary is a TypeError, not a shrug.
 *
 * Because of that, this answer is only true while the reduced-motion block
 * keeps that line. tests/motion-safe-scroll.test.ts holds both halves together.
 */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? "auto" : "smooth";
}
