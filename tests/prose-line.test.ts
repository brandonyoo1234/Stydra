/**
 * A model's reply is read as sentences, not as the markdown it arrived in.
 *
 * Seen on /solve, in the tutor and in a deep dive: `### Step 1` with its
 * hashes, a line of hyphens between two steps, backticks around `x = 2`, a
 * `>` in front of a note, and in Korean and Japanese the asterisks around
 * every bolded word, because the particle sits against the closing marker and
 * `stripEmphasis` will not close a run against a letter (that is what keeps
 * `2**3 and 4**5` two powers).
 *
 * `proseLine`, `isRuleLine` and `headingOf` in lib/markdown-inline.ts are run
 * here. That each of the three screens asks them is read from its source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { fenceParts, fenceWord, headingOf, isFenceLine, isRuleLine, lineAsProse, proseLine, stripEmphasis, withoutQuoteMark } from "../lib/markdown-inline";
import { articleBlocks, articleOpening } from "../lib/article-blocks";
import { replyLines } from "../lib/reply-lines";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

test("a bolded word with a particle against it loses its asterisks, in Korean and in Japanese", () => {
  assert.equal(proseLine("**정답**은 x = 2입니다."), "정답은 x = 2입니다.");
  assert.equal(proseLine("**電子伝達系**が働きます。"), "電子伝達系が働きます。");
  assert.equal(proseLine("먼저 **분배법칙**을 쓰고 **이항**합니다."), "먼저 분배법칙을 쓰고 이항합니다.");
  // The plain unwrap leaves these on purpose, which is why this is a second
  // function and not a change to the first.
  assert.equal(stripEmphasis("**정답**은 x = 2입니다."), "**정답**은 x = 2입니다.");
});

test("Japanese has no space before the word either, and the bold still comes off", () => {
  assert.equal(proseLine("これは**重要**です。"), "これは重要です。");
  assert.equal(proseLine("ミトコンドリアの**電子伝達系**がATPを作る"), "ミトコンドリアの電子伝達系がATPを作る");
  assert.equal(proseLine("これは**A**と**B**です"), "これはAとBです");
  assert.equal(proseLine("세포의**미토콘드리아**는"), "세포의미토콘드리아는");
});

test("backticks and a leading quote mark are not shown", () => {
  assert.equal(proseLine("So `x = 2` and `y = 3`."), "So x = 2 and y = 3.");
  assert.equal(proseLine("```"), "");
  assert.equal(proseLine("> Note: check the sign."), "Note: check the sign.");
  assert.equal(proseLine("> > **Note**"), "Note");
  assert.equal(proseLine("세포의 `발전소`입니다"), "세포의 발전소입니다");
});

test("a line of working comes back byte for byte", () => {
  for (const line of [
    "3 * (x + 2) = 15",
    "2**3 and 4**5",
    "2 ** 3 and 4 ** 5",
    "x - 3 = 7",
    "a/b",
    "- 5",
    "4*3 and 2*x",
    "(a+b)**2 + (c)**d",
    "f(x)**2 = g(x)**n",
    "Area = 1/2 * b * h",
    "x_1 + v_max",
    // A formula between dollars is written out since tests/math-plain.test.ts;
    // without them it is working like any other line.
    "x^2 - 4 = 0",
    "Cost is $5 and $10 total.",
    "x -- y — z",
    "#3 is prime",
    "  indented step",
    // The relation a model broke the line before is an inequality, not a quote.
    "> 5",
    ">  5",
    "> -2",
    "> .5",
    ">= 5",
    "x > 3",
  ]) {
    assert.equal(proseLine(line), line, `changed: ${line}`);
  }
});

test("two powers whose bases are named in words keep both operators", () => {
  // Seen on /solve with the bold-inside-a-sentence rule as first written: the
  // line below was drawn `반지름2 + 높이2 = 25`. The close of that "bold" sits
  // against an exponent, and what follows a bolded word never is one.
  for (const line of [
    "반지름**2 + 높이**2 = 25",
    "속도**2 + 질량**2",
    "面積**2 と 体積**3",
    "값**2 = 넓이**n",
    "반지름**n + 높이**n",
    "높이**(a+b) + 넓이**(c)",
    "속도**-1 과 질량**-2",
    "길이**2 와 폭**√2",
    // Closed against a variable, not a particle: a particle is never Latin.
    "2 **3 and 4**x",
    "2 **3 and 4**θ",
    // Three marks and one of them a power: which two are the pair is not
    // something a rule read from the left can know.
    "반지름**2는 중요하고**답**은 5",
  ]) {
    assert.equal(proseLine(line), line, `changed: ${line}`);
    assert.equal(stripEmphasis(line), line);
  }
  // And the bold it was written for still comes off, a bolded number included.
  assert.equal(proseLine("답은**5**입니다"), "답은5입니다");
  assert.equal(proseLine("答えは**5**です"), "答えは5です");
  assert.equal(proseLine("これは**「重要」**です"), "これは「重要」です");
  // A reply cut off inside its next marker: the finished bold is still read.
  assert.equal(proseLine("これは**重要**です。次に**電"), "これは重要です。次に**電");
  assert.equal(proseLine("**පිළිතුර**යි"), "පිළිතුරයි");
});

test("a relation a model broke the line before keeps its >, whatever it is against", () => {
  // Seen on /solve: `2x + 3` / `> x - 4` was drawn `2x + 3` / `x - 4`.
  for (const line of [
    "> x - 4",
    "> (x+1)",
    "> √2",
    "> x",
    "> xy - 4",
    "> ab = 3",
    "> ab",
    "> sin(x)",
    "> a sin(b)",
    "> x^2",
    "> 2x",
    "> + 3",
    "> - 2",
    "> * 3",
    "> 반지름 + 1",
    "> π",
  ]) {
    assert.equal(proseLine(line), line, `changed: ${line}`);
    assert.equal(withoutQuoteMark(line), line);
  }
  // A quoted sentence, heading, bullet or bolded word is still read as one.
  for (const [quoted, said] of [
    ["> Note", "Note"],
    ["> 주의", "주의"],
    ["> これは重要です。", "これは重要です。"],
    ["> x를 한쪽으로 옮기세요", "x를 한쪽으로 옮기세요"],
    ["> A common slip", "A common slip"],
    ["> x is positive", "x is positive"],
    ["> Step 1: do it", "Step 1: do it"],
    ["> Remember that x = 2", "Remember that x = 2"],
    ["> * item", "* item"],
    ["> ### Quoted", "### Quoted"],
    ["> `x` first", "`x` first"],
    ["> **Note**", "**Note**"],
    ["> ", ""],
  ] as const) {
    assert.equal(withoutQuoteMark(quoted), said, quoted);
  }
});

test("a quote mark is only read off the front of a line, and never off a number", () => {
  assert.equal(withoutQuoteMark("> Note"), "Note");
  assert.equal(withoutQuoteMark("  > Note"), "Note");
  assert.equal(withoutQuoteMark("> - item"), "- item");
  assert.equal(withoutQuoteMark(">Note"), ">Note");
  assert.equal(withoutQuoteMark("a > b"), "a > b");
  assert.equal(withoutQuoteMark("> 5"), "> 5");
});

test("a thematic break is a rule line and a bullet, a minus and a bold word are not", () => {
  for (const rule of ["---", "***", "___", "-----", "- - -", "* * *", "  ---  ", "_ _ _"]) {
    assert.equal(isRuleLine(rule), true, rule);
  }
  for (const not of ["--", "- 5", "-5", "**", "- - x", "--- a", "-*-", "", "***bold***", "x --- y", "1 - 2 - 3"]) {
    assert.equal(isRuleLine(not), false, not);
  }
});

test("a heading is read at every depth, and a hash against its word is a sentence", () => {
  assert.deepEqual(headingOf("# Title"), { level: 1, text: "Title" });
  assert.deepEqual(headingOf("### Step 1"), { level: 3, text: "Step 1" });
  assert.deepEqual(headingOf("#### Check"), { level: 4, text: "Check" });
  assert.deepEqual(headingOf("###### Deep"), { level: 6, text: "Deep" });
  // What the marker was in front of, still to be cleaned like any other line.
  assert.deepEqual(headingOf("### **Step 2:** solve for `x`"), { level: 3, text: "**Step 2:** solve for `x`" });
  assert.equal(proseLine(headingOf("### **Step 2:** solve for `x`")!.text), "Step 2: solve for x");
  assert.equal(proseLine(headingOf("## **정답**은")!.text), "정답은");
  assert.deepEqual(headingOf("## Closed ##"), { level: 2, text: "Closed" });
  assert.deepEqual(headingOf("## C#"), { level: 2, text: "C#" });
  assert.deepEqual(headingOf("> ### Quoted"), { level: 3, text: "Quoted" });
  assert.equal(headingOf("#3 is prime"), null);
  assert.equal(headingOf("####### seven"), null);
  assert.equal(headingOf("###"), null);
  assert.equal(headingOf("### "), null);
  assert.equal(headingOf("x # y"), null);
});

test("where only the words are drawn, a heading is its text and a rule is an empty line", () => {
  const hint = "### **힌트**는\n---\n`x`를 한쪽으로 > 옮기세요\n> 3 * (x + 2) = 15";
  assert.equal(hint.split("\n").map(lineAsProse).join("\n"), "힌트는\n\nx를 한쪽으로 > 옮기세요\n> 3 * (x + 2) = 15");
});

test("a deep dive's paragraphs, items and headings come out without the marks", () => {
  assert.deepEqual(articleBlocks("**미토콘드리아**는 세포의 `발전소`입니다"), [
    { kind: "paragraph", text: "미토콘드리아는 세포의 발전소입니다" },
  ]);
  assert.deepEqual(
    articleBlocks(
      "### **電子伝達系**が\n> Note: `ATP` is made here.\n>\n- **산화**는 전자를 잃는 것\n1. `NADH`가 전자를 준다\n- - -\n끝",
    ),
    [
      { kind: "heading", text: "電子伝達系が" },
      { kind: "paragraph", text: "Note: ATP is made here." },
      { kind: "list", ordered: false, items: ["산화는 전자를 잃는 것"] },
      { kind: "list", ordered: true, items: ["1. NADH가 전자를 준다"] },
      { kind: "paragraph", text: "끝" },
    ],
  );
  // A quoted bullet is still a bullet, and working in an article keeps its signs.
  assert.deepEqual(articleBlocks("> - one\n> - two"), [{ kind: "list", ordered: false, items: ["one", "two"] }]);
  assert.deepEqual(articleBlocks("3 * (x + 2) = 15\n2**3 and 4**5"), [
    { kind: "paragraph", text: "3 * (x + 2) = 15\n2**3 and 4**5" },
  ]);
});

test("/solve draws the working and the hint through these, with no stripper of its own", () => {
  const page = withoutComments(src("app/solve/page.tsx"));
  const from = page.indexOf("function renderText(");
  const body = page.slice(from, page.indexOf("export default function SolvePage"));
  // The shape of every line is decided by lib/reply-lines.ts, and the screen
  // draws what it is handed: no ladder of its own, and no second cleaning.
  assert.match(body, /replyLines\(content\)\.map\(/);
  assert.ok(!/startsWith\(|\.match\(|\.replace\(|\.split\(/.test(body), "the solver still reads a line's shape itself");
  for (const kind of ["space", "code", "heading", "numbered", "bullet", "strong"]) {
    assert.ok(body.includes(`case "${kind}":`), `the solver has no drawing for a ${kind} line`);
  }
  assert.match(page, /function plain\(text: string\): string \{\s*return text\.split\("\\n"\)\.map\(\(line\) => lineAsProse\(line\)\)\.join\("\\n"\);/);
  assert.ok(!page.includes("stripEmphasis"), "the page still unwraps with the plain rule somewhere");
});

test("the tutor draws a reply through these, bold lines included", () => {
  const chrome = withoutComments(src("app/ai-tutor-chrome.tsx"));
  const from = chrome.indexOf("function renderAssistantMessage(");
  assert.notEqual(from, -1);
  const body = chrome.slice(from, chrome.indexOf("function ", from + 10));
  assert.match(body, /replyLines\(content\)\.map\(/);
  assert.ok(!/startsWith\(|\.match\(|\.replace\(|\.split\(/.test(body), "the tutor still reads a line's shape itself");
  for (const kind of ["space", "code", "heading", "bullet", "strong"]) {
    assert.ok(body.includes(`case "${kind}":`), `the tutor has no drawing for a ${kind} line`);
  }
  assert.ok(!chrome.includes("stripEmphasis"));
});

/** The ladder both screens had, now one function: asked here, not read from source. */
test("the ladder the two screens shared reads each shape as they did", () => {
  const reply = [
    "# Title",
    "### **Step 2:** solve for `x`",
    "---",
    "* * *",
    "1. Divide both sides by 3",
    "- **분배법칙**을 씁니다",
    "* item",
    "**Recall** the **rule**",
    "**Answer**",
    "",
    "> ",
    "3 * (x + 2) = 15",
    "> 5",
  ].join("\n");
  assert.deepEqual(replyLines(reply), [
    { kind: "heading", level: 1, text: "Title" },
    { kind: "heading", level: 3, text: "Step 2: solve for x" },
    { kind: "space" },
    { kind: "space" },
    { kind: "numbered", text: "1. Divide both sides by 3" },
    { kind: "bullet", text: "분배법칙을 씁니다" },
    { kind: "bullet", text: "item" },
    // The whole line cleaned, not the greedy group between the outer markers.
    { kind: "strong", text: "Recall the rule" },
    { kind: "strong", text: "Answer" },
    { kind: "space" },
    { kind: "space" },
    { kind: "text", text: "3 * (x + 2) = 15" },
    { kind: "text", text: "> 5" },
  ]);
  const page = withoutComments(src("lib/reply-lines.ts"));
  assert.ok(!page.includes("fullBold[1]") && !/startsWith\("#/.test(page));
});

// ── w46: a code fence, bold against a digit, a quoted bullet ────────────────

test("a line that is only a code fence is a fence, with or without a language word", () => {
  for (const fence of ["```", "```python", "``` python", "  ```js  ", "~~~", "~~~js", "````", "```c++", "```f#", "```objective-c", "> ```python"]) {
    assert.equal(isFenceLine(fence), true, fence);
    // Nothing of it is a sentence: not the marks and not the word after them.
    assert.equal(proseLine(fence), "", fence);
    assert.equal(lineAsProse(fence), "", fence);
  }
  assert.equal(fenceWord("```Python"), "python");
  assert.equal(fenceWord("```"), "");
  assert.equal(fenceWord("x = 2"), null);
  for (const not of ["``", "`x = 2`", "```x = 2```", "```print(1)", "``` two words", "~~", "python", "a ``` b", ""]) {
    assert.equal(isFenceLine(not), false, not);
  }
  // Inline code keeps what it wrapped, as before.
  assert.equal(proseLine("```x = 2```"), "x = 2");
});

test("bold closed against a digit or a subscript loses its asterisks", () => {
  assert.equal(proseLine("**H**2O is water"), "H2O is water");
  assert.equal(proseLine("**H**₂O"), "H₂O");
  assert.equal(proseLine("**CO**2"), "CO2");
  assert.equal(proseLine("**CO**₂ and **H**₂O"), "CO₂ and H₂O");
  assert.equal(proseLine("Water is **H**2O, and **important**."), "Water is H2O, and important.");
  assert.equal(proseLine("- (**O**2)"), "- (O2)");
  assert.equal(lineAsProse("### **H**2O"), "H2O");
  // The rule is the digit. A pair closed against a Latin or Greek letter is
  // left as it arrived, as before: that letter can be an exponent's variable.
  for (const kept of ["**Na**Cl", "y = **a**x", "**α**β"]) assert.equal(proseLine(kept), kept, kept);
  // The plain unwrap is the pack screen's too, and it is as it was.
  assert.equal(stripEmphasis("**H**2O is water"), "**H**2O is water");
});

test("a power is still a power beside that rule", () => {
  for (const kept of [
    "2**3",
    "반지름**2",
    "x**2 + y**2",
    "a ** b",
    "3 * (x + 2)",
    "2**3 + 4**5",
    "2**3 and 4**5",
    "(a+b)**2 + (c)**2",
    "n**2 terms and m**2",
    "x**y**2",
    "2**x**3",
    "2 **x**5",
    "(a) **b**2",
    "반지름**2 + 높이**2 = 25",
    "Area = 1/2 * b * h",
    "5 * 10^3 kg",
  ]) {
    assert.equal(proseLine(kept), kept, kept);
  }
  assert.equal(proseLine("**정답**은"), "정답은");
  assert.equal(proseLine("답은**5**입니다"), "답은5입니다");
});

test("a line between two fences is code, whatever it opens with", () => {
  const reply = [
    "Here it is:",
    "```python",
    "def area(r):",
    "    # the radius is squared",
    "    return 3.14 * r ** 2",
    "- 1",
    "1. x",
    "***",
    "**kwargs**",
    "> y",
    "",
    "```",
    "# After",
    "- item",
    "- other",
  ].join("\n");
  assert.deepEqual(replyLines(reply), [
    { kind: "text", text: "Here it is:" },
    { kind: "space" },
    {
      kind: "code",
      text: "def area(r):\n    # the radius is squared\n    return 3.14 * r ** 2\n- 1\n1. x\n***\n**kwargs**\n> y\n",
    },
    { kind: "space" },
    { kind: "heading", level: 1, text: "After" },
    { kind: "bullet", text: "item" },
    { kind: "bullet", text: "other" },
  ]);
  assert.deepEqual(fenceParts(["a", "```js", "# x", "```", "b"]), ["prose", "fence", "code", "fence", "prose"]);
  // Only a bare fence closes: a fence with a word inside a block is a line of it.
  assert.deepEqual(fenceParts(["x", "```md-demo", "```python", "```", "y"]), ["prose", "fence", "code", "fence", "prose"]);
  // Tildes too, and a fence that is never closed runs to the end of the reply.
  assert.deepEqual(replyLines("so:\n~~~js\n# not a heading\n- not a bullet"), [
    { kind: "text", text: "so:" },
    { kind: "space" },
    { kind: "code", text: "# not a heading\n- not a bullet" },
  ]);
  // An empty block draws nothing but its two gaps.
  assert.deepEqual(replyLines("a\n```\n\n```\nb"), [
    { kind: "text", text: "a" }, { kind: "space" }, { kind: "space" }, { kind: "text", text: "b" },
  ]);
});

test("a fence drawn around the whole reply, or around prose, is a wrapper and not a code block", () => {
  // A model that fences its whole answer: the lines are still the answer.
  assert.deepEqual(replyLines("```\n## Step 1\n- item\n- other\n```"), [
    { kind: "space" },
    { kind: "heading", level: 2, text: "Step 1" },
    { kind: "bullet", text: "item" },
    { kind: "bullet", text: "other" },
    { kind: "space" },
  ]);
  assert.deepEqual(fenceParts(["", "```", "# Title", "text"]), ["prose", "fence", "prose", "prose"]);
  assert.deepEqual(fenceParts(["```markdown", "# Title", "```", "after"]), ["fence", "prose", "fence", "prose"]);
  assert.deepEqual(fenceParts(["note", "```text", "- item", "```"]), ["prose", "fence", "prose", "fence"]);
  // A wrapper with a block of its own inside it: the block is code.
  assert.deepEqual(
    fenceParts(["```", "# Title", "```python", "# comment", "```", "end", "```"]),
    ["fence", "prose", "fence", "code", "fence", "prose", "fence"],
  );
  // What is not a wrapper: a block with a language, and a block followed by
  // more of the reply, even when the reply opens with it or ends on another.
  assert.deepEqual(fenceParts(["```python", "# comment", "```"]), ["fence", "code", "fence"]);
  assert.deepEqual(fenceParts(["```", "# comment", "```", "so"]), ["fence", "code", "fence", "prose"]);
  assert.deepEqual(
    fenceParts(["```", "# one", "```", "then", "```", "# two", "```"]),
    ["fence", "code", "fence", "prose", "fence", "code", "fence"],
  );
});

test("a quoted bullet is a bullet and a quoted step a step, and an inequality keeps its sign", () => {
  assert.deepEqual(replyLines("> - item\n> * **주의**는\n> 1. Divide both sides\n> **Note**\n> ## Check"), [
    { kind: "bullet", text: "item" },
    { kind: "bullet", text: "주의는" },
    { kind: "numbered", text: "1. Divide both sides" },
    { kind: "strong", text: "Note" },
    { kind: "heading", level: 2, text: "Check" },
  ]);
  assert.equal(withoutQuoteMark("> 1. Divide both sides"), "1. Divide both sides");
  assert.deepEqual(articleBlocks("> 1. Divide\n> 2) Check"), [{ kind: "list", ordered: true, items: ["1. Divide", "2) Check"] }]);
  for (const kept of ["> 1. 5", "> 2) x - 4", "> 1.5", "> 10", "> 3. x", "> - 4", "> x - 4"]) {
    assert.equal(withoutQuoteMark(kept), kept, kept);
    assert.deepEqual(replyLines(kept), [{ kind: "text", text: kept }], kept);
  }
});

test("a deep dive's fenced block is not read as markdown, and its wrapper still is not a block", () => {
  assert.deepEqual(articleBlocks("```python\nprint(1)\n  # comment\n```\ntext"), [
    { kind: "paragraph", text: "print(1)\n  # comment", code: true },
    { kind: "paragraph", text: "text" },
  ]);
  assert.deepEqual(
    articleBlocks("Intro\n```js\n\n  if (a) {\n    - 1\n  }\n\n```\n## Next"),
    [
      { kind: "paragraph", text: "Intro" },
      // Blank lines off the ends, the first line's indent kept for the lines under it.
      { kind: "paragraph", text: "  if (a) {\n    - 1\n  }", code: true },
      { kind: "heading", text: "Next" },
    ],
  );
  // The article a model fenced whole is the article.
  assert.deepEqual(articleBlocks("```\n## Title\n- one\n- two\n\nBody\n```"), [
    { kind: "heading", text: "Title" },
    { kind: "list", ordered: false, items: ["one", "two"] },
    { kind: "paragraph", text: "Body" },
  ]);
  assert.deepEqual(articleBlocks("```markdown\n## Title\nBody"), [
    { kind: "heading", text: "Title" },
    { kind: "paragraph", text: "Body" },
  ]);
  // The shelf shows a sentence, not the first lines of a program.
  assert.equal(articleOpening("```python\nprint(1)\n```\nA sentence."), "A sentence.");
});
