/**
 * When /upload brings the first flashcard on screen by itself.
 *
 * The cards are the last of a pack's three sections to stream, and on a phone
 * they sit two screens down: measured at 390×844, the first card was in the
 * page 40 seconds after Generate and on the screen never — scrollY stayed at 0
 * until "Start studying" appeared at the top 72 seconds in. The banner said
 * "cards so far", and the cards it was counting were somewhere the student had
 * no reason to look.
 *
 * So the first card scrolls its section into view, the way /try brings its
 * result block on screen (`revealResult` in app/try/page.tsx). Asked once per
 * run, at the first card, and never again that run whatever the answer was —
 * the page holds that part, because it is about when to ask rather than what
 * to answer. Not for a student who has already scrolled, swiped or pressed a
 * key since pressing Generate: they are reading something, and pulling the page
 * out from under them is worse than the wait was. And not when the section's
 * heading is already in the top half of the screen, where the first card is
 * visible without moving anything.
 */

/** The input that means a student is steering the page themselves. */
export const MOVED_BY_HAND = ["wheel", "touchmove", "keydown"] as const;

export type RevealAsk = {
  /** The student has scrolled, swiped or pressed a key since this run began. */
  movedByHand: boolean;
  /** The cards section's top, relative to the viewport. */
  top: number;
  /** The viewport's height. */
  viewport: number;
};

export function revealsCards(at: RevealAsk): boolean {
  return !at.movedByHand && at.top > at.viewport / 2;
}
