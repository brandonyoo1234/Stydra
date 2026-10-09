/**
 * Three screens draw a model's cleaned, multi-line text, and each threw part of
 * its whitespace away.
 *
 * The quiz's Why panel and /solve's hint drew under `whitespace-pre-line`,
 * which keeps a line break and folds every run of spaces, so the indent the
 * cleaners keep for a fenced block (lib/model-json.ts `plainProse`) never
 * reached the screen: Python or pseudocode without its indentation is wrong
 * code. The typed-answer feedback on the pack page had no whitespace class at
 * all, so its lines ran together into one paragraph. And the hint was cleaned a
 * line at a time, so a table came out as rows of pipes over a line of dashes.
 *
 * The classes are pinned on the source, which is all a test without a browser
 * can see of them. What the hint says is checked on the text itself.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { solveHintText } from "../lib/solve-hint-text";
import { plainProse } from "../lib/model-json";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => withoutComments(readFileSync(join(ROOT, rel), "utf8"));

/** The class list of the one `<p>` whose only child is `{hole}`. */
function classOfParagraph(code: string, hole: RegExp, what: string): string[] {
  const found = [...code.matchAll(/<p\b([^>]*)>\s*\{([^{}]*)\}\s*<\/p>/g)].filter((m) => hole.test(m[2]));
  assert.equal(found.length, 1, `${what}: expected one paragraph, found ${found.length}`);
  const cls = /className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(found[0][1]);
  assert.ok(cls, `${what}: the paragraph has no class`);
  return (cls[1] ?? cls[2]).replace(/\$\{[^}]*\}/g, " ").split(/\s+/).filter(Boolean);
}

function keepsItsWhitespace(classes: string[], what: string) {
  assert.ok(classes.includes("whitespace-pre-wrap"), `${what}: line breaks and indents are not both kept (${classes.join(" ")})`);
  assert.ok(!classes.includes("whitespace-pre-line"), `${what}: still folds its spaces`);
  // pre-wrap alone lets one long unbroken line of code widen a phone screen.
  assert.ok(classes.includes("wrap-anywhere"), `${what}: a long line of code would scroll the page sideways`);
}

test("the quiz's Why panel keeps a code block's indent", () => {
  const classes = classOfParagraph(src("components/study-fx/ExplainPanel.tsx"), /^\s*explanation\s*$/, "the Why panel");
  keepsItsWhitespace(classes, "the Why panel");
});

test("the typed-answer feedback keeps its line breaks and indents", () => {
  const classes = classOfParagraph(src("app/pack/[id]/page.tsx"), /^\s*result\.feedback\s*$/, "the grade feedback");
  keepsItsWhitespace(classes, "the grade feedback");
  assert.ok(classes.includes("text-sm") && classes.includes("leading-relaxed"), "the feedback is still the size it was");
});

test("/solve's hint is one paragraph that keeps its line breaks and indents", () => {
  const code = src("app/solve/page.tsx");
  const classes = classOfParagraph(code, /\bhint\b/, "the hint");
  keepsItsWhitespace(classes, "the hint");
  assert.match(code, /<p\b[^>]*>\{solveHintText\(hint\)\}<\/p>/, "the hint is not read with the lines around each line");
});

const HINT = "Try:\n| x | y |\n|---|---|\n| 1 | 2 |\n```python\nfor i in r:\n    print(i)\n```";

test("a hint's table is rows of cells and its code keeps its indent", () => {
  const text = solveHintText(HINT);
  const lines = text.split("\n");
  assert.ok(lines.includes("x \u00b7 y"), `the header row: ${JSON.stringify(text)}`);
  assert.ok(lines.includes("1 \u00b7 2"), `the body row: ${JSON.stringify(text)}`);
  assert.ok(!text.includes("|"), "a pipe reached the screen");
  assert.ok(!text.includes("---"), "the separator line reached the screen");
  assert.ok(lines.includes("    print(i)"), `the four-space indent: ${JSON.stringify(text)}`);
  assert.ok(lines.includes("for i in r:"));
  assert.ok(!text.includes("`") && !/\bpython\b/.test(text), "the fence or its language word reached the screen");
  assert.equal(lines[0], "Try:");
});

test("a hint with no fence and no table reads as it did", () => {
  assert.equal(solveHintText("Isolate x first."), "Isolate x first.");
  assert.equal(solveHintText("Isolate **x** first.\nThen divide by 2."), "Isolate x first.\nThen divide by 2.");
  assert.equal(solveHintText("substitute u = 2*x"), "substitute u = 2*x");
  assert.equal(solveHintText(""), "");
});

test("only code is indented: a sentence that arrives with leading spaces is not", () => {
  // Under pre-line the screen folded these. Under pre-wrap nothing does, so
  // the text has to arrive already folded.
  assert.equal(solveHintText("   Start with  the   radius.\n\tThen square it."), "Start with the radius.\nThen square it.");
  // Two lines that open with a marker are a list, indented or not.
  assert.equal(solveHintText("  - first\n- second  one"), "\u2022 first\n\u2022 second one");
});

test("gaps in a hint are single and never at an end", () => {
  const text = solveHintText("\n\nOne.\n\n\n---\n\nTwo.\n```\n  a\n```\n\n");
  assert.equal(text, "One.\n\nTwo.\n\n  a");
});

test("the text the other two screens draw indents nothing but code", () => {
  // Both the Why panel and the grade feedback are `plainProse` text. This is
  // the property the class change leans on, checked where it is made.
  const text = plainProse("   Because  the loop runs twice.\n\tSecond line.\n```python\nfor i in r:\n    print(i)\n```\n  And so on.");
  const lines = text.split("\n");
  assert.ok(lines.includes("    print(i)"), JSON.stringify(text));
  for (const line of lines) {
    if (line === "    print(i)") continue;
    assert.equal(line, line.trim(), `a line outside the block is indented: ${JSON.stringify(line)}`);
    assert.ok(!/ {2,}/.test(line), `a run of spaces outside the block: ${JSON.stringify(line)}`);
  }
});
