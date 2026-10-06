/**
 * The habits every prompt that writes to a student rules out, in one copy.
 *
 * lib/explain-prompt.ts found them the slow way. Asked for a "warm, specific
 * tutor", the model wrote "Your cards show that… **consistent use**—just
 * like…": a citation for an opening, bold the screen draws as asterisks, and a
 * dash holding two sentences together. Naming the habits one by one is what
 * stopped it, because "be natural" is an instruction a model agrees with and
 * then writes "Great question!" under.
 *
 * The quiz explanation was the only prompt that had the list. The tutor was
 * still told to be "warm" and "encouraging" and to "praise", the photo solver
 * to be "thorough" with nothing said about headings, and the deep dive to be a
 * "brilliant teacher" who opens on a "hook". Those are the three longest
 * things this app's model writes for a student, and they read like the reply
 * the quiz no longer gives.
 *
 * So the sentences live here and each prompt takes the ones that fit it. They
 * are constants rather than one block because the prompts do not all want the
 * same thing: a worked solution is a numbered list and the quiz explanation
 * may not be one; the tutor has to end on a question and the explanation may
 * not. What they share word for word is below, and tests/voice-rules.test.ts
 * holds each route to it by reading the prompt that actually goes out.
 *
 * None of these sentences contains the mark it bans. A prompt written with
 * dashes teaches dashes.
 */

/** What the reply is made of. The opening half of the one line `plainTextRule` builds. */
export const PLAIN_TEXT = "Plain text only. No markdown, no asterisks or bold, no headings";

/** The closing half of that line: the dash a model joins two sentences with. */
export const NO_DASHES = "no dashes used as punctuation. Use a comma or a full stop instead.";

/**
 * The plain-text line, with whatever else this prompt rules out in between.
 *
 * `plainTextRule(", no lists")` is the quiz explanation's line, byte for byte
 * as it was tuned. A prompt that wants numbered steps says something narrower
 * there, or nothing.
 */
export function plainTextRule(alsoBanned = ""): string {
  return `${PLAIN_TEXT}${alsoBanned}, and ${NO_DASHES}`;
}

/** The first words of a reply. "I" is on the list because "I can see that…" is the same warm-up. */
export const NO_OPENERS =
  'Never open with "Your cards show", "According to", "Great question", "Good try", "Actually" or "I".';

/** The last words of one. Each prompt finishes the sentence with what else may not come last. */
export const NO_CLOSING_ENCOURAGEMENT = "No closing encouragement";

/** The register: how a friend who knows the subject says it, not how a textbook does. */
export const EVERYDAY_WORDS = 'Everyday words, said to "you". Short sentences. No textbook phrasing.';

/**
 * How to write a formula.
 *
 * Every screen that shows this model's prose prints it as text: the photo
 * solver a line at a time through `stripEmphasis` (app/solve/page.tsx), the
 * tutor the same way, with no math renderer anywhere in the app. So LaTeX
 * reaches the student as the code that would have drawn it: `\frac{1}{2}`
 * where they needed ½. Unicode is the notation that survives being printed as
 * it arrives.
 *
 * One sentence wherever it is used, so a hint, the working it leads to and the
 * tutor's answer about either are all written in the same notation.
 */
export const MATH_FORMAT =
  "Write math in plain Unicode, never LaTeX: x², √2, ½, ≤, π, and fractions as a/b. Your reply is shown as plain text, so LaTeX would reach the student as raw code.";
