/**
 * What a multiple-choice question has to be before it reaches the quiz screen.
 *
 * The route already checked two things — four options, and `correct` between 0
 * and 3 — which is exactly the check that looks thorough and isn't: it counts
 * the options without ever asking what they are. Four objects is still four,
 * so `options: [{}, {}, {}, {}]` passed, and the first render of an answer
 * button threw. Mid-quiz, on a generation the student had already paid for.
 *
 * Same rule as lib/pack-shape.ts: salvage what can be salvaged, drop what
 * can't, never throw. A question is all-or-nothing, though — unlike a study
 * pack there's no partial version of it worth showing. Three options is a
 * broken question, and a question whose `correct` index points at an option
 * that got dropped would mark a right answer wrong.
 */
import { arrayItems, displayText, objectFields } from "@/lib/model-json";

export type QuizQuestion = {
  question: string;
  options: string[];
  correct: number;
};

const OPTION_COUNT = 4;

export function coerceQuizQuestion(value: unknown): QuizQuestion | null {
  const o = objectFields(value);
  if (!o) return null;

  const question = displayText(o.question);
  if (!question) return null;

  // Every option, not just the count. A dropped option would renumber the
  // rest and silently move which answer `correct` points at.
  const raw = arrayItems(o.options);
  if (raw.length !== OPTION_COUNT) return null;
  const options: string[] = [];
  for (const option of raw) {
    const text = displayText(option);
    if (!text) return null;
    options.push(text);
  }
  // Four buttons are only four answers when their visible text tells them
  // apart. With the same text at two indexes the student can press the one
  // that isn't `correct` and be marked wrong, and the review then prints that
  // identical sentence as both "Your answer" and "Correct" — and sends it as
  // both `chosenAnswer` and `correctAnswer` to the paid explanation, which is
  // asked why one answer is simultaneously the wrong one and the right one.
  //
  // Every pair, not just neighbouring ones: options A and C reading the same
  // is the same unscoreable question as A and B reading the same. Compare the
  // rendered text rather than `raw`, because what the student can tell apart
  // is what `displayText` put on the button — `1859` and `" 1859 "` are two
  // different JSON values and one visible answer. The model has not supplied
  // a question this screen can score, so drop the whole question.
  for (let i = 0; i < options.length; i++) {
    for (let j = i + 1; j < options.length; j++) {
      if (options[i] === options[j]) return null;
    }
  }

  // A model that writes the index as "2" has still told us which answer is
  // right; one that writes "the second one" has not.
  //
  // Read before it is converted, because `Number` says 0 to things that are not
  // an answer: `null`, `""`, `[]` and `false` all come out as zero, which is a
  // valid index, which marks option A correct on a question nobody said option
  // A was the answer to. The student picks the real answer, is told they were
  // wrong, and is then handed a paid AI explanation of why the wrong option is
  // right — which is worse than dropping the question, and the only thing a
  // question with no stated answer can be dropped in favour of.
  const stated = o.correct;
  const correct =
    typeof stated === "number" ? stated
    : typeof stated === "string" && stated.trim() !== "" ? Number(stated)
    : NaN;
  if (!Number.isInteger(correct) || correct < 0 || correct >= OPTION_COUNT) return null;

  return { question, options, correct };
}

export function coerceQuizQuestions(value: unknown): QuizQuestion[] {
  return arrayItems(value)
    .map(coerceQuizQuestion)
    .filter((q): q is QuizQuestion => q !== null);
}

/** A line as a student would read it: see `uniqueQuizQuestions`. */
function folded(text: string): string {
  return text.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * The same question asked twice is one question.
 *
 * "The same" is the same stem with the same right answer. The stem alone is
 * not enough: a quiz may ask "Which statement is correct?" ten times about ten
 * different things, and judged on the stem those ten were one question, one
 * was under the floor, and a whole quiz was answered "the AI came back empty".
 * The wrong options are left out of it, so a question asked again with other
 * distractors is still the repeat it is.
 *
 * Both are compared as a student would read them: surrounding space gone, runs
 * of space and line breaks as one space, capitals as small letters, and the
 * ways Unicode can spell one letter (a composed accent or a letter plus its
 * mark, a full-width form or the plain one) as one. The first is kept, with
 * its own options and answer; a second copy would be scored a second time for
 * knowing the same thing, and ten copies were a ten-question quiz.
 */
export function uniqueQuizQuestions(questions: QuizQuestion[]): QuizQuestion[] {
  const seen = new Set<string>();
  return questions.filter((q) => {
    // A line feed between the two: `folded` leaves none inside either half, so
    // no stem and answer can be cut differently into the same key.
    const key = `${folded(q.question)}\n${folded(q.options[q.correct] ?? "")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
