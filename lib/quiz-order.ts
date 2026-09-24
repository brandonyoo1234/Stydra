/**
 * Where the right answer sits among a question's four options.
 *
 * The prompt in app/api/quiz/route.ts used to ask the model to spread correct
 * answers across all four positions, and nothing checked that it did. It
 * didn't: the ww1 deck through the real quiz model came back with the answer at
 * option B in nine questions out of ten. A student who picks B every time
 * scores 9/10 and notices by question three, and the score the quiz shows —
 * and shares as a Story card — stops measuring anything.
 *
 * So the position is decided here, in code. The prompt does now ask for the
 * answer first, but for a different reason — so the wrong options can be
 * written to its length (see `answerLengthRatio` below) — and where the model
 * puts it decides nothing, because this deals every question whichever index
 * `correct` names. Only the route calls this, and only on a quiz it has just
 * generated. lib/quiz-shape.ts must stay in the order it was given, because
 * lib/quiz-run-store.ts reads a saved quiz back through it and a saved quiz
 * stores the student's answers as option indexes: a quiz reshuffled on resume
 * would mark right answers wrong.
 */
import type { QuizQuestion } from "@/lib/quiz-shape";

/**
 * The same question with its options in a random order, and `correct` moved
 * with its option.
 *
 * Fisher-Yates on a copy, so the question the caller holds keeps its order.
 * `random` is injectable so a test can pin the order, and has the shape of
 * `Math.random`: a number in [0, 1).
 *
 * The answer is found again by its text, which is safe only because
 * `coerceQuizQuestion` drops any question with two options that read the same.
 * Four distinct strings have one index each.
 */
export function shuffleOptions(q: QuizQuestion, random: () => number = Math.random): QuizQuestion {
  const options = [...q.options];
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  return { ...q, options, correct: options.indexOf(q.options[q.correct]) };
}

/**
 * The right answer's length over the longest wrong answer's, in characters.
 *
 * The other tell. The model copied the card's own answer as the right option —
 * two or three sentences — and wrote short wrong ones beside it, so on the ww1
 * deck the longest option was the answer in ten questions of ten, at 1.3 to 2.2
 * times the longest distractor. Asking for "similar length and detail" didn't
 * fix it: one run of the same deck on that prompt still had the answer longest
 * in ten of ten, at 1.49 to 1.96.
 *
 * What fixed it was the order of writing — the answer first as one short
 * phrase, a word count picked for all four options, then each wrong option
 * written to that count with real content rather than filler (rules 4 and 5 in
 * the route). Over the bio, ww1 and math test decks, before and after, with two
 * runs of the new prompt per deck:
 *
 *   answer the longest option    26 of 31 (84%)   →   10 of 60 (17%)
 *   mean of this ratio           1.30             →   0.93
 *   answer the shortest option    1 of 31 (3%)    →   17 of 60 (28%)
 *
 * Chance is 25% for either end, so picking the longest now does worse than a
 * guess and picking the shortest about as well as one. The ratio sits under 1
 * without a tell because it is one option against the longest of three.
 *
 * Measured, not enforced. A question over some ratio is still a right question,
 * and under the old prompt 7 of those 10 were at 1.5 or more: a cut there
 * would have thrown most of a quiz away, and on the new prompt nothing went
 * past 1.13. This is how the route watches that it stays that way on decks
 * nobody measured. Above 1 means the answer is the longest option.
 */
export function answerLengthRatio(q: QuizQuestion): number {
  const wrong = q.options.filter((_, i) => i !== q.correct).map((o) => o.length);
  return q.options[q.correct].length / Math.max(1, ...wrong);
}
