/**
 * What a row of the Quiz tab says about the pack it opens.
 *
 * Every row said "Start quiz". A pack with a run stopped at question 4 of 10
 * said it and opened on question 4; a pack whose quiz was finished yesterday
 * said it and opened on yesterday's results. And the score to beat, which the
 * results screen makes a point of ("Up from 6/10 last time"), was nowhere on
 * the one screen where a student chooses what to be quizzed on.
 *
 * Both facts are already in the browser (lib/quiz-run-store.ts), so the row
 * reads them and says what the press will do. No request is made for it.
 */
import { quizResult } from "./quiz-progress";
import { readQuizRun, readQuizScore, type StoredQuiz, type StoredScore } from "./quiz-run-store";

export type QuizPickerLabel =
  | { kind: "start" }
  /** `n` is the question the quiz opens on, counted from 1. */
  | { kind: "resume"; n: number; total: number }
  | { kind: "score"; score: number; total: number };

const START: QuizPickerLabel = { kind: "start" };

/**
 * The choice, with nothing read.
 *
 * A run comes before a score because the run is what the row opens: a quiz
 * left part-way opens on its question whatever was scored before it, and a
 * finished one opens on its own results, so its score is counted from its own
 * answers the way that screen counts it. The stored score is what is left
 * after Retake has removed the run, or after the run's week has passed.
 */
export function quizPickerLabel(run: StoredQuiz | null, score: StoredScore | null): QuizPickerLabel {
  if (run && !run.finished) return { kind: "resume", n: run.current + 1, total: run.questions.length };
  if (run) {
    const done = quizResult(run.answers, run.questions);
    return { kind: "score", score: done.score, total: done.total };
  }
  if (score) return { kind: "score", score: score.score, total: score.total };
  return START;
}

/**
 * The label for one pack of one account, read from this browser.
 *
 * Call it from an effect, never while rendering: it reads localStorage, which
 * the server does not have, and both reads remove what has expired. A browser
 * that refuses the read is a browser with no quiz on record, and the row says
 * "Start quiz" as it always did.
 *
 * Both store reads answer null for a browser like that today, so the catch
 * here is for the day one of them does not: this runs once per row inside the
 * load of a whole screen, and a throw there is a Quiz tab that says it could
 * not load the packs it has just loaded.
 *
 * @param store Injected so a test can hand it a read that throws.
 */
export function readQuizPickerLabel(
  userId: string | null | undefined,
  packId: number,
  now: number = Date.now(),
  store: { run: typeof readQuizRun; score: typeof readQuizScore } = { run: readQuizRun, score: readQuizScore },
): QuizPickerLabel {
  try {
    return quizPickerLabel(store.run(userId, packId, now), store.score(userId, packId, now));
  } catch {
    return START;
  }
}
