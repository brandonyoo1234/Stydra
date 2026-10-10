/**
 * A quiz in progress, kept where the student left it.
 *
 * Same shape of loss as lib/study-plan-store.ts and a larger one. A quiz is a
 * metered model call — app/api/quiz/route.ts counts it against the student's
 * month before it spends anything — and the questions lived in `useState` and
 * nowhere else. So did the answers. Tapping a notification on a phone, taking
 * a call, or switching tabs long enough for the browser to evict the page threw
 * away both: the generation they paid for, and the six answers they had already
 * given it. What they came back to was the start screen, and the only button on
 * it buys another quiz.
 *
 * Browser-local for the same reason as the study plan: a column is a migration
 * the owner runs by hand against the live project, and a quiz run is the least
 * durable thing in the app to spend one on. The cost is that a quiz started on
 * a laptop can't be finished on a phone, which is not how anyone takes a quiz.
 *
 * Keyed per account and per pack (lib/user-scope.ts). Two students on a school
 * computer must not resume each other's quiz, and one pack's quiz is not
 * another's.
 */
import { scopedKey } from "@/lib/user-scope";
import { sweepScoped } from "@/lib/store-sweep";
import { arrayItems, objectFields } from "@/lib/model-json";
import { coerceQuizQuestions, type QuizQuestion } from "@/lib/quiz-shape";
import { coerceReasons } from "@/lib/quiz-reasons";

const QUIZ_PREFIX = "stydra-quiz-run-";

/**
 * How long a quiz is still worth coming back to, in milliseconds — finished or
 * not.
 *
 * Counted from when it was generated rather than from the last visit, so a
 * quiz that gets opened and abandoned every day doesn't live forever. A week
 * covers the reason this exists — the interruption, the closed tab, the
 * "I'll finish this tonight" — and stops well short of the point where the
 * questions are about a deck the student has since rewritten.
 */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The most a quiz run may take of the shared store.
 *
 * Ten questions and four options each is a few kilobytes; this is the backstop
 * for a model that wrote something far longer, and the room it is protecting
 * belongs to the lecture autosave in lib/notes-draft.ts — audio that cannot be
 * recorded again, against a quiz that can be generated for the price of one
 * request.
 */
const MAX_QUIZ_CHARS = 100_000;

/** A quiz run as it is written down. */
export type StoredQuiz = {
  questions: QuizQuestion[];
  /** One slot per question: the option the student picked, or null. */
  answers: (number | null)[];
  /** Which question is on screen. */
  current: number;
  /** When the quiz was generated, as `Date.now()`. */
  at: number;
  /**
   * The student has seen the results of this run.
   *
   * Present and `true`, or absent — never `false` — so a run written before
   * this field existed reads exactly as it did: a quiz still being taken.
   *
   * A finished run used to be removed on the spot, on the reasoning that there
   * was nothing left to resume. There was: the score, and the list of what was
   * got wrong, which is the screen a student leaves to go and look something
   * up. A phone that discarded the tab meanwhile brought them back to Start,
   * whose only button buys ten different questions. The results are the thing
   * the generation was paid for, so they are kept for as long as the questions
   * would have been.
   */
  finished?: true;
  /**
   * One slot per question: the reason the student was shown for missing it,
   * or null (lib/quiz-reasons.ts).
   *
   * Absent on a run written before this field existed and on a run with
   * nothing explained, so both read exactly as they did. Each reason is a
   * metered call already paid for; kept here, the results can still say why
   * after Next, after a reload and after a phone discarded the tab.
   */
  explanations?: (string | null)[];
};

/**
 * A stored run, read back as the thing it claims to be — or nothing.
 *
 * All-or-nothing about the questions, which is the one place this is stricter
 * than `coerceQuizQuestions`. That function is for model output, where dropping
 * the one broken question out of ten is the salvage worth having. Here the
 * questions are already paired with answers by position, so dropping one
 * renumbers the rest — and the student is then shown their answer to question
 * four against question five, and marked wrong on both.
 */
function coerceRun(raw: string | null): StoredQuiz | null {
  let value: unknown;
  try {
    value = raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
  const o = objectFields(value);
  if (!o) return null;

  const stated = arrayItems(o.questions);
  const questions = coerceQuizQuestions(stated);
  if (!questions.length || questions.length !== stated.length) return null;

  // One slot per question, and every filled one an option that exists. A
  // `correct` index is checked by the coercion above; this is the other half of
  // the same worry, on the number the student chose rather than the right one.
  const answers = arrayItems(o.answers);
  if (answers.length !== questions.length) return null;
  const picked: (number | null)[] = [];
  for (const [i, answer] of answers.entries()) {
    if (answer === null) {
      picked.push(null);
      continue;
    }
    if (!Number.isInteger(answer) || (answer as number) < 0) return null;
    if ((answer as number) >= questions[i].options.length) return null;
    picked.push(answer as number);
  }

  const current = o.current;
  if (!Number.isInteger(current) || (current as number) < 0) return null;
  if ((current as number) >= questions.length) return null;

  const at = o.at;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;

  const run: StoredQuiz = { questions, answers: picked, current: current as number, at };
  // Only the one value that means it. Anything else in the slot — `false`, a
  // string, a 1 — is a run this module did not write, and reading it as
  // finished would show a results screen over a quiz with questions unanswered.
  if (o.finished === true) run.finished = true;
  // The reasons are the one part of a run that can be wrong without the run
  // being wrong: a list of another length, or one holding something that is
  // not text, is dropped and the questions and answers are kept. The student
  // loses the "why" and not the quiz.
  const reasons = coerceReasons(o.explanations, questions.length);
  if (reasons) run.explanations = reasons;
  return run;
}

/**
 * Is a stored run still one this student could sit back down to — to finish
 * it, or to read what it said about them?
 *
 * Everything the question needs is inside the run, which is what lets it be
 * asked about a pack nobody is looking at — see the sweep below.
 */
function resumable(run: StoredQuiz | null, now: number): run is StoredQuiz {
  // `now - at` rather than `at > now - MAX_AGE_MS` so a clock that went
  // backwards — a device correcting its time, a timezone change on a machine
  // that keeps local time in the RTC — reads as old rather than as fresh.
  return run !== null && Math.abs(now - run.at) <= MAX_AGE_MS;
}

/**
 * The quiz this account left on this pack — part-way through, or finished and
 * showing its results — if it is still worth coming back to.
 *
 * Removes what it rejects, and — because this screen is the only thing in the
 * app that ever knows one of these keys exists — the runs this account left on
 * every *other* pack that have gone the same way. Without that second half the
 * week above is the life of the offer rather than the life of the bytes: a pack
 * quizzed once in March and never opened again keeps its questions, and the
 * student's answers to them, until the browser is wiped. See lib/store-sweep.ts.
 *
 * @param now Injected so a test can be on a different day.
 */
export function readQuizRun(
  userId: string | null | undefined,
  packId: number | null,
  now: number = Date.now(),
): StoredQuiz | null {
  if (packId === null) return null;
  const key = scopedKey(QUIZ_PREFIX + packId, userId);
  if (!key) return null;
  let resumed: StoredQuiz | null = null;
  try {
    const run = coerceRun(localStorage.getItem(key));
    if (resumable(run, now)) resumed = run;
    else localStorage.removeItem(key);
  } catch {
    // Storage off, full, or holding something this can't read. No quiz to
    // resume, which is the answer this screen gave to every visit before.
  }
  sweepScoped(QUIZ_PREFIX, userId, (_key, raw) => !resumable(coerceRun(raw), now));
  return resumed;
}

/**
 * Write the run down.
 *
 * Silent on failure: the quiz is on screen either way, and a student halfway
 * through one is the last person to interrupt with a message about a disk.
 */
export function saveQuizRun(
  userId: string | null | undefined,
  packId: number | null,
  run: StoredQuiz,
): void {
  if (packId === null || !run.questions.length) return;
  const key = scopedKey(QUIZ_PREFIX + packId, userId);
  if (!key) return;
  const { questions, answers, current, at } = run;
  try {
    // The fields by name rather than the object as handed over. The caller
    // is a component holding a whole pack, and the day somebody passes this the
    // wrong object the deck goes into the shared store with the quiz.
    //
    // `finished` is written only when it is true, and `explanations` only when
    // one was kept, so an unfinished run with nothing explained is the same
    // four fields it has always been. Both are held to the same cap and the
    // same week as the rest.
    const fields = run.finished === true ? { questions, answers, current, at, finished: true } : { questions, answers, current, at };
    // The reasons count against the same cap, and they are what goes first.
    // A run that a few long reasons push over it is written without them: the
    // questions and the answers are the quiz, and a run that is not written
    // at all comes back as Start. A list that is not one slot per question is
    // not written either.
    const explanations = coerceReasons(run.explanations, questions.length);
    let json = JSON.stringify(explanations ? { ...fields, explanations } : fields);
    if (explanations && json.length > MAX_QUIZ_CHARS) json = JSON.stringify(fields);
    if (json.length > MAX_QUIZ_CHARS) return;
    localStorage.setItem(key, json);
  } catch {
    // Private mode, or a full quota — see MAX_QUIZ_CHARS for whose room this is.
  }
}

/**
 * Forget the run.
 *
 * For Retake, which is the one way a run stops being one. Finishing is not: a
 * finished run is kept, marked `finished`, so a reload of the results screen
 * shows the results again rather than a Start button that buys another quiz.
 */
export function clearQuizRun(userId: string | null | undefined, packId: number | null): void {
  if (packId === null) return;
  const key = scopedKey(QUIZ_PREFIX + packId, userId);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to do and nothing to say: the run on screen is already gone.
  }
}

/**
 * The score of the last quiz finished on a pack, kept so the next one can be
 * told it did better.
 *
 * Not part of the run above, and on purpose. A run is one quiz, and Retake
 * removes it (so does lib/quiz-retake.ts, from the pack page) before the next
 * one is bought; the score to beat is the one thing about it the next quiz
 * needs, so it is written under a prefix of its own that `clearQuizRun` and
 * the week's sweep of runs never match.
 *
 * `run` is the `at` of the quiz that earned the score, and `prev` is the score
 * that quiz was measured against when it ended. Together they are what lets a
 * reload of the results say "up from 6/10" again: the record on disk is by
 * then this quiz's own, and comparing the score on screen with it would be
 * comparing a quiz with itself.
 */
export type StoredScore = {
  score: number;
  total: number;
  /** When it was finished, as `Date.now()`. */
  at: number;
  /** The `at` of the quiz it was scored on. */
  run: number;
  /** The score before it on the same number of questions, or null. */
  prev: number | null;
};

const SCORE_PREFIX = "stydra-quiz-score-";

/**
 * How long a score is still "last time".
 *
 * Its own life, three months, counted from the finish: a term's worth of
 * coming back to one pack, and an end for a key that is otherwise written once
 * per pack and removed by nothing. Reading any pack's score sweeps this
 * account's expired ones on every other pack, the way the runs are swept.
 */
const SCORE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

const isCount = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;

function coerceScore(raw: string | null): StoredScore | null {
  let value: unknown;
  try {
    value = raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
  const o = objectFields(value);
  if (!o) return null;
  const { score, total, at, run, prev } = o;
  if (!isCount(score) || !isCount(total) || total < 1 || score > total) return null;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  if (typeof run !== "number" || !Number.isFinite(run)) return null;
  if (prev !== null && (!isCount(prev) || prev > total)) return null;
  return { score, total, at, run, prev };
}

function stillLastTime(score: StoredScore | null, now: number): score is StoredScore {
  return score !== null && Math.abs(now - score.at) <= SCORE_MAX_AGE_MS;
}

/**
 * The last score this account finished this pack's quiz with, or nothing:
 * another account, another pack, a value this module did not write and one
 * past its three months all read the same way.
 */
export function readQuizScore(
  userId: string | null | undefined,
  packId: number | null,
  now: number = Date.now(),
): StoredScore | null {
  if (packId === null) return null;
  const key = scopedKey(SCORE_PREFIX + packId, userId);
  if (!key) return null;
  let kept: StoredScore | null = null;
  try {
    const score = coerceScore(localStorage.getItem(key));
    if (stillLastTime(score, now)) kept = score;
    else localStorage.removeItem(key);
  } catch {
    // Storage off or unreadable: no last time, which is a first quiz.
  }
  sweepScoped(SCORE_PREFIX, userId, (_key, raw) => !stillLastTime(coerceScore(raw), now));
  return kept;
}

/**
 * Write down the score a quiz just ended on, and answer with the one it had
 * to beat: the last score on the same number of questions, or null.
 *
 * Read first, then written, in that order and in one place, so no caller can
 * compare a quiz with the record of itself. A different total is a pack that
 * has been edited since, and 9 of 10 against 6 of 8 is not a sentence. Asked
 * twice about the same quiz (two tabs on one results screen) it writes once
 * and gives the same answer both times.
 */
export function recordQuizScore(
  userId: string | null | undefined,
  packId: number | null,
  done: { score: number; total: number; run: number },
  now: number = Date.now(),
): number | null {
  if (packId === null) return null;
  const key = scopedKey(SCORE_PREFIX + packId, userId);
  if (!key) return null;
  const last = readQuizScore(userId, packId, now);
  if (last && last.run === done.run) return last.prev;
  const prev = last && last.total === done.total ? last.score : null;
  try {
    const { score, total, run } = done;
    localStorage.setItem(key, JSON.stringify({ score, total, at: now, run, prev }));
  } catch {
    // Private mode or a full quota. This finish still knows what it beat.
  }
  return prev;
}
