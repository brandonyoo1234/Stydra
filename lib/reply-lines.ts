/**
 * A model's reply as the lines /solve and the tutor draw, with the shape of
 * each line decided once and in one place.
 *
 * Both screens draw a reply by hand, a line at a time (see
 * lib/markdown-inline.ts for why there is no markdown parser in the bundle).
 * Each had its own copy of the same ladder: is it a rule, a heading, a bullet,
 * a bold line. Two things were wrong with a ladder that looks at one line and
 * nothing else.
 *
 * It did not know about a code fence. A student who asks either screen about
 * a program gets working like
 *
 *     ```python
 *     def area(r):
 *         # the radius is squared
 *         return 3.14 * r ** 2
 *     ```
 *
 * and read a paragraph saying `python`, then the comment drawn as a coloured
 * heading in the middle of the function, with its indentation gone. A line
 * between two fences is code. It is drawn as written and it is never asked
 * whether it is a heading, a bullet, a rule or bold.
 *
 * And it asked the shape before taking the quote mark off, so `> - item` was a
 * paragraph with a hyphen in it while `- item` was a bullet.
 *
 * Outside a fence the ladder is the one both screens had, in the order they
 * had it, so a reply with no fence and no quote in it is drawn as before.
 * Every `text` here has been through `proseLine` except a code block's.
 *
 * A third thing needs the lines around a line: a table. Its rows were four
 * paragraphs of pipes with a line of dashes and colons second. Which lines are
 * rows is read by lib/table-row.ts, strictly, so `|x| is the absolute value`
 * stays the sentence it is. A row is one text line, its cells joined by a
 * middle dot; the header row is drawn like a line the model wrote as bold; the
 * separator is dropped without a gap, so the header sits on its rows.
 *
 * And a fourth: a hyphen. A line that opens `- ` was a bullet whatever came
 * next, and the marker was taken off, so the last line of "The answer is:"
 * and "- 5" was drawn as a bullet reading 5, and `- 3x = 7` in a column of
 * working lost its sign. lib/list-marker.ts holds the rule a pack's stored
 * fields already used: a hyphen is a marker only where the reply holds a
 * list, two lines or more that open with one, and never in front of a bare
 * number or a line of working. Otherwise the line is text, hyphen and all.
 * `* ` is a bullet on any line, as it was: a star and a space is not a sign.
 *
 * And a fifth, read off the whole reply before any line: the sentence it
 * opens on and the one it signs off with, when they are "Great question!" and
 * "I hope this helps!" (lib/prose-chatter.ts, which says what a reply drawn
 * while it streams sees: the opener once, alone, and never again once the
 * answer has begun). Every line's dashes are read by `proseLine`; a code
 * block's are not, because it never goes through it.
 */

import { bulletLength, holdsAList } from "./list-marker";
import { fenceParts, headingOf, isRuleLine, proseLine, withoutQuoteMark } from "./markdown-inline";
import { withoutChatter } from "./prose-chatter";
import { rowText, tableLines } from "./table-row";

export type ReplyLine =
  /** A rule, a fence, a lone quote mark, an empty line: a small gap. */
  | { kind: "space" }
  /** The lines one fenced block held, as written, joined by their newlines. */
  | { kind: "code"; text: string }
  | { kind: "heading"; level: number; text: string }
  /** `1. step`, with its numeral: the numbering is the model's. */
  | { kind: "numbered"; text: string }
  /** `* item`, or `- item` in a reply that holds a list, without the marker. */
  | { kind: "bullet"; text: string }
  /** A line wrapped whole in `**`: a title the model wrote as bold. */
  | { kind: "strong"; text: string }
  | { kind: "text"; text: string };

export function replyLines(content: string): ReplyLine[] {
  const lines = withoutChatter(content).split("\n");
  const parts = fenceParts(lines);
  // The quote mark comes off before the shape is asked: a quoted bullet is a
  // bullet. `withoutQuoteMark` keeps the `>` of an inequality.
  const unquoted = lines.map((sent, i) => (parts[i] === "prose" ? withoutQuoteMark(sent) : null));
  const table = tableLines(unquoted);
  // Counted once, over the lines that could be an item: not code, not a row of
  // a table, not a rule. A hyphen is a bullet only in a reply that holds a list.
  const markers = unquoted.map((line, i) => (line === null || table[i] ? 0 : bulletLength(line)));
  const isList = holdsAList(markers);
  const out: ReplyLine[] = [];
  let code: string[] | null = null;

  const closeCode = () => {
    // An empty block draws nothing: its two fences are already two gaps.
    if (code && code.some((l) => l.trim() !== "")) out.push({ kind: "code", text: code.join("\n") });
    code = null;
  };

  lines.forEach((sent, i) => {
    if (parts[i] === "code") {
      // `\r` off the end of a line that came with one; nothing else is touched.
      (code ??= []).push(sent.replace(/\r$/, ""));
      return;
    }
    closeCode();
    if (parts[i] === "fence") {
      out.push({ kind: "space" });
      return;
    }
    const line = unquoted[i] ?? "";
    // Asked before anything else: a cell may open with a numeral or a hyphen.
    const row = table[i];
    if (row?.kind === "separator") return;
    if (row) {
      const text = rowText(row.cells, proseLine);
      if (text) out.push({ kind: row.header ? "strong" : "text", text });
      return;
    }
    // Asked first: `* * *` opens like a bullet.
    if (isRuleLine(line)) {
      out.push({ kind: "space" });
      return;
    }
    const heading = headingOf(line);
    if (heading) {
      out.push({ kind: "heading", level: heading.level, text: proseLine(heading.text) });
      return;
    }
    if (/^\d+\./.test(line)) {
      out.push({ kind: "numbered", text: proseLine(line) });
      return;
    }
    if (line.startsWith("* ") || (isList && markers[i] > 0)) {
      out.push({ kind: "bullet", text: proseLine(line.startsWith("* ") ? line.slice(2) : line.slice(markers[i])) });
      return;
    }
    const text = proseLine(line);
    // What the line says, before the rest of its shape is asked: a line that
    // was only a quote mark or only backticks says nothing once it is read.
    if (text.trim() === "") {
      out.push({ kind: "space" });
      return;
    }
    // The whole line cleaned, never the group between the outer markers: that
    // match is greedy, and `**Recall** the **rule**` would come back as
    // `Recall** the **rule`.
    out.push({ kind: /^\*\*(.*)\*\*$/.test(line) ? "strong" : "text", text });
  });
  closeCode();
  return out;
}
