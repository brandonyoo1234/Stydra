/**
 * Going back to a quiz to take it again, from somewhere other than the quiz.
 *
 * The quiz page keeps a finished run for a week and redraws its results on
 * every visit (lib/quiz-run-store.ts): the score, the list of misses, and a
 * first button that deals those misses on the pack page. That is right for a
 * reload. It is wrong for the student who has just been through those cards
 * and pressed "Retake the quiz" at the end of them: a plain link to the quiz
 * showed the score they left, with the same two cards one press away a third
 * time, and the real retake was a ghost button under every reviewed question.
 *
 * So the press does what the quiz's own Retake does to the stored run, and
 * the quiz opens on its start screen. Only a run the student has seen the
 * results of goes. One still being answered is a quiz already retaken, in
 * another tab or before a reload, and the link lands in the middle of it with
 * every answer kept.
 *
 * It buys nothing by itself. The new quiz is a metered generation, and the
 * start screen is where the student presses for it, or meets the month's
 * limit, exactly as after the quiz page's own Retake.
 */
import { clearQuizRun, readQuizRun } from "@/lib/quiz-run-store";

/**
 * Forget this account's finished quiz on this pack, so the quiz opens ready
 * for a new one.
 *
 * @returns whether there was a finished run to forget.
 */
export function forgetFinishedQuiz(
  userId: string | null | undefined,
  packId: number | null,
  now: number = Date.now(),
): boolean {
  const run = readQuizRun(userId, packId, now);
  if (!run?.finished) return false;
  clearQuizRun(userId, packId);
  return true;
}
