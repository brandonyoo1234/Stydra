/**
 * The arithmetic behind the study screens' feedback: how many in a row, which
 * runs are worth a burst, which option moves, which rating earns a flourish.
 *
 * Kept apart from the components that draw it because every one of these is a
 * claim the screen makes to a student ("3 in a row") and a claim is something
 * to test without a browser. Nothing here schedules, grades or stores
 * anything: it reads what the quiz and the review already know.
 */

/**
 * Correct answers in a row, ending at the last question answered.
 *
 * Counted back from the newest answer, not forward from the first, so one miss
 * resets it and the run a student is on is the one the screen names. An
 * unanswered slot is `null` and is skipped at the tail only: the question on
 * screen has no answer yet and should not end a run it has not been part of.
 */
export function correctRun(
  answers: readonly (number | null)[],
  questions: readonly { correct: number }[],
): number {
  let i = Math.min(answers.length, questions.length) - 1;
  while (i >= 0 && (answers[i] === null || answers[i] === undefined)) i--;
  let run = 0;
  for (; i >= 0 && answers[i] === questions[i].correct; i--) run++;
  return run;
}

/** The runs that get a burst. Few on purpose: a burst every answer is noise. */
export const RUN_MILESTONES: readonly number[] = [3, 5, 10];

export function isRunMilestone(run: number): boolean {
  return RUN_MILESTONES.includes(run);
}

/** A run is named from two: "1 in a row" is not a run. */
export function showsRun(run: number): boolean {
  return run >= 2;
}

/**
 * The classes an answer option wears.
 *
 * `live` is "this answer was picked on this visit". A quiz picked back up
 * mid-question comes back already answered, and replaying a pop or a shake for
 * a press that happened yesterday would be the screen acting out something the
 * student did not just do.
 */
export function optionFx(live: boolean, isSelected: boolean, isCorrect: boolean): string {
  if (!live) return "study-fx-option";
  if (isSelected) return isCorrect ? "study-fx-option study-fx-correct" : "study-fx-option study-fx-wrong";
  return isCorrect ? "study-fx-option study-fx-hint" : "study-fx-option";
}

export type RatingCounts = { rated: number; easy: number; hard: number };

/**
 * Which flourish a rating earns: Easy its own, Got it its own, Forgot none.
 *
 * Read off the session's counters before and after, so the review's `rate`
 * does not have to tell anybody what was pressed. A count that did not go up
 * by exactly one is not a rating (a session restored, or put back to its
 * start) and earns nothing.
 */
export function ratingFlourish(before: RatingCounts, after: RatingCounts): "good" | "easy" | null {
  if (after.rated !== before.rated + 1) return null;
  if (after.hard > before.hard) return null;
  return after.easy > before.easy ? "easy" : "good";
}

/**
 * Whether the quiz that just ended gets the big burst: every question right,
 * and finished on this visit. Results put back by a reload have been
 * celebrated once already.
 */
export function celebratesQuiz(
  was: { finished: boolean; live: boolean },
  now: { finished: boolean; score: number; total: number },
): boolean {
  return !was.finished && was.live && now.finished && now.total > 0 && now.score === now.total;
}
