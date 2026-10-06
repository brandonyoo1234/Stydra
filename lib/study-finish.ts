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
 *
 * Exit never asks. A paused summary (the clock) is a student leaving early, and
 * Exit on a second look draws the finished pass's summary without the lap
 * having been done; neither is this function's caller.
 */
export function finishCelebrates(at: { wasOver: boolean; isOver: boolean; rated: number }): boolean {
  return !at.wasOver && at.isOver && at.rated > 0;
}
