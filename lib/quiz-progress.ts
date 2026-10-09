import type { IconName } from "@/components/Icon";
/**
 * What a finished quiz is worth.
 *
 * Two things lived inline on the quiz screen and neither survived contact with
 * the rest of the app.
 *
 * The score was computed twice — once for the header, once inside `handleNext`
 * — from `answers.filter(...)`, walking the answers rather than the questions.
 * Two copies of one sum is one copy too many, and walking the shorter of the
 * two arrays is the wrong denominator the day they disagree.
 *
 * The verdict was a pair of parallel ternary ladders: `percentage >= 80 ? "🏆"
 * : percentage >= 60 ? "👍" : "📚"` for the emoji, and the same two numbers
 * again for the sentence underneath it. Moving one thumb without the other
 * would have handed a student a trophy over "Keep going — review the pack and
 * try again!". One ladder, here.
 *
 * There is no XP here on purpose. The results screen used to announce
 * "+{score × 15} XP earned", and nothing anywhere received it: every screen
 * that shows a level derives XP from the library with `xpFromCards`, so a
 * student who scored 10/10 was told they'd earned 150 XP and then watched
 * their level not move. What a quiz actually earns is the day — see
 * `logStudySession` — and that is what the results screen says now.
 */
import type { QuizQuestion } from "@/lib/quiz-shape";

/** How well it went, in the three bands the results screen has words for. */
export type Band = "excellent" | "good" | "keep";

export type QuizResult = {
  /** Questions answered correctly. */
  score: number;
  total: number;
  /** 0–100, rounded. An empty quiz is 0, not NaN. */
  percent: number;
  band: Band;
  icon: IconName;
};

/**
 * Highest band first — `bandFor` takes the first rung the percentage clears,
 * so the order here is the order of the ladder.
 */
const BANDS: readonly { band: Band; min: number; icon: IconName }[] = [
  { band: "excellent", min: 80, icon: "trophy" },
  { band: "good", min: 60, icon: "check" },
  { band: "keep", min: 0, icon: "book" },
];

/**
 * Answers matching the question they were given to.
 *
 * Walks the questions, not the answers: `answers` is sized from `questions`
 * when the quiz starts, but they are separate pieces of state and a quiz that
 * ends early must still be marked out of every question it asked. An
 * unanswered slot is `null`, which matches no `correct` index.
 */
export function quizScore(
  answers: readonly (number | null)[],
  questions: readonly QuizQuestion[]
): number {
  let score = 0;
  for (let i = 0; i < questions.length; i++) {
    if (answers[i] === questions[i].correct) score++;
  }
  return score;
}

/** Questions the student has actually answered, right or wrong. */
export function answeredCount(answers: readonly (number | null)[]): number {
  return answers.filter((a) => a !== null).length;
}

/**
 * How full the bar over the question should be, and the number printed on the
 * line above it.
 *
 * The bar used to be `(current + 1) / total` — where the student is standing,
 * not what they have done. On the last question of a ten-question quiz, read
 * or unread, nothing picked, it was already full, while the label beside it on
 * the same line read "9 answered". Recall mode on the pack screen has always
 * had this right (`current + (result ? 1 : 0)`); this screen kept a second copy
 * of the idea, and the copy was wrong.
 *
 * Counting answers instead of position makes the two numbers on that line the
 * same number, and means a quiz picked back up half-answered draws the bar it
 * earned rather than the one its cursor happened to reach.
 */
export function quizProgress(
  answers: readonly (number | null)[],
  total: number
): {
  /** Questions answered, right or wrong — the number beside the bar. */
  answered: number;
  /** 0–100. Full only once every question has an answer. */
  percent: number;
} {
  const answered = answeredCount(answers);
  return { answered, percent: total > 0 ? (answered / total) * 100 : 0 };
}

/** How many different lines each verdict has; `quiz.right1`…`quiz.right4`, `quiz.wrong1`…`quiz.wrong4`. */
export const VERDICT_LINES = 4;

/**
 * The dictionary key, in the `quiz` namespace, for the line of words an answer
 * gets back.
 *
 * Chosen by the question's place in the quiz and nothing else, so four right
 * answers running read four different lines, a resumed question says what it
 * said the first time, and nothing here is random: a random pick differs
 * between two renders of the same answer, and the line would change under the
 * student's eyes when the explanation arrived.
 */
export function verdictKey(correct: boolean, index: number): string {
  const n = Number.isFinite(index) && index > 0 ? Math.floor(index) : 0;
  return `${correct ? "right" : "wrong"}${(n % VERDICT_LINES) + 1}`;
}

/**
 * The dictionary key for a question that is a landmark, or `null` for one that
 * is not: the last question, and the one that reaches the middle,
 * `ceil(total / 2)`.
 *
 * The last wins where they are the same question. The first question is never
 * "halfway": in a quiz of one or two it would be by the arithmetic, and it
 * would be the first thing the quiz said, before anything was answered.
 */
export function quizMilestone(current: number, total: number): "halfway" | "lastQuestion" | null {
  if (!(total > 0) || current < 0 || current >= total) return null;
  if (current === total - 1) return "lastQuestion";
  if (current > 0 && current + 1 === Math.ceil(total / 2)) return "halfway";
  return null;
}

function bandFor(percent: number) {
  // The last rung is min 0, so this cannot fall through — but a `?? BANDS[2]`
  // would hide a table someone edited into having no floor.
  for (const b of BANDS) if (percent >= b.min) return b;
  return BANDS[BANDS.length - 1];
}

export function quizResult(
  answers: readonly (number | null)[],
  questions: readonly QuizQuestion[]
): QuizResult {
  const total = questions.length;
  const score = quizScore(answers, questions);
  const percent = total > 0 ? Math.round((score / total) * 100) : 0;
  const { band, icon } = bandFor(percent);
  return { score, total, percent, band, icon };
}

/**
 * The dictionary key for a band's sentence, in the `quiz` namespace.
 *
 * Derived rather than kept as a second list, for the reason `levelKey` is: a
 * fourth band added to the table above can then only be untranslated, never
 * silently mapped to somebody else's sentence.
 */
export function bandKey(band: Band): string {
  return `result${band[0].toUpperCase()}${band.slice(1)}`;
}
