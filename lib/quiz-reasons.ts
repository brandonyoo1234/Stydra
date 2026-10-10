/**
 * The reason a student was shown for each question they missed, kept for the
 * results.
 *
 * A wrong answer buys an explanation: a second, metered model call, drawn in a
 * panel under the question. The page held one string for it, the one on
 * screen, and Next emptied it. So the results list, the screen a student stops
 * on after every quiz, named the right answer for each miss and had lost every
 * reason, each one already paid for and read once.
 *
 * This is the list that keeps them: one slot per question, the model's own
 * text or null. Only a reply that explained something is ever put in a slot.
 * "Couldn't explain that one", a fair-use refusal and a timed-out request are
 * sentences about the request, true for a moment under the question, and wrong
 * on a results row a week later.
 *
 * No React and no storage here, so the rules are tested without a renderer
 * (tests/quiz-results-keep-the-reason.test.ts). lib/quiz-run-store.ts reads
 * and writes the list with the run it belongs to.
 */
export type QuizReasons = (string | null)[];

/** A quiz of `total` questions with nothing explained yet. */
export function noReasons(total: number): QuizReasons {
  return new Array<string | null>(Math.max(0, total)).fill(null);
}

/**
 * The list with `text` kept for question `index`, as a new array.
 *
 * `index` is the question the request was made about, which is not always the
 * one on screen when the reply lands. A slot that does not exist is a reply
 * for a quiz that has been replaced, and blank text is no reason: both leave
 * the list as it was.
 */
export function keepReason(reasons: QuizReasons, index: number, text: string): QuizReasons {
  if (!Number.isInteger(index) || index < 0 || index >= reasons.length) return reasons;
  if (!text.trim()) return reasons;
  const next = [...reasons];
  next[index] = text;
  return next;
}

/** The reason kept for question `index`, or null. */
export function reasonAt(reasons: QuizReasons | undefined, index: number): string | null {
  const reason = reasons?.[index];
  return typeof reason === "string" && reason.trim() ? reason : null;
}

/**
 * A stored list read back as one, or null when it is not this quiz's.
 *
 * All-or-nothing, for the reason the answers are: the slots are paired with
 * the questions by position, so a list of another length puts question four's
 * reason under question five. A list with nothing in it is no list.
 */
export function coerceReasons(value: unknown, total: number): QuizReasons | null {
  if (!Array.isArray(value) || value.length !== total) return null;
  const reasons: QuizReasons = [];
  for (const item of value) {
    if (item === null) reasons.push(null);
    else if (typeof item === "string") reasons.push(item.trim() ? item : null);
    else return null;
  }
  return reasons.some((reason) => reason !== null) ? reasons : null;
}
