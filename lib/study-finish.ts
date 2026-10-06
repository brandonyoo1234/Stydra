import type { Ease } from "@/lib/spaced-repetition";

/**
 * Whether the press that was just made earns the pack's end-of-session burst.
 *
 * The daily review has ended with confetti since it was built
 * (components/ReviewSession.tsx fires on `next.finished`), and a perfect quiz
 * does too. The pack's own study screen — the first session every new account
 * has, since the sample pack opens straight into it — ended on a still icon.
 *
 * The answer is asked in the handler of the rating (or, in recall, the Next)
 * that finishes the session, and nowhere else, which is what keeps it off every
 * summary that is not the student finishing:
 *
 * - `wasOver`: the session was already finished before this press, so this is
 *   not the press that finished it. Nothing replays.
 * - `isOver`: the session is finished after it. A pass that ends with Hard
 *   cards still owed a second look is not — the burst waits for the lap, so it
 *   lands with the summary and not over a card that is still being asked.
 * - `rated`: a session that rated nothing has nothing to celebrate. The same
 *   floor the summary puts under the return day and the offer.
 * - `known`: where something other than the student says how each card went
 *   (recall, graded by the model or against the answer), how many came back
 *   right or partly right. Six typed answers all marked "Not quite" used to
 *   get 160 pieces of confetti over a summary reading 0 correct. Left out
 *   where a rating is the student's own word (the flashcards): every card
 *   rated is the finish there, Forgot included.
 *
 * Exit never asks. A paused summary (the clock) is a student leaving early, and
 * Exit on a second look draws the finished pass's summary without the lap
 * having been done; neither is this function's caller.
 */
export function finishCelebrates(at: { wasOver: boolean; isOver: boolean; rated: number; known?: number }): boolean {
  return !at.wasOver && at.isOver && at.rated > 0 && (at.known === undefined || at.known > 0);
}

/**
 * The ratings behind "3 in a row" on the pack's own study card.
 *
 * The daily review keeps a plain list, because a card there is rated once and
 * never gone back to. Here Prev goes back, and a rating on a card already
 * rated is a correction: it takes the place of that card's rating, where it
 * stood, and adds no card to the run. So each rating is kept with its card.
 *
 * `live` is "the count on screen was just earned by a press". A second look
 * is not a rating: it leaves the list as it was and goes quiet, the way the
 * review's does, and so does coming back from a pause (`quietRun`), where the
 * badge is drawn again with a count from earlier.
 */
export type PackRun = { ratings: readonly { card: number; ease: Ease }[]; live: boolean };

/** A session that has rated nothing. Study again starts from here. */
export const NO_RUN: PackRun = { ratings: [], live: false };

export function runAfterPress(run: PackRun, press: { card: number; ease: Ease; secondLook: boolean }): PackRun {
  if (press.secondLook) return quietRun(run);
  const rating = { card: press.card, ease: press.ease };
  const at = run.ratings.findIndex((r) => r.card === press.card);
  const ratings = at === -1 ? [...run.ratings, rating] : run.ratings.map((r, i) => (i === at ? rating : r));
  return { ratings, live: true };
}

/** The same count, not acted out again. */
export function quietRun(run: PackRun): PackRun {
  return run.live ? { ratings: run.ratings, live: false } : run;
}

/** Oldest first, for `ratingRun` in lib/study-fx.ts. */
export function runEases(run: PackRun): Ease[] {
  return run.ratings.map((r) => r.ease);
}
