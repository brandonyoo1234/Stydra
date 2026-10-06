/**
 * A markdown table, read a row at a time and never drawn as a grid.
 *
 * A student who asks the tutor or /solve to compare two things ("the
 * difference between mitosis and meiosis") is answered with a table often
 * enough, whatever the prompt says about plain lines:
 *
 *     | Root | Value | Check |
 *     |------|:-----:|------:|
 *     | x1   |   2   |     0 |
 *
 * Both screens and the deep dive draw a reply by hand, a line at a time (see
 * lib/markdown-inline.ts for why there is no markdown parser in the bundle),
 * and none of them knew this shape, so the student read every pipe and a line
 * of dashes and colons. This file reads the shape. The screens then print each
 * row as one ordinary line, cells joined by a middle dot, and drop the
 * separator: no grid, so nothing new to overflow a 320 px screen.
 *
 * The reading is strict, because a pipe is also mathematics. `|x| is the
 * absolute value`, `|x| + |y|`, `P(A|B) = 0.5`, `a | b` and `x || y` are
 * sentences, and a reader that took them for rows would take their bars away.
 * A line is a row when one of two things holds:
 *
 *   - It is written the way a table row is: a pipe at each end, a space
 *     inside each of them, and two cells or more. `|x| + |y|` has its bars
 *     against its letters and is left alone.
 *   - It sits against a separator line: the line directly above one whose
 *     cells it matches in number (the header), or a line holding a pipe in
 *     the unbroken run below one (the body). `Root | Value` over `---|---` is
 *     a table whoever left the outer pipes off.
 *
 * Nothing in this file is spelled in a language, and every function is one
 * pass over its input.
 */

/** What joins the cells of a row on the screen: a middle dot with a space each side. */
export const CELL_JOIN = " · ";

/** One cell of a separator line: dashes, with an optional colon at either end. */
const RULE_CELL = /^:?-+:?$/;

/**
 * The `> ` of a quoted table, in front of a pipe, a colon or a dash.
 * `withoutQuoteMark` in lib/markdown-inline.ts takes a quote mark off a line
 * that starts the way a sentence does and leaves the one in front of a pipe,
 * so a table a model set apart as a note kept its `>` and was never a row.
 * Only what `cellsOf` returns loses the mark: a line that turns out not to be
 * a row is handed back to the caller's ladder with it on.
 */
const QUOTED_FRAME = /^(?:>[ \t]+)+(?=[|:-])/;

/**
 * The cells between a line's pipes, trimmed, or null when it holds no pipe.
 * One pipe at each end is the table's frame and makes no cell of its own. A
 * `\|` is a pipe the model meant the student to read: it does not split, and
 * it comes back as `|`.
 */
function cellsOf(line: string): string[] | null {
  if (!line.includes("|")) return null;
  let body = line.trim().replace(QUOTED_FRAME, "");
  if (body.startsWith("|")) body = body.slice(1);
  if (body.endsWith("|") && !body.endsWith("\\|")) body = body.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "\\" && body[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (ch === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += ch;
    }
  }
  cells.push(cell.trim());
  return cells;
}

/**
 * How many columns a separator line rules, or 0 when the line is not one.
 * `|---|:--:|--:|`, with or without the outer pipes. A pipe is required: a
 * line of only dashes is a rule, and `isRuleLine` in lib/markdown-inline.ts
 * still reads it. So is a pipe in front or a second column: `:-|` on a line of
 * its own is a face somebody typed, not the rule under a one-column table.
 */
function separatorColumns(line: string): number {
  const cells = cellsOf(line);
  if (!cells) return 0;
  for (const cell of cells) if (!RULE_CELL.test(cell)) return 0;
  return cells.length >= 2 || /^\s*(?:>[ \t]+)*\|/.test(line) ? cells.length : 0;
}

/** A row somebody could read: at least one cell says something. */
const saysSomething = (cells: string[]) => cells.some((c) => c !== "");

/**
 * One line, read on its own.
 *
 * @returns `null` for a line that is not a table row, `[]` for a separator
 *   line, and otherwise the row's cells, trimmed, an empty cell kept as `""`
 *   in its position.
 */
export function tableRow(line: string): string[] | null {
  if (separatorColumns(line) > 0) return [];
  const framed = line.trim().replace(QUOTED_FRAME, "");
  // The frame, and a space inside each end of it: `| a | b |`. A row of
  // nothing but pipes says nothing and is left as the line it was.
  if (!/^\|\s/.test(framed) || !/\s\|$/.test(framed) || framed.endsWith("\\|")) return null;
  const cells = cellsOf(framed);
  return cells && cells.length >= 2 && saysSomething(cells) ? cells : null;
}

/** A line of a reply once its place in a table is known. */
export type TableLine =
  /** Not part of a table: the caller reads it as it always did. */
  | null
  /** The line of dashes under a header. It is dropped. */
  | { kind: "separator" }
  /** `header` is the row directly above a separator. */
  | { kind: "row"; header: boolean; cells: string[] };

/**
 * Every line of a reply, read with its neighbours.
 *
 * @param lines the reply's lines with any quote mark already off. `null`
 *   stands for a line that can never be a row and that ends a table: a line
 *   inside a code fence, or the fence itself.
 */
export function tableLines(lines: readonly (string | null)[]): TableLine[] {
  const out: TableLine[] = lines.map((line) => {
    if (line === null) return null;
    const cells = tableRow(line);
    if (!cells) return null;
    return cells.length === 0 ? { kind: "separator" } : { kind: "row", header: false, cells };
  });

  for (let i = 0; i < lines.length; i++) {
    if (out[i]?.kind !== "separator") continue;
    const columns = separatorColumns(lines[i] as string);

    // The header: the one line above, when it has as many cells as the
    // separator has columns. A sentence with a pipe in it above a table that
    // has no header of its own stays a sentence.
    const above = i > 0 && out[i - 1]?.kind !== "separator" ? lines[i - 1] : null;
    if (above != null) {
      const cells = cellsOf(above);
      if (cells && cells.length === columns && saysSomething(cells)) out[i - 1] = { kind: "row", header: true, cells };
    }

    // The body: every line below that holds a pipe, until one does not.
    let j = i + 1;
    for (; j < lines.length; j++) {
      const below = lines[j];
      if (below == null) break;
      if (out[j]?.kind === "separator") continue;
      const cells = cellsOf(below);
      if (!cells) break;
      // A line of bare pipes inside a table is an empty row: nothing to draw.
      out[j] = saysSomething(cells) ? { kind: "row", header: false, cells } : { kind: "separator" };
    }
    i = j - 1;
  }
  return out;
}

/**
 * A row as the one line a screen prints: each cell through the caller's prose
 * cleaner, the empty ones skipped, the rest joined by a middle dot. An empty
 * cell is skipped rather than drawn as two dots with nothing between them.
 */
export function rowText(cells: readonly string[], clean: (cell: string) => string): string {
  return cells
    .map((cell) => clean(cell).trim())
    .filter((cell) => cell !== "")
    .join(CELL_JOIN);
}
