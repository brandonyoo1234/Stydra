/**
 * One rule for what opens a list, asked by every cleaner.
 *
 * A hyphen and a space is a minus as often as it is a bullet. /solve and the
 * tutor took any line that began `- ` for a bullet and dropped the marker, so
 * the answer under "The answer is:" was drawn as a bullet reading 5 when the
 * model wrote `- 5`. The plain-text cleaner had a second rule and a pack's
 * stored fields a third, so the same two lines lost their hyphens on one
 * screen and kept them on another. And one `#` in front of a lower-case word
 * was a heading, so a card that asks for the `# of protons in carbon` read
 * "of protons in carbon".
 *
 * These run the real functions. The last tests pin that the rule lives in one
 * file and that a long line still costs its length.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { bulletLength, holdsAList, LIST_FROM } from "../lib/list-marker";
import { headingOf, lineAsProse } from "../lib/markdown-inline";
import { plainProse } from "../lib/model-json";
import { proseLinesOf } from "../lib/model-prose";
import { replyLines } from "../lib/reply-lines";
import { solveHintText } from "../lib/solve-hint-text";
import { withoutComments } from "./strip-comments";

const src = (file: string) => readFileSync(join(process.cwd(), file), "utf8");
const shape = (reply: string) => replyLines(reply).map((l) => ("text" in l ? `${l.kind}:${l.text}` : l.kind));

test("a negative answer on its own line is text with its minus, never a bullet", () => {
  assert.deepEqual(shape("The answer is:\n- 5"), ["text:The answer is:", "text:- 5"]);
  assert.deepEqual(shape("- 285.8 kJ/mol"), ["text:- 285.8 kJ/mol"]);
  assert.deepEqual(shape("So the derivative is\n- sin x"), ["text:So the derivative is", "text:- sin x"]);
});

test("a column of working keeps every sign: two lines that open on a minus are not a list", () => {
  assert.deepEqual(shape("x = 2\n- 5\n- 3x = 7"), ["text:x = 2", "text:- 5", "text:- 3x = 7"]);
  // One real item beside a line of working is one marker, and one is not a list.
  assert.deepEqual(shape("- apples\n- 5"), ["text:- apples", "text:- 5"]);
});

test("a real list is still drawn as bullets, quoted, indented or number-led", () => {
  assert.deepEqual(shape("- a\n- b"), ["bullet:a", "bullet:b"]);
  assert.deepEqual(shape("Cases:\n- **two** roots\n- one root\n- none"), ["text:Cases:", "bullet:two roots", "bullet:one root", "bullet:none"]);
  assert.deepEqual(shape("- 2 ATP per glucose\n- 34 ATP from the chain"), ["bullet:2 ATP per glucose", "bullet:34 ATP from the chain"]);
  assert.deepEqual(shape("> - item\n> - other"), ["bullet:item", "bullet:other"]);
  assert.deepEqual(shape("- top\n  - nested"), ["bullet:top", "bullet:nested"]);
  // In a list, a line of working between the items is still working.
  assert.deepEqual(shape("- first\n- second\n- 5"), ["bullet:first", "bullet:second", "text:- 5"]);
});

test("a star and a space is a bullet on any line, as it was, and counts toward a list", () => {
  assert.deepEqual(shape("* one"), ["bullet:one"]);
  assert.deepEqual(shape("* one\n- two"), ["bullet:one", "bullet:two"]);
  assert.deepEqual(shape("* * *"), ["space"]);
});

test("a marker inside a code block or a table row is not counted toward a list", () => {
  assert.deepEqual(shape("```\n- a\n- b\n```\n- 5 is negative").at(-1), "text:- 5 is negative");
  assert.deepEqual(shape("- | x\n---|---\n- | y\n- 5 is negative").at(-1), "text:- 5 is negative");
});

test("the hint on /solve keeps a minus and still dots a real list", () => {
  assert.equal(solveHintText("- 5 is negative"), "- 5 is negative");
  assert.equal(solveHintText("Try:\n- 5"), "Try:\n- 5");
  assert.equal(solveHintText("- isolate x\n- divide by 2"), "• isolate x\n• divide by 2");
});

test("the plain-text cleaner and a pack's stored field agree on every hyphen", () => {
  const cases: [string, string[]][] = [
    ["- 5 apples\n- 3 pears", ["5 apples", "3 pears"]],
    ["- 5 apples", ["- 5 apples"]],
    ["- 285.8 kJ/mol", ["- 285.8 kJ/mol"]],
    ["- 5\n- 3x = 7", ["- 5", "- 3x = 7"]],
    ["- item", ["- item"]],
    ["- a\n- b", ["a", "b"]],
    ["Cases:\n- two roots\n- 5", ["Cases:", "- two roots", "- 5"]],
    ["  - indented\n-   wide", ["indented", "wide"]],
  ];
  for (const [sent, lines] of cases) {
    assert.deepEqual(proseLinesOf(sent), lines, `proseLinesOf ${JSON.stringify(sent)}`);
    assert.equal(plainProse(sent), lines.join("\n"), `plainProse ${JSON.stringify(sent)}`);
  }
});

test("plainProse: a hyphen in a code block or a table is not a list item", () => {
  assert.equal(plainProse("```py\n- a\n- b\n```\n- 5 apples"), "- a\n- b\n- 5 apples");
  assert.equal(plainProse("| a | b |\n|---|---|\n| - x | - y |\n- 5 apples"), "a · b\n- x · - y\n- 5 apples");
});

test("one # before a lower-case word is the number sign, on a card face and in a reply", () => {
  assert.equal(headingOf("# of protons in carbon"), null);
  assert.equal(lineAsProse("# of protons in carbon"), "# of protons in carbon");
  assert.deepEqual(proseLinesOf("# of protons in carbon"), ["# of protons in carbon"]);
  assert.equal(plainProse("# of protons in carbon"), "# of protons in carbon");
  assert.deepEqual(shape("# of protons in carbon"), ["text:# of protons in carbon"]);
  assert.deepEqual(shape("> # of moles = mass / molar mass"), ["text:# of moles = mass / molar mass"]);
});

test("a title is still a heading: a capital, a numeral, a script without case, or two hashes", () => {
  assert.deepEqual(headingOf("# Title"), { level: 1, text: "Title" });
  assert.deepEqual(headingOf("# 1. The matrix"), { level: 1, text: "1. The matrix" });
  assert.deepEqual(headingOf("# 왜 그런가요"), { level: 1, text: "왜 그런가요" });
  assert.deepEqual(headingOf("# **bold** title"), { level: 1, text: "**bold** title" });
  assert.deepEqual(headingOf("## of x"), { level: 2, text: "of x" });
  assert.deepEqual(proseLinesOf("# Title"), ["Title"]);
  assert.deepEqual(proseLinesOf("## of x"), ["of x"]);
  assert.deepEqual(shape("# Title\n## of x"), ["heading:Title", "heading:of x"]);
});

test("the rule itself: what a marker is, and how many make a list", () => {
  assert.equal(LIST_FROM, 2);
  assert.equal(bulletLength("- item"), 2);
  assert.equal(bulletLength("  -   item"), 6);
  assert.equal(bulletLength("* item"), 2);
  assert.equal(bulletLength("- 2 ATP per glucose"), 2);
  for (const kept of ["- 5", "- .5", "- 3x = 7", "- 3x = 7 apples", "-5", "-item", "*x*", "* * *", "- - -", "---", "- ", "text - item", ""]) {
    assert.equal(bulletLength(kept), 0, JSON.stringify(kept));
  }
  assert.equal(holdsAList([]), false);
  assert.equal(holdsAList([2]), false);
  assert.equal(holdsAList([0, 2, 0]), false);
  assert.equal(holdsAList([2, 0, 3]), true);
});

test("the rule lives in one file: no cleaner keeps a hyphen rule of its own", () => {
  for (const file of ["lib/reply-lines.ts", "lib/model-prose.ts", "lib/model-json.ts"]) {
    const code = withoutComments(src(file));
    assert.match(code, /import \{ bulletLength, holdsAList \} from "\.\/list-marker";/, file);
    assert.match(code, /holdsAList\(/, `${file} asks whether the text holds a list`);
    assert.doesNotMatch(code, /startsWith\("- "\)/, `${file} reads a hyphen without asking the rule`);
    assert.doesNotMatch(code, /\/\^[^/\n]*-\\s/, `${file} has a pattern that opens on a hyphen marker`);
  }
});

test("a long line or a long reply costs its length", () => {
  const long = `- ${"5 ".repeat(45_000)}`;
  const many = Array.from({ length: 20_000 }, (_, i) => `- ${i}`).join("\n");
  const started = performance.now();
  assert.equal(bulletLength(long), 0);
  assert.equal(replyLines(`${long}\n${long}`).length, 2);
  assert.equal(replyLines(many).every((l) => l.kind === "text"), true);
  assert.equal(proseLinesOf(many).length, 20_000);
  assert.equal(plainProse(many).split("\n").length, 20_000);
  assert.equal(headingOf(`# ${"a ".repeat(45_000)}`), null);
  const took = performance.now() - started;
  assert.ok(took < 3_000, `took ${Math.round(took)} ms`);
});
