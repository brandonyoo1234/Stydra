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
 * So the position is decided here, in code, and the model is no longer asked
 * about it. Only the route calls this, and only on a quiz it has just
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
 * times the longest distractor. The prompt now asks for options of matching
 * length and detail, and this is how the route watches whether it gets them.
 * The first read says it doesn't yet: one run of the same deck on the new
 * prompt still had the answer longest in ten of ten, at 1.49 to 1.96. Position
 * is fixed by the shuffle above; length is still a tell, and this is where a
 * fix for it will show.
 *
 * Measured, not enforced. A question over some ratio is still a right question,
 * and under the old prompt 7 of those 10 were at 1.5 or more: a threshold
 * picked before the new prompt has been read at scale would throw most of a
 * quiz away. Above 1 means the answer is the longest option.
 */
export function answerLengthRatio(q: QuizQuestion): number {
  const wrong = q.options.filter((_, i) => i !== q.correct).map((o) => o.length);
  return q.options[q.correct].length / Math.max(1, ...wrong);
}
