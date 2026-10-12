/**
 * The arithmetic behind the study screens' feedback: how many in a row, which
 * runs are worth a burst, which option moves, which rating earns a flourish.
 *
 * Kept apart from the components that draw it because every one of these is a
 * claim the screen makes to a student ("3 in a row") and a claim is something
 * to test without a browser. Nothing here schedules, grades or stores
 * anything: it reads what the quiz and the review already know.
 */

import type { Verdict } from "@/lib/grade-answer";
import type { Ease } from "@/lib/spaced-repetition";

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

/**
 * Cards known in a row on the review, ending at the last one rated.
 *
 * The review's three buttons read Forgot, Got it and Easy and are stored as
 * `hard`, `medium` and `easy`. Got it and Easy are a card the student knew and
 * carry the run on; Forgot (`hard`) ends it, the way a wrong answer ends the
 * quiz's. Counted back from the newest rating, so the run named is the one
 * the student is on. A second look is not a rating and is never in the list:
 * the session writes nothing for it and neither does this.
 */
export function ratingRun(ratings: readonly Ease[]): number {
  let run = 0;
  for (let i = ratings.length - 1; i >= 0 && ratings[i] !== "hard"; i--) run++;
  return run;
}

/**
 * Answers recalled in a row in Write mode, ending at the last card settled.
 *
 * A typed answer is graded Correct, Almost there or Not quite, or not graded
 * at all when the grader stood aside and the student pressed Next without
 * marking it (`null`). Only Correct carries the run on. Almost is not a miss
 * on the schedule, but "3 in a row" beside an answer the screen has just
 * called incomplete would be the badge contradicting the panel under it, and
 * an answer nobody graded is not known to be anything.
 *
 * The list is the cards settled so far, in order, and the card being typed is
 * not in it: unlike the quiz's answers there is no empty slot at the tail to
 * step over.
 */
export function verdictRun(verdicts: readonly (Verdict | null)[]): number {
  let run = 0;
  for (let i = verdicts.length - 1; i >= 0 && verdicts[i] === "correct"; i--) run++;
  return run;
}

/**
 * What Write mode's verdict panel wears: the quiz's pop and drawn tick for
 * Correct, its shake for Not quite, nothing for Almost or for an answer
 * nothing graded. The panel rises in whatever the verdict (`study-fx-reveal`,
 * on the box around it: one element carries one animation).
 */
export function verdictFx(verdict: Verdict | null): string {
  return verdict === "correct" ? "study-fx-correct" : verdict === "incorrect" ? "study-fx-wrong" : "";
}

/**
 * The runs that get a burst. Few on purpose: a burst every answer is noise.
 * They thin out and do not stop: a thirty-card review used to mark nothing
 * after the tenth card, which is the stretch where a run is hardest to keep.
 */
export const RUN_MILESTONES: readonly number[] = [3, 5, 10, 15, 20, 30, 50];

export function isRunMilestone(run: number): boolean {
  return RUN_MILESTONES.includes(run);
}

/**
 * The eight sparks a milestone throws, as where each starts and where it goes.
 *
 * They used to start at the middle of the badge and fly out, which meant the
 * first half of every burst was eight coloured squares crossing "3 in a row".
 * Now each starts on the outside of the badge's edge, a gap clear of it, and
 * only travels further away: one that leaves the top goes up, one that leaves
 * the bottom goes down, the one on the left goes left. None starts on the
 * right, and none travels far to the right, because the badge sits a rem from
 * the panel's right edge and a spark past the edge of a phone would give the
 * page a sideways scroll for half a second.
 *
 * `at` is how far along that side it starts, in percent. `dx` / `dy` are px.
 */
export type Spark = { side: "top" | "bottom" | "left"; at: number; dx: number; dy: number; color: string };

export const SPARK_SIZE = 6;
/** Clear of the edge by more than a 6px square gains when it turns on its corner. */
export const SPARK_GAP = 4;

export const SPARKS: readonly Spark[] = [
  { side: "top", at: 8, dx: -12, dy: -18, color: "var(--primary)" },
  { side: "top", at: 36, dx: -4, dy: -24, color: "#FBBF24" },
  { side: "top", at: 64, dx: 4, dy: -24, color: "#60A5FA" },
  { side: "top", at: 92, dx: 10, dy: -18, color: "var(--primary)" },
  { side: "bottom", at: 86, dx: 8, dy: 18, color: "#F472B6" },
  { side: "bottom", at: 50, dx: 0, dy: 24, color: "#FBBF24" },
  { side: "bottom", at: 14, dx: -8, dy: 18, color: "#60A5FA" },
  { side: "left", at: 50, dx: -22, dy: 0, color: "#F472B6" },
];

/** Where a spark rests before it moves: its box wholly outside the badge's. */
export function sparkStart(spark: Spark): { left: string; top: string } {
  const out = `-${SPARK_SIZE + SPARK_GAP}px`;
  const along = `calc(${spark.at}% - ${SPARK_SIZE / 2}px)`;
  if (spark.side === "left") return { left: out, top: along };
  return { left: along, top: spark.side === "top" ? out : `calc(100% + ${SPARK_GAP}px)` };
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

/** How far past the last score a quiz has to land to be worth the big burst. */
export const BEST_BY = 2;

/**
 * The score a finished quiz went up from, or null when it did not go up.
 *
 * `prev` is the last score on the same number of questions and null when
 * there was none (lib/quiz-run-store.ts): a first quiz has nothing to be up
 * from, and an equal or lower score is not said.
 */
export function upFrom(score: number, prev: number | null | undefined): number | null {
  return typeof prev === "number" && score > prev ? prev : null;
}

/**
 * Whether the quiz that just ended gets the big burst: every question right,
 * or the last score beaten by two or more, and finished on this visit. Results
 * put back by a reload have been celebrated once already.
 *
 * One better than last time gets the line under the percent and no burst. A
 * single question is as often luck as learning, and a burst that fires on
 * every retake stops meaning anything.
 */
export function celebratesQuiz(
  was: { finished: boolean; live: boolean },
  now: { finished: boolean; score: number; total: number; prev?: number | null },
): boolean {
  if (was.finished || !was.live || !now.finished || now.total <= 0) return false;
  if (now.score === now.total) return true;
  const beaten = upFrom(now.score, now.prev);
  return beaten !== null && now.score - beaten >= BEST_BY;
}

/**
 * Which sentence the review's finish says about the streak, or none yet.
 *
 * Three facts, each of which can be missing. Whether today was written is not
 * known until the write answers (`known`), and until then nothing is said. A
 * day that was not written is said as that, with no number beside it: the
 * count would be yesterday's run, on the screen telling the student today may
 * not have joined it. A day that was written gets the count when the read of
 * the study days came back with one, and the uncounted sentence when it did
 * not: `null` is a read that failed or has not landed, and is never a zero.
 * A zero is not said either. A day on record is a streak of one at least, and
 * a read that disagrees with that is not one to quote.
 *
 * `back` is day one for a student who has studied before (`finishStreakOf` in
 * lib/finish-streak.ts): a welcome in place of the bare one-day line, never
 * beside it. Only on a count of exactly one, so a `returning` that arrives
 * with any other number changes nothing.
 */
export type FinishStreak =
  | { line: "none" }
  | { line: "notSaved" }
  | { line: "safe" }
  | { line: "back" }
  | { line: "days"; count: number };

export function finishStreak(
  day: { known: boolean; recorded: boolean },
  streak: number | null,
  returning = false,
): FinishStreak {
  if (!day.known) return { line: "none" };
  if (!day.recorded) return { line: "notSaved" };
  if (streak === null || !Number.isInteger(streak) || streak < 1) return { line: "safe" };
  if (streak === 1 && returning) return { line: "back" };
  return { line: "days", count: streak };
}
