/**
 * Reading the labelled reply the photo solver asks a model for.
 *
 * `/api/solve` asks for exactly three lines:
 *
 *     SUBJECT: [subject name]
 *     PROBLEM: [one sentence describing what the problem is asking]
 *     HINT: [your hint - be encouraging and guide their thinking]
 *
 * and the screen used to read them back with `line.startsWith("HINT:")`, keeping
 * the matching line and nothing else. Two things go wrong with that, and both
 * of them land on the student rather than in a log.
 *
 * A hint that runs past one line loses everything after the first newline. The
 * prompt asks for one hint, not for one line, and "draw the free-body diagram
 * first — then ask which forces act along the incline" is a perfectly ordinary
 * two-line answer. The student reads half of it and cannot tell that there was
 * more, because the half they got is a complete sentence.
 *
 * And a model told to emit a literal label reaches for markdown often enough
 * that `**HINT:**` has to count as one. It didn't: no line started with `HINT:`,
 * so all three fields came back empty and the fallback printed the entire reply
 * as the hint — labels included, collapsed into one paragraph, reading
 * `SUBJECT: Calculus PROBLEM: Find the derivative HINT: Use the product rule.`
 *
 * So: labels are matched through their decoration, a label owns every line down
 * to the next one, and if the format didn't hold at all the student still never
 * reads the word SUBJECT.
 */

export type SolveHint = {
  /** The subject chip, or null when the model didn't name one. */
  subject: string | null;
  /** One sentence restating the problem, or null. */
  problem: string | null;
  /**
   * What to show the student. No label the parser *claimed* survives into it —
   * the give-up path strips those too, so the word SUBJECT never introduces the
   * text. Past the hint's first line it is whatever the model wrote, verbatim,
   * label-shaped lines included: those lines are the hint's own prose, and
   * `parseSolveHint` below says why they cannot be anything else.
   */
  hint: string;
};

/** The labels the prompt asks for. The pattern below is built from this list. */
const LABELS = ["SUBJECT", "PROBLEM", "HINT"] as const;
type Label = (typeof LABELS)[number];

/**
 * A label line, with the decoration a model puts around one.
 *
 * `**HINT:**`, `## HINT:`, `- HINT:`, `__HINT:__`, `hint:` and a plain `HINT:`
 * all count. The leading class allows markdown emphasis, headings, quotes and
 * list markers; the trailing one allows the closing pair of `**HINT:**`, which
 * falls *after* the colon.
 *
 * The colon is required, and that is the line between a label and a sentence:
 * a hint about grammar can say "the subject is the noun doing the verb", and
 * nothing here should touch it.
 *
 * Only the prefix is stripped. Asterisks inside the value are the student's —
 * `HINT: substitute u = 2*x` has to survive intact.
 */
const LABEL_LINE = new RegExp(`^[\\s>#\\-*_]*(${LABELS.join("|")})[\\s*_]*:[\\s*_]*`, "i");

/** The same prefix, removed wherever it appears, for the give-up path. */
function stripLabels(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(LABEL_LINE, ""))
    .join("\n")
    .trim();
}

/**
 * Split a model reply into the three fields the screen shows.
 *
 * Each label is recognised at most once, and the first one wins. `HINT` is also
 * terminal: the prompt asks for the three lines in one order and `HINT` is the
 * last of them, so every line below it is part of it even when that line looks
 * like one of our labels. Without that boundary, a reply that skipped a label
 * above the hint — the model writes `SUBJECT:` and `HINT:` and no `PROBLEM:`
 * often enough — would let a line of the hint's own prose fill the field that
 * was missed. `Problem: it asks for the rate, not the total.` then stops being
 * a tutor's aside and becomes the sentence printed beside the photograph as a
 * description of it, and the hint loses the line as well.
 *
 * The cost is a reply that emits the labels out of order: its late `SUBJECT:`
 * stays in the hint, decoration and all. That is the right way to be wrong.
 * A noisy hint is untidy; a chip and a sentence describing the photo with
 * words that were never about the photo are false.
 */
export function parseSolveHint(raw: unknown): SolveHint {
  const text = typeof raw === "string" ? raw : "";
  const sections = new Map<Label, string[]>();
  let current: Label | null = null;

  for (const line of text.split("\n")) {
    // HINT is the final structural field. Once it starts, label-shaped lines
    // are the hint's own prose — grammar examples are the ordinary case — and
    // cannot truthfully be promoted into metadata about the photographed
    // problem.
    if (current === "HINT") {
      sections.get("HINT")!.push(line);
      continue;
    }
    const match = LABEL_LINE.exec(line);
    const label = match ? (match[1].toUpperCase() as Label) : null;
    if (label && !sections.has(label)) {
      sections.set(label, [line.slice(match![0].length)]);
      current = label;
      continue;
    }
    // Anything before the first label is preamble the prompt didn't ask for and
    // the screen has nowhere to put; anything after one belongs to it.
    if (current) sections.get(current)!.push(line);
  }

  const value = (label: Label) => (sections.get(label) ?? []).join("\n").trim();
  const hint = value("HINT");
  if (hint) {
    return { subject: value("SUBJECT") || null, problem: value("PROBLEM") || null, hint };
  }

  // No hint under a label means the format didn't hold, so the whole reply
  // becomes the hint — a chip built from half a parse is worse than none. The
  // final fallback is the raw text, for a reply that is nothing but labels: it
  // reads oddly, and a blank screen after a spent solve reads worse.
  return { subject: null, problem: null, hint: stripLabels(text) || text.trim() };
}
