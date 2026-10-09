/**
 * A code block in a quiz explanation or a grade is still a program.
 *
 * `plainProse` (lib/model-json.ts) cleans every quiz explanation and every
 * grade. It read a reply one line at a time and knew nothing of fences, so a
 * fenced block came out as
 *
 *   python
 *   def f(x):
 *   # roots
 *   return x**2 - 5*x + 6
 *
 * with the language word as a line of its own and every indent gone, which in
 * Python is a different program, or none. w46 taught /solve, the tutor and
 * the deep dive to read fences (`fenceParts`, lib/markdown-inline.ts); this
 * is the same reading for the two screens that draw cleaned text.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { plainProse } from "../lib/model-json";

const FENCE = "```";

test("a fenced block keeps its indentation and loses only its fences", () => {
  const said = [
    "Use the **roots**:",
    `${FENCE}python`,
    "def f(x):",
    "    # roots",
    "    return x**2 - 5*x + 6",
    FENCE,
    "The **roots** are 2 and 3 — both real.",
  ].join("\n");
  const shown = plainProse(said);
  assert.equal(
    shown,
    ["Use the roots:", "def f(x):", "    # roots", "    return x**2 - 5*x + 6", "The roots are 2 and 3, both real."].join("\n"),
  );
  assert.ok(!shown.split("\n").some((line) => line.trim() === "python"));
});

test("nothing between two fences is read as markdown or as prose", () => {
  const code = [
    "# not a heading",
    "## nor this",
    "- 1",
    "* args",
    "def g(**kwargs):",
    "\tx = a — b  # an em dash in a comment — twice",
    "    s = `tick`  and   two  spaces",
    "    self.__init__()",
    "    **bold** stays",
  ];
  for (const open of [FENCE, `${FENCE}js`, "~~~", "~~~ruby", "````"]) {
    const close = open.startsWith("~") ? "~~~" : open.startsWith("````") ? "````" : FENCE;
    assert.equal(plainProse(["Read this.", open, ...code, close, "Done."].join("\n")), ["Read this.", ...code, "Done."].join("\n"));
  }
});

test("a reply that opens on a block keeps the first line's indent", () => {
  assert.equal(plainProse(`${FENCE}python\n    x = 1\n    y = 2\n${FENCE}`), "    x = 1\n    y = 2");
  assert.equal(plainProse(`\n\n${FENCE}python\n    x = 1\n${FENCE}\n\n`), "    x = 1");
  // Trailing spaces on a line of code say nothing and go.
  assert.equal(plainProse(`It is:\n${FENCE}c\n  int x;   \n   \n  x = 1;\n${FENCE}`), "It is:\n  int x;\n\n  x = 1;");
});

test("a block that is never closed swallows nothing: what follows is cleaned as before", () => {
  // The reply was cut, or the model never closed it. The fence line goes and
  // every line after it is read as it was before fences were: as prose.
  assert.equal(
    plainProse(`Before.\n${FENCE}python\nx = 1\n**Then** the rest — as before.\n## And a heading`),
    "Before.\nx = 1\nThen the rest, as before.\nAnd a heading",
  );
  assert.equal(plainProse(`Before.\n${FENCE}python\n    x = 1`), "Before.\nx = 1");
  // A closed block before it is still a block.
  assert.equal(
    plainProse(`${FENCE}py\n  a = 1\n${FENCE}\nThen:\n${FENCE}py\n  b = **2**`),
    "  a = 1\nThen:\nb = 2",
  );
});

test("a fence that wraps prose is taken off and the prose is cleaned", () => {
  assert.equal(plainProse(`${FENCE}markdown\n**Bold** point — made.\n${FENCE}`), "Bold point, made.");
  assert.equal(plainProse(`${FENCE}\nIt is **only** this.\n${FENCE}`), "It is only this.");
  assert.equal(plainProse(`${FENCE}text\n## Why\n- First\n- Second\n${FENCE}\nAfter.`), "Why\nFirst\nSecond\nAfter.");
});

test("prose with no fence, or with backticks that are not one, is cleaned exactly as before", () => {
  for (const [said, shown] of [
    ["## Why\nIt is *only* the `matrix`.", "Why\nIt is only the matrix."],
    ["Type ``` to open a block — then code.", "Type to open a block, then code."],
    ["Close — but no.\n\n\n\nTwo.", "Close, but no.\n\nTwo."],
    ["  Indented prose is not code.  ", "Indented prose is not code."],
    ["One ```python inline\nand **two**", "One python inline\nand two"],
  ] as const) {
    assert.equal(plainProse(said), shown);
  }
});
