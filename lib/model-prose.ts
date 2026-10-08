import { fenceParts, isRuleLine, lineAsProse } from "./markdown-inline";
import { rowText, tableLines } from "./table-row";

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
 * A table is read with its neighbours first (`tableLines` in
 * lib/table-row.ts): the line of dashes under the header is dropped and a row
 * is its cells joined by a middle dot, so `| D > 0 | two |` reads
 * `D > 0 · two`. A line of bars with no line of dashes beside it is not a
 * table and keeps its bars.
 *
 * The `- ` or `* ` a list item opens with comes off, because the lines are
 * already drawn one under the other, but only in a field that holds a list:
 * two or more lines that open with a marker. One line is never a list, and a
 * card whose whole answer is `- 285.8 kJ/mol` or `- sin x` is a quantity with
 * a sign. Shown without its hyphen it is a different fact.
 *
 * This is for the read-only draw. An edit box keeps the raw value: what the
 * student saves is what was stored, markers and all.
 */

/** A line's opening marker and the space after it, up to the first character of the item. */
const MARKER = /^\s*([-*])\s+(?=\S)/;
const OPENS_WITH_NUMBER = /^\.?\d/;
const TWO_LETTERS = /\p{L}{2}/u;

/**
 * How many characters of a line are its list marker: 0 when it has none.
 * Not `-5` or `*x*`, which have no space, and not a rule (`* * *`), which is
 * dropped whole further on. A hyphen in front of a number is a bullet only
 * when words follow the number before any equals sign (`- 2 ATP per
 * glucose`): `- 5` and `- 3x = 7` in a line of working are a minus.
 *
 * Each step reads the line once from where it stands, so a line of any
 * length costs its length: the single pattern this replaced looked ahead
 * over the whole line again for every space it gave back.
 */
function bulletLength(line: string): number {
  const marker = MARKER.exec(line);
  if (!marker || isRuleLine(line)) return 0;
  if (marker[1] === "*") return marker[0].length;
  const item = line.slice(marker[0].length);
  if (!OPENS_WITH_NUMBER.test(item)) return marker[0].length;
  const equals = item.indexOf("=");
  return TWO_LETTERS.test(equals < 0 ? item : item.slice(0, equals)) ? marker[0].length : 0;
}

/** A field holds a list when at least this many of its lines open with a marker. */
const LIST_FROM = 2;

/** The lines `tableLines` may read as rows: every one that is not code or a fence. */
function tableCandidates(lines: string[]): (string | null)[] {
  if (!lines.some((line) => /`{3}|~{3}/.test(line))) return lines;
  const parts = fenceParts(lines);
  return lines.map((line, i) => (parts[i] === "prose" ? line : null));
}

export function proseLinesOf(text: unknown): string[] {
  if (typeof text !== "string") {
    return typeof text === "number" ? [String(text)] : [];
  }
  const sent = text.split("\n");
  const table = text.includes("|") ? tableLines(tableCandidates(sent)) : null;
  const bullets = sent.map((line, i) => (table?.[i] ? 0 : bulletLength(line)));
  const isList = bullets.filter((length) => length > 0).length >= LIST_FROM;
  const lines: string[] = [];
  sent.forEach((line, i) => {
    const at = table?.[i] ?? null;
    if (at?.kind === "separator") return;
    const drawn = at ? rowText(at.cells, lineAsProse) : lineAsProse(isList ? line.slice(bullets[i]) : line).trim();
    if (drawn !== "") lines.push(drawn);
  });
  if (lines.length > 0) return lines;
  const raw = text.trim();
  return raw ? [raw] : [];
}
