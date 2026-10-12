/**
 * A pack's summary, concepts and card faces are drawn as words.
 *
 * app/pack/[id]/page.tsx is the first screen a new pack's owner reads, and it
 * put four stored fields and four card faces into a `<p>` exactly as the
 * model wrote them. Measured in a browser against a fake pack: a step headed
 * "### The quadratic formula", `**Complete the square**` with its stars,
 * three "- " lines read as one sentence ("- D > 0: two real roots - D = 0:
 * one root - D < 0: none"), and a Korean card asking about `**판별식**은`.
 * Every other screen that draws the model's prose got a cleaner in the three
 * waves before; this one did not.
 *
 * `proseLinesOf` (lib/model-prose.ts) is the decision and is run below.
 * Where the page asks it is pinned against the source, the way
 * tests/pack-study-finish.test.ts pins this screen: there is no DOM in this
 * suite.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { proseLinesOf } from "../lib/model-prose";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
const LIB = withoutComments(src("lib/model-prose.ts"));

test("a heading loses its hashes and a sentence its stars", () => {
  assert.deepEqual(proseLinesOf("### The quadratic formula"), ["The quadratic formula"]);
  assert.deepEqual(proseLinesOf("**Complete the square** to get the roots."), ["Complete the square to get the roots."]);
  assert.deepEqual(proseLinesOf("**Why** does it predict spontaneity?"), ["Why does it predict spontaneity?"]);
  assert.deepEqual(proseLinesOf("이차방정식의 **판별식**은 무엇인가요?"), ["이차방정식의 판별식은 무엇인가요?"]);
  assert.deepEqual(proseLinesOf("See `x = 2`."), ["See x = 2."]);
});

test("three cases stay three lines, and a blank line between them is not a fourth", () => {
  assert.deepEqual(
    proseLinesOf("- D > 0: two real roots\n- D = 0: one root\n- D < 0: none\n\nThat is all."),
    ["D > 0: two real roots", "D = 0: one root", "D < 0: none", "That is all."],
  );
  assert.deepEqual(proseLinesOf("1. Prophase\r\n2. Metaphase"), ["1. Prophase", "2. Metaphase"]);
  assert.deepEqual(proseLinesOf("First\n---\nSecond"), ["First", "Second"], "a rule between two lines draws nothing");
});

test("what a line of working means is left alone", () => {
  for (const line of ["x - 3 = 7", "3 * 4 = 12", "2**3 is 8", "ΔG = ΔH – TΔS", "#3 is prime", "a > b"]) {
    assert.deepEqual(proseLinesOf(line), [line]);
  }
});

test("a field with words in it is never drawn blank", () => {
  assert.deepEqual(proseLinesOf("---"), ["---"], "a card whose whole answer is a rule keeps it");
  assert.deepEqual(proseLinesOf("```"), ["```"]);
  assert.deepEqual(proseLinesOf(""), []);
  assert.deepEqual(proseLinesOf("  \n "), []);
});

test("a field that is not text draws what it did before and does not throw", () => {
  assert.deepEqual(proseLinesOf(undefined), []);
  assert.deepEqual(proseLinesOf(null), []);
  assert.deepEqual(proseLinesOf({ text: "x" }), []);
  assert.deepEqual(proseLinesOf(42), ["42"]);
});

test("the cleaning is lib/markdown-inline's, not a second copy", () => {
  assert.match(LIB, /import \{ [^}]*\blineAsProse\b[^}]*\} from "\.\/markdown-inline";/);
  // A line inside a code fence takes the same cleaner without its dash step.
  assert.match(LIB, /const words = parts\?\.\[i\] === "code" \? codeLineAsProse : lineAsProse;/);
  assert.match(LIB, /words\(isList \? line\.slice\(bullets\[i\]\) : line\)/);
  assert.match(LIB, /rowText\(at\.cells, lineAsProse\)/, "a table's cells are cleaned by the same call");
  // The one thing read here and not there is the list marker a line opens with.
  // It is measured and sliced off, so nothing in this file rewrites a line.
  assert.equal(LIB.match(/\.replace(?:All)?\(/g), null,
    "a local replace here is a cleaner the next fix to proseLine never reaches");
});

/** The component every read-only draw goes through. */
function modelProse(): string {
  const at = PACK.indexOf("function ModelProse(");
  assert.notEqual(at, -1, "ModelProse is gone");
  return PACK.slice(at, PACK.indexOf("\n}\n", at));
}

test("the page draws a field through proseLinesOf, one block per line", () => {
  const body = modelProse();
  assert.match(PACK, /import \{ proseLinesOf \} from "@\/lib\/model-prose";/);
  assert.match(body, /const lines = proseLinesOf\(text\);/);
  assert.match(body, /lines\.map\(\(line, i\) => <span key=\{i\} className="block">\{line\}<\/span>\)/,
    "lines folded into one run of text are the run-on sentence again");
  assert.match(body, /if \(lines\.length <= 1\) return <>\{lines\[0\] \?\? ""\}<\/>;/,
    "one line is the bare string it was, so an ordinary card is the box it was measured as");
});

const FIELDS = ["step.heading", "step.content", "concept.term", "concept.definition"] as const;

test("the four summary fields are not printed bare on the read-only draw", () => {
  for (const field of FIELDS) {
    assert.ok(!PACK.includes(`>{${field}}</`), `${field} is drawn as stored`);
    assert.equal(PACK.split(`<ModelProse text={${field}} />`).length - 1, 1, `${field} is not drawn through ModelProse`);
  }
});

test("the four card faces are not printed bare", () => {
  for (const field of ["question", "answer", "card.question", "card.answer"]) {
    assert.ok(!PACK.includes(`wrap-anywhere" style={{ color: S.text }}>{${field}}</p>`), `a card face draws ${field} as stored`);
    assert.equal(PACK.split(`wrap-anywhere" style={{ color: S.text }}><ModelProse text={${field}} /></p>`).length - 1, 1,
      `no card face draws ${field} through ModelProse`);
  }
});

test("the edit boxes keep the stored text, markers and all", () => {
  for (const field of [...FIELDS, "card.question", "card.answer"]) {
    assert.match(PACK, new RegExp(`<(?:input|textarea) value=\\{${field.replace(".", "\\.")}\\}`),
      `${field}'s edit box no longer holds what was stored, so a save would write the cleaned text`);
  }
});
