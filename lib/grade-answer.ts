/**
 * What a grade is, and what "nobody graded it" is.
 *
 * The recall screen types an answer from memory and sends it to /api/grade,
 * which asks the model for one of three words. The word is not a label: the
 * screen counts it into the session tally and hands it to `onRate`, which writes
 * the card's spaced-repetition interval. A verdict is spent the moment it
 * exists, and what it buys outlives the session.
 *
 * Which is why the fourth answer has to be a real one. Every way of not getting
 * a grade — the API 500s, the request times out, the model writes prose, the
 * model writes a fourth word — used to arrive at the screen as `"partial"`,
 * because that was the safe-looking default. It is not a default; it is a claim
 * about a student's recall, made by nobody, and the screen believed it: amber
 * "Almost there ≈", one more in the partial column, and the card rescheduled as
 * `medium`. A student who remembered the card perfectly, on a flaky connection,
 * was told they were almost right and made to prove it later.
 *
 * So `null` here, and the screen asks the student instead — which is what its
 * own "compare with the model answer below" was already asking them to do.
 */

import { displayText, hitCeiling, objectFields, parseModelJson, plainProse, proseText } from "./model-json";

/**
 * The whole vocabulary of a grade, in the order the recall summary counts them.
 *
 * One home, because three places need the values and not just the type: the
 * route checking what came back, the screen checking the same, and the screen
 * offering the student the same three when nothing graded their answer.
 */
export const VERDICTS = ["correct", "partial", "incorrect"] as const;

export type Verdict = (typeof VERDICTS)[number];

/** `null` is not a fourth verdict. It is the absence of one. */
export type Grade = { verdict: Verdict; feedback: string } | null;

/** Reads the Messages response /api/grade got back, or `null` if it holds no grade. */
export function readGrade(data: unknown): Grade {
  // Every text block, not `content[0]` — see `proseText`.
  const text = proseText(data);
  if (!text) return null;

  const clean = text.replace(/```json|```/g, "").trim();
  // The model is told to answer in JSON and sometimes says a sentence first, so
  // the object is cut out by its braces. `end > start` because a last brace
  // before the first one bounds nothing: `slice` hands back an empty string or a
  // backwards fragment, and the only reason that has never mattered is that the
  // parse throws on it. Say what is meant rather than lean on that.
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  let parsed: Record<string, unknown> | null = null;
  try {
    // `parseModelJson`: feedback written in Chinese quotes a term with a bare
    // `"`, and a strict parse would turn a real grade into nobody's.
    parsed = objectFields(
      parseModelJson(start !== -1 && end > start ? clean.slice(start, end + 1) : clean, {
        cutOff: hitCeiling(data),
      }),
    );
  } catch {
    return null;
  }

  const verdict = VERDICTS.find((v) => v === parsed?.verdict);
  if (!verdict) return null;
  // Feedback goes straight onto the recall screen. `?? ""` let anything
  // non-null through, including an object, which React refuses to render.
  // And `plainProse` because the screen draws it as text: the model bolds the
  // term the student missed, and "You left out **oxidative phosphorylation**"
  // reached the recall screen with its asterisks on.
  return { verdict, feedback: plainProse(displayText(parsed?.feedback) ?? "") };
}
