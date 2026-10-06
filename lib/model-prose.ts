import { lineAsProse } from "./markdown-inline";

/**
 * A stored field of a pack (a summary step, a concept, a card face) as the
 * lines a student should read.
 *
 * The model is asked for JSON, and inside a JSON string it still writes the
 * way it writes prose: `### The quadratic formula` as a step's heading,
 * `**Complete the square**` in its content, three `- ` lines for three cases.
 * A `<p>` drew every one of those characters and folded the three lines into
 * one run-on sentence, on the first screen a new pack's owner reads.
 *
 * Each line goes through `lineAsProse` from lib/markdown-inline.ts, the same
 * call /solve's hint makes, so whatever that file learns to read this field
 * reads too. A line with nothing left in it (a blank one, a `---`, a code
 * fence) is dropped: these are drawn as lines of one paragraph, and an empty
 * line there is a gap nobody wrote.
 *
 * Two things this never does. It never returns nothing for a field that had
 * words in it: a card whose whole answer is `---` or a fence keeps that
 * answer as typed, because a blank card face is worse than a literal one. And
 * it never throws on a field that is not text: a pack row is JSON out of a
 * database, and a missing `content` used to draw as an empty paragraph, not
 * take the page down.
 *
 * This is for the read-only draw. An edit box keeps the raw value: what the
 * student saves is what was stored, markers and all.
 */
export function proseLinesOf(text: unknown): string[] {
  if (typeof text !== "string") {
    return typeof text === "number" ? [String(text)] : [];
  }
  const lines = text
    .split("\n")
    .map((line) => lineAsProse(line).trim())
    .filter((line) => line !== "");
  if (lines.length > 0) return lines;
  const raw = text.trim();
  return raw ? [raw] : [];
}
