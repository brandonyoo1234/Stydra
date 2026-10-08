/**
 * The hint on /solve, as the one block of text its paragraph draws.
 *
 * The hint used to be cleaned a line at a time, each line on its own. A line
 * that knows nothing about the lines around it cannot tell that it is inside a
 * code fence or that it is a row of a table, so a hint such as
 *
 *     Try:
 *     | x | y |
 *     |---|---|
 *     | 1 | 2 |
 *     ```python
 *     for i in r:
 *         print(i)
 *     ```
 *
 * came out with three lines of pipes and dashes, and with `print(i)` flush
 * against the margin: Python without its indentation is a different program.
 *
 * `replyLines` in lib/reply-lines.ts already reads both, for the full solution
 * on the same page. This asks it, and writes its answer back down as text
 * instead of elements, because the hint stays one paragraph: the box around it
 * and the cut-off notice under it are built for one.
 *
 * What each kind becomes:
 *   - code: its lines exactly as written. The paragraph is drawn with
 *     `whitespace-pre-wrap`, which is what keeps the indent on screen.
 *   - a table row: its cells already joined by a middle dot. The separator
 *     line is not in the list at all.
 *   - a bullet: the same dot the solution draws in front of one.
 *   - a gap (a rule, a fence, an empty line): one empty line, never two in a
 *     row and none at either end.
 *   - anything else: its text.
 *
 * Every line that is not code is trimmed and has its runs of spaces and tabs
 * folded to one. `whitespace-pre-line` used to do that on screen for every
 * line; `whitespace-pre-wrap` does it for none, so a sentence the model began
 * with two spaces would otherwise be drawn indented like code.
 */

import { replyLines } from "./reply-lines";

/** A sentence as `whitespace-pre-line` drew it: no indent, single spaces. */
function folded(text: string): string {
  return text.replace(/[ \t]+/g, " ").trim();
}

export function solveHintText(hint: string): string {
  const out: string[] = [];
  for (const line of replyLines(hint)) {
    if (line.kind === "code") {
      out.push(line.text);
      continue;
    }
    const text = line.kind === "space" ? "" : folded(line.kind === "bullet" ? `• ${line.text}` : line.text);
    // A gap is drawn once, and only between two things.
    if (text === "" && (out.length === 0 || out[out.length - 1] === "")) continue;
    out.push(text);
  }
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out.join("\n");
}
