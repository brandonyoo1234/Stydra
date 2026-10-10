/**
 * Which line of words a quiz answer gets back, once the page knows whether the
 * panel that explains a wrong answer is on the screen.
 *
 * `verdictKey` (lib/quiz-progress.ts) picks one of four lines each way, and
 * all four wrong lines end by pointing at that panel: "Not that one. The
 * reason is below." The panel is drawn only while an explanation is on its way or has
 * arrived. A quiz picked back up on a missed question has neither, on purpose:
 * the answer comes back with the run and the explanation, a second metered
 * call, does not. A failed explanation leaves neither as well. In both the
 * line pointed at nothing.
 *
 * So a wrong answer with no panel under it reads the one word that is true on
 * its own, `quiz.answerWrong` ("Incorrect"), which every language already has
 * for the announced verdict. A right answer never pointed anywhere and is not
 * changed.
 */
import { verdictKey } from "./quiz-progress";

export function verdictLineKey(correct: boolean, index: number, panelDrawn: boolean): string {
  if (!correct && !panelDrawn) return "answerWrong";
  return verdictKey(correct, index);
}
