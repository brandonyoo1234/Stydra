/**
 * `| Root | Value | Check |`, then `|------|:-----:|------:|`, pipes and all.
 *
 * A student who asks the tutor or /solve to compare two things is answered
 * with a markdown table often enough. Neither screen nor the deep dive knew
 * the shape, so every row arrived as a paragraph of pipes and the second line
 * was dashes and colons.
 *
 * THE RULE:
 *
 *   A table row is one ordinary line, its cells joined by a middle dot. The
 *   separator line is not drawn. A line that is not a row is byte for byte
 *   what it was, and a pipe that is mathematics is never taken for a frame.
 *
 * The second half is the one that can hurt somebody: `|x|` is an absolute
 * value and `P(A|B)` a conditional probability, so the counter-cases below
 * are compared against the same sentence with its pipes swapped for a letter,
 * which is what the screens drew before this file existed.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { CELL_JOIN, rowText, tableLines, tableRow } from "../lib/table-row";
import { replyLines } from "../lib/reply-lines";
import { articleBlocks, articleOpening } from "../lib/article-blocks";

const DOT = " · ";
const X1 = "x₁";
const X2 = "x₂";
const TABLE = ["| Root | Value | Check |", "|------|:-----:|------:|", `| ${X1} | 2 | 0 |`, `| ${X2} | 3 | 0 |`];
const ROWS = [`Root${DOT}Value${DOT}Check`, `${X1}${DOT}2${DOT}0`, `${X2}${DOT}3${DOT}0`];

/** Sentences with a pipe in them. None is a row, alone or stacked. */
const PROSE = [
  "|x| is the absolute value",
  "|x| + |y| >= |x + y|",
  "|x|",
  "a | b",
  "P(A|B) = 0.5",
  "x || y",
  "if (a || b) return;",
  "|",
  "||",
  "| a |",
  "| a | b",
  "a | b |",
  "|a|b|",
  ":-|",
  "---",
  "- - -",
  "| unfinished row | still stre",
];

/**
 * Mathematics written with room around its bars. Each has the whole shape of
 * a table row (a pipe at each end, a space inside each, two cells or more),
 * so only the missing separator says it is not one.
 */
const SPACED_BARS = ["| a + b | \u2264 | a | + | b |", "| x - 3 | = | 3 - x |", "| 2x | = | 6 |", "> | x | = | -x |"];

test("the cell joiner is a middle dot with a space each side", () => {
  assert.equal(CELL_JOIN, DOT);
});

test("tableRow: a framed row is its trimmed cells", () => {
  assert.deepEqual(tableRow("| Root | Value | Check |"), ["Root", "Value", "Check"]);
  assert.deepEqual(tableRow(`  | ${X1} | 2 | 0 |  `), [X1, "2", "0"]);
  assert.deepEqual(tableRow("|\tA\t|\tB\t|"), ["A", "B"]);
});

test("tableRow: an empty cell keeps its position", () => {
  assert.deepEqual(tableRow("| a |  | c |"), ["a", "", "c"]);
  assert.deepEqual(tableRow("|  | b |"), ["", "b"]);
});

test("tableRow: an escaped pipe is a pipe the student reads, not a frame", () => {
  assert.deepEqual(tableRow("| P(A\\|B) | 0.5 |"), ["P(A|B)", "0.5"]);
  assert.equal(tableRow("| a | b \\|"), null);
});

test("tableRow: a separator line is an empty list, with or without the outer pipes", () => {
  for (const line of ["|------|:-----:|------:|", "|---|---|", "| --- | :-: |", "---|---", ":--|--:", "|---|", "  |-|-|  ", "--- | --- |"]) {
    assert.deepEqual(tableRow(line), [], line);
  }
});

test("tableRow: a sentence with a pipe in it is not a row", () => {
  for (const line of PROSE) assert.equal(tableRow(line), null, line);
  for (const line of ["", "   ", "plain words", "- item", "1. step", "# Title", "| --- x | b"]) assert.equal(tableRow(line), null, line);
});

test("tableLines: a header is the line above a separator, the body every piped line below", () => {
  assert.deepEqual(tableLines(["intro", ...TABLE, "outro"]), [
    null,
    { kind: "row", header: true, cells: ["Root", "Value", "Check"] },
    { kind: "separator" },
    { kind: "row", header: false, cells: [X1, "2", "0"] },
    { kind: "row", header: false, cells: [X2, "3", "0"] },
    null,
  ]);
});

test("tableLines: a table written without its outer pipes is still a table", () => {
  assert.deepEqual(tableLines(["Root | Value", "---|---", "a | 2", "|b|3|", "after"]), [
    { kind: "row", header: true, cells: ["Root", "Value"] },
    { kind: "separator" },
    { kind: "row", header: false, cells: ["a", "2"] },
    { kind: "row", header: false, cells: ["b", "3"] },
    null,
  ]);
});

test("tableLines: one column under a ruled header is a table", () => {
  assert.deepEqual(tableLines(["| Phase |", "|---|", "| Prophase |", "| Metaphase |"]), [
    { kind: "row", header: true, cells: ["Phase"] },
    { kind: "separator" },
    { kind: "row", header: false, cells: ["Prophase"] },
    { kind: "row", header: false, cells: ["Metaphase"] },
  ]);
});

test("tableLines: a sentence above a headerless table stays a sentence", () => {
  // Three cells against two columns: not this table's header.
  const read = tableLines(["so a | b | c holds", "|---|---|", "| 1 | 2 |"]);
  assert.equal(read[0], null);
  assert.deepEqual(read[1], { kind: "separator" });
  assert.deepEqual(read[2], { kind: "row", header: false, cells: ["1", "2"] });
});

test("tableLines: a null line (code, a fence) ends a table and is never a row", () => {
  const read = tableLines(["| a | b |", null, "|---|---|", null, "x | y"]);
  assert.deepEqual(read, [null, null, { kind: "separator" }, null, null]);
});

test("tableLines: a line shaped like a row is a row only against a separator", () => {
  assert.deepEqual(tableLines(SPACED_BARS), SPACED_BARS.map(() => null));
  assert.deepEqual(tableLines(["| a | b |"]), [null]);
  assert.deepEqual(tableLines(["| a | b |", "| 1 | 2 |", "| 3 | 4 |"]), [null, null, null]);
  // A blank line between them: the separator below is not this line's.
  assert.deepEqual(tableLines(["| x | = | 3 |", "", "| a | b |", "|---|---|"])[0], null);
});

test("tableLines: the sentence straight under a table is not its last row", () => {
  const read = tableLines(["| a | b |", "|---|---|", "| 1 | 2 |", "Note: |x| \u2265 0 always", "| 3 | 4 |"]);
  assert.deepEqual(read.slice(3), [null, null]);
  // A ragged row keeps its place when it is framed, as it would in a grid.
  assert.deepEqual(tableLines(["a | b", "---|---", "| 1 | 2 | 3 |"])[2], { kind: "row", header: false, cells: ["1", "2", "3"] });
});

test("tableLines: a blank line ends the body", () => {
  const read = tableLines(["| a | b |", "|---|---|", "| 1 | 2 |", "", "a | b"]);
  assert.equal(read[3], null);
  assert.equal(read[4], null);
});

test("tableLines: sentences with pipes, stacked with no table near them, are all left alone", () => {
  assert.deepEqual(tableLines(PROSE), PROSE.map(() => null));
});

test("rowText: empty cells are skipped, each cell goes through the cleaner", () => {
  assert.equal(rowText(["a", "", "c"], (c) => c), `a${DOT}c`);
  assert.equal(rowText(["a", "b"], (c) => c.toUpperCase()), `A${DOT}B`);
  assert.equal(rowText(["", ""], (c) => c), "");
});

test("replyLines: the canned table is a bold header and two text lines, no pipe and no dashes", () => {
  const out = replyLines(["The roots:", "", ...TABLE, "", "Done."].join("\n"));
  assert.deepEqual(out, [
    { kind: "text", text: "The roots:" },
    { kind: "space" },
    { kind: "strong", text: ROWS[0] },
    { kind: "text", text: ROWS[1] },
    { kind: "text", text: ROWS[2] },
    { kind: "space" },
    { kind: "text", text: "Done." },
  ]);
});

test("replyLines: a quoted table, CRLF line ends and emphasis inside a cell", () => {
  const out = replyLines(["> | **Root** | `Value` |", "> |---|---|", "> | 1. first | - 2 |"].join("\r\n"));
  assert.deepEqual(out, [
    { kind: "strong", text: `Root${DOT}Value` },
    { kind: "text", text: `1. first${DOT}- 2` },
  ]);
});

test("replyLines: a row whose first cell opens with a numeral or a hyphen is a row, not a step or a bullet", () => {
  const out = replyLines(["Step | What", "---|---", "1. | factor", "- | none"].join("\n"));
  assert.deepEqual(out.map((l) => l.kind), ["strong", "text", "text"]);
  assert.equal(out[1].kind === "text" && out[1].text, `1.${DOT}factor`);
});

test("replyLines and articleBlocks: a table inside a code fence is code, untouched", () => {
  const fenced = ["Compare:", "```", ...TABLE, "```", "After."].join("\n");
  const code = replyLines(fenced).find((l) => l.kind === "code");
  assert.deepEqual(code, { kind: "code", text: TABLE.join("\n") });
  const block = articleBlocks(fenced).find((b) => b.kind === "paragraph" && b.code);
  assert.deepEqual(block, { kind: "paragraph", text: TABLE.join("\n"), code: true });
});

test("articleBlocks: the canned table is one paragraph of three lines, apart from the prose around it", () => {
  // No blank line on either side: the sentence above is not the first row.
  const out = articleBlocks(["The roots are below.", ...TABLE, "Both check out."].join("\n"));
  assert.deepEqual(out, [
    { kind: "paragraph", text: "The roots are below." },
    { kind: "paragraph", text: ROWS.join("\n") },
    { kind: "paragraph", text: "Both check out." },
  ]);
});

test("articleBlocks: a table between a heading and a list keeps all three", () => {
  const out = articleBlocks(["## Roots", ...TABLE, "- a note"].join("\n"));
  assert.deepEqual(out, [
    { kind: "heading", text: "Roots" },
    { kind: "paragraph", text: ROWS.join("\n") },
    { kind: "list", ordered: false, items: ["a note"] },
  ]);
});

test("articleOpening: a saved dive that opens with a table is listed by its header row, without pipes", () => {
  assert.equal(articleOpening(TABLE.join("\n")).split("\n")[0], ROWS[0]);
});

test("a sentence with a pipe in it is drawn exactly as the same sentence without one", () => {
  // The control: swap every pipe for a letter no ladder rung reads. Whatever
  // the screens do to that line, they must do to the piped one, and nothing more.
  const swap = (s: string) => s.replaceAll("Q", "|");
  for (const piped of PROSE) {
    if (/^[-\s]*$/.test(piped) || piped === ":-|") continue;
    const control = piped.replaceAll("|", "Q");
    const reply = replyLines(control).map((l) => ("text" in l ? { ...l, text: swap(l.text) } : l));
    assert.deepEqual(replyLines(piped), reply, piped);
    const blocks = articleBlocks(control).map((b) => (b.kind === "list" ? b : { ...b, text: swap(b.text) }));
    assert.deepEqual(articleBlocks(piped), blocks, piped);
  }
  // Spaced bars are drawn as main drew them: every bar where it was, no dot.
  for (const piped of SPACED_BARS) {
    // (The quoted one keeps its `>` too: lib/markdown-inline.ts leaves a quote mark in front of a pipe.)
    const kept = piped;
    assert.deepEqual(replyLines(piped), [{ kind: "text", text: kept }], piped);
    assert.deepEqual(articleBlocks(piped), [{ kind: "paragraph", text: kept }], piped);
    assert.deepEqual(replyLines(`So:\n${piped}\nwhich holds.`).map((l) => ("text" in l ? l.text : l.kind)), ["So:", kept, "which holds."]);
  }
  assert.deepEqual(articleBlocks(SPACED_BARS.slice(0, 3).join("\n")), [{ kind: "paragraph", text: SPACED_BARS.slice(0, 3).join("\n") }]);
  assert.deepEqual(replyLines("| a | b |\n|---|---|\n| 1 | 2 |\nNote: |x| \u2265 0 always").at(-1), { kind: "text", text: "Note: |x| \u2265 0 always" });
  // And stacked, where a careless reader would see a run of rows.
  const stacked = PROSE.filter((l) => !/^[-\s]*$/.test(l));
  assert.deepEqual(replyLines(stacked.join("\n")).map((l) => ("text" in l ? l.text : l.kind)), stacked);
  assert.deepEqual(articleBlocks(stacked.join("\n")), [{ kind: "paragraph", text: stacked.join("\n") }]);
});

test("a rule is still a rule: a line of only dashes never reaches the table reader", () => {
  assert.deepEqual(replyLines("above\n---\nbelow").map((l) => l.kind), ["text", "space", "text"]);
  assert.deepEqual(articleBlocks("above\n---\nbelow"), [
    { kind: "paragraph", text: "above" },
    { kind: "paragraph", text: "below" },
  ]);
});

test("a row of nothing but pipes says nothing and is not turned into dots", () => {
  assert.equal(tableRow("| | | |"), null);
  assert.deepEqual(replyLines("| a | b |\n|---|---|\n| | |\n| 1 | 2 |").map((l) => ("text" in l ? l.text : l.kind)), [`a${DOT}b`, `1${DOT}2`]);
});

test("linear time: a 50 kB line of pipes, and 50 kB of table, each well under 100 ms", () => {
  const pipes = "|".repeat(50_000);
  const spaced = "| ".repeat(25_000);
  const table = Array.from({ length: 2_500 }, (_, i) => (i === 1 ? "|---|---|" : `| row ${i} | value |`)).join("\n");
  for (const input of [pipes, spaced, `${spaced}\n|---|---|\n${spaced}`, table]) {
    for (const read of [tableRow, replyLines, articleBlocks]) {
      // Warm once, then take the best of five: a sibling's build can steal a slice.
      read(input);
      let best = Infinity;
      for (let n = 0; n < 5; n++) {
        const t0 = performance.now();
        read(input);
        best = Math.min(best, performance.now() - t0);
      }
      assert.ok(best < 100, `${read.name}: ${input.length} chars took ${best.toFixed(1)} ms`);
    }
  }
  assert.equal(replyLines(pipes)[0].kind, "text");
});
