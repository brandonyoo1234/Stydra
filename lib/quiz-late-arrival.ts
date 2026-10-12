import type { QuizQuestion } from "@/lib/quiz-shape";
import { readQuizRun, saveQuizRun, type StoredQuiz } from "@/lib/quiz-run-store";

/**
 * A quiz that arrives after the student has left the screen that asked for it,
 * and a plan that is read after the screen stopped waiting for it.
 *
 * Writing a quiz takes ten to twenty-five seconds, and a student on a phone
 * looks at something else in the app while it is written. The start request
 * used to be cut off by that tap. The route had usually reached the model by
 * then, so the attempt stayed on the meters and the questions were thrown
 * away; the student came back to Start quiz and paid the wait again.
 *
 * The request now outlives the screen, and this is what receives the answer
 * when nobody is mounted to: the questions go to the same store the screen
 * writes, as a run not yet begun, and the quiz page opens on its first question
 * the next time it is visited instead of on Start. Closing the tab still ends
 * the connection, and the route still voids that call.
 */

/** Who pressed Start, for which pack, and when. Taken at the press and never read again from the screen. */
export type StartPress = {
  userId: string | null;
  packId: number | null;
  /** `Date.now()` at the press. */
  at: number;
};

/**
 * The run to write down for an answer nobody is on screen to receive, or null
 * when nothing is to be written.
 *
 * Nothing while the screen is up: it holds the quiz and its own save effect
 * writes it. Nothing for a reply that carried no questions. Nothing without an
 * account or a pack to file it under, and those two are the press's own, so a
 * late answer cannot land under whoever is signed in by the time it arrives or
 * under the pack on screen then.
 *
 * And nothing over a run that was stored after the press. Start is only drawn
 * when there is no run, so a run found here was begun since: the student came
 * back, asked again and is answering that one, and their answers are not
 * replaced by questions they never saw.
 *
 * @param stored What the store holds for this account and pack now.
 */
export function lateQuizRun(
  asked: StartPress,
  onScreen: boolean,
  questions: QuizQuestion[] | null | undefined,
  stored: Pick<StoredQuiz, "at"> | null,
  now: number,
): StoredQuiz | null {
  if (onScreen) return null;
  if (!asked.userId || asked.packId === null) return null;
  if (!Array.isArray(questions) || questions.length === 0) return null;
  if (stored && stored.at > asked.at) return null;
  // The shape the screen's own save writes for a quiz just arrived: every
  // answer open, the first question up, stamped when it landed.
  return { questions, answers: new Array<number | null>(questions.length).fill(null), current: 0, at: now };
}

/** The store, as this needs it. Passed in by the tests; the browser's own otherwise. */
export type RunStore = {
  read: (userId: string | null, packId: number | null, now: number) => Pick<StoredQuiz, "at"> | null;
  save: (userId: string | null, packId: number | null, run: StoredQuiz) => void;
};

const BROWSER: RunStore = { read: readQuizRun, save: saveQuizRun };

/**
 * Keep the quiz that came back to a screen that has gone. True when it was
 * written down.
 */
export function keepLateQuiz(
  asked: StartPress,
  onScreen: boolean,
  questions: QuizQuestion[] | null | undefined,
  now: number = Date.now(),
  store: RunStore = BROWSER,
): boolean {
  // Asked first, because reading the store is not free of effects: it also
  // sweeps this account's stale runs.
  if (lateQuizRun(asked, onScreen, questions, null, now) === null) return false;
  const run = lateQuizRun(asked, onScreen, questions, store.read(asked.userId, asked.packId, now), now);
  if (run === null) return false;
  store.save(asked.userId, asked.packId, run);
  return true;
}

/**
 * The plan if it can be read within `ms`, and null if not, with the late
 * answer handed to `onLate` when it does arrive.
 *
 * A refusal at the month limit is drawn without waiting long for the plan, and
 * a plan nobody could read is not taken as free. That left a free account on a
 * slow connection with a refusal and no link to the plans, for good: the read
 * was raced once and its answer dropped. The answer is still on its way after
 * the race is lost, and it is the one thing that screen is missing.
 *
 * `onLate` is called at most once, only after null has been answered, and only
 * with a plan: a read that failed says nothing late either.
 */
export function planInTime(
  read: Promise<string | null>,
  ms: number,
  onLate: (plan: string) => void,
): Promise<string | null> {
  return new Promise((resolve) => {
    let waiting = true;
    const timer = setTimeout(() => {
      waiting = false;
      resolve(null);
    }, ms);
    void read.catch(() => null).then((plan) => {
      if (waiting) {
        waiting = false;
        clearTimeout(timer);
        resolve(plan);
      } else if (plan) {
        onLate(plan);
      }
    });
  });
}
