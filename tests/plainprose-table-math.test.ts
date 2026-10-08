/**
 * A table and a formula are words on the four screens that print cleaned text.
 *
 * w47 taught /solve, the tutor and the deep dive to print a markdown table as
 * plain rows (lib/table-row.ts) and LaTeX as plain characters
 * (lib/math-plain.ts). Three cleaners never asked either file:
 *
 *   - `plainProse` (lib/model-json.ts): the quiz's Why, a typed answer's
 *     grade, the audio recap and a tutor turn;
 *   - `plainPlan` (lib/study-plan-text.ts): the study plan, on the route and
 *     on every read of the stored copy;
 *   - `proseLinesOf` (lib/model-prose.ts): a pack's summary, concepts and
 *     card faces.
 *
 * So a STEM student read `\( x^2 \)`, `\frac{a}{b}`, a row of pipes and the
 * line of dashes under it exactly as the model typed them. And a plan was not
 * the same plan twice: `- **a **nested** b**` kept its outer stars on the
 * first view and lost them after a reload, because the stored copy is cleaned
 * again on the way out.
 *
 * Nothing here calls a model: these are the cleaners run on text.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { plainProse } from "../lib/model-json";
import { proseLinesOf } from "../lib/model-prose";
import { isPlanDayHeading, plainPlan } from "../lib/study-plan-text";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const FENCE = "```";
const SQUARED = "²";
const DOT = " · ";
const LEQ = "≤";
/** Spaced absolute-value bars: the shape of a row, and not a table. */
const TRIANGLE = `| a + b | ${LEQ} | a | + | b |`;
const MONEY = "Cost is $5 and $10 total.";

// ── plainProse ─────────────────────────────────────────────────────────────

test("a quiz explanation prints its table as rows and its LaTeX as characters", () => {
  const said = "Because \\( x^2 \\) grows and \\frac{a}{b} < 1.\n\n| Phase | Result |\n|---|---|\n| Mitosis | 2 cells |";
  assert.equal(
    plainProse(said),
    `Because x${SQUARED} grows and a/b < 1.\n\nPhase${DOT}Result\nMitosis${DOT}2 cells`,
  );
});

test("plainProse drops the line of dashes and cleans each cell as prose", () => {
  const out = plainProse("| **Term** | Meaning |\n|:--|--:|\n| `ATP` | energy \\( E = mc^2 \\) |\n| | |\nAfter.");
  assert.equal(out, `Term${DOT}Meaning\nATP${DOT}energy E = mc${SQUARED}\nAfter.`);
  assert.doesNotMatch(out, /\||--/);
});

test("plainProse writes LaTeX out where there is no table at all", () => {
  assert.equal(plainProse("So \\( x^2 \\) is positive."), `So x${SQUARED} is positive.`);
  assert.equal(plainProse("**Why:** $x^2$ grows."), `Why: x${SQUARED} grows.`);
});

test("plainProse: bars without a line of dashes, money, and code are left as they were", () => {
  assert.equal(plainProse(TRIANGLE), TRIANGLE);
  assert.equal(plainProse(`Recall:\n${TRIANGLE}\nalways.`), `Recall:\n${TRIANGLE}\nalways.`);
  assert.equal(plainProse(MONEY), MONEY);
  // A fenced block keeps its indents, gets no tag line, and is never a table or a formula.
  const fenced = [
    "Run this:", `${FENCE}python`, "def f(x):", "    # | a | b |", "    #|---|---|", "    return \"$x^2$\"", FENCE,
    "| A | B |", "|---|---|", "| 1 | 2 |",
  ].join("\n");
  assert.equal(
    plainProse(fenced),
    `Run this:\ndef f(x):\n    # | a | b |\n    #|---|---|\n    return "$x^2$"\nA${DOT}B\n1${DOT}2`,
  );
  // The code that opens a reply keeps its indent: the first line is not trimmed.
  assert.equal(plainProse(`${FENCE}\n  x = 1\n${FENCE}\nDone.`), "  x = 1\nDone.");
});

// ── plainPlan ──────────────────────────────────────────────────────────────

test("a study plan prints its table as rows and its LaTeX as characters", () => {
  assert.equal(
    plainPlan("Day 1: Start\n| Day | Task |\n|---|---|\n| 1 | \\( x^2 \\) |"),
    `Day 1: Start\nDay${DOT}Task\n1${DOT}x${SQUARED}`,
  );
  assert.equal(plainPlan("- Practise \\( x^2 \\) for 10 minutes"), `Practise x${SQUARED} for 10 minutes`);
});

test("plainPlan: bars without a line of dashes and money are left as they were", () => {
  assert.equal(plainPlan(`${MONEY}\n${TRIANGLE}`), `${MONEY}\n${TRIANGLE}`);
});

test("plainPlan: a table makes no day and unmakes none", () => {
  const raw = [
    "Day 1: Monday",
    "| Slot | What |",
    "|---|---|",
    "| 1 | Read chapters 1-2 |",
    "| Day 2 | Recall the terms |",
    "Day 2 - Tuesday",
    "- Step 2: free recall",
  ];
  const clean = plainPlan(raw.join("\n")).split("\n");
  assert.deepEqual(clean, [
    "Day 1: Monday",
    `Slot${DOT}What`,
    `1${DOT}Read chapters 1-2`,
    `Day 2${DOT}Recall the terms`,
    "Day 2: Tuesday",
    "- Step 2: free recall",
  ]);
  const kept = raw.filter((_, i) => i !== 2);
  assert.deepEqual(clean.map(isPlanDayHeading), kept.map(isPlanDayHeading), "the same lines are days before and after");
  // A row that would read as a day only once its bars are off is not printed as a
  // row: it is cleaned as the line it was before a table was read here.
  const padded = "|   Day 12   |   10:00   |";
  assert.equal(isPlanDayHeading(padded), false, "too long a label with its bars and padding on");
  assert.equal(isPlanDayHeading(`Day 12${DOT}10:00`), true);
  assert.equal(plainPlan(`| A | B |\n|---|---|\n${padded}`), `A${DOT}B\n${plainPlan(padded)}`);
  assert.match(plainPlan(padded), /^\|.*\|$/);
  for (const row of ["| Day 1 | 9:00 |", "| 1 | x: y |", "| Go | Day 3: rest |"]) {
    const out = plainPlan(`| A | B |\n|---|---|\n${row}`).split("\n")[1];
    assert.equal(isPlanDayHeading(out), isPlanDayHeading(row), `${row} → ${out}`);
  }
});

/** Plans as the model has written them: the shapes tests/study-plan-voice.test.ts cleans, and a table. */
const PLANS = [
  "## Day 1 — Monday\n- **Review** 5 cards\n---\nYou've got this!",
  "# Study plan for Biology\n\n## **Day 1 — Monday, May 17**\n- **Review** the 7 cards you forgot\n* `Recall` the terms\n\n---\n\n### Day 2 – Tuesday, May 18\n> Learn the 17 new cards",
  "**Día 1 — lunes 18 de agosto:** repasa\n**1日目：8月18日(月)**\n- **電子伝達系**を復習する\n**전자전달계**를 20분 동안 복습하세요",
  "Day 1: Start\n| Day | Task |\n|---|---|\n| 1 | \\( x^2 \\) |\n| **2** | `rest` |",
  "- Step 2: free recall on the key terms\n* 3 * 4 = 12 is the one to remember\n- 5 * 2 and **bold**",
  "Day 1-2: the forgotten cards\nDay 3—Wednesday\n-- not a rule\na\n\n---\n\n\nb",
  `${MONEY}\n${TRIANGLE}`,
];
/** Lines that needed a second pass on main: the first one is the brief's. */
const TWO_PASS_LINES = [
  "- **a **nested** b**",
  "- # Title",
  "- - twice a bullet",
  "**---**",
  "**|---|---|**",
  "> - `**quoted**`",
  "*a *b* c*",
];

test("a plan is the same plan on a second pass: nested bold loses its stars the first time", () => {
  assert.equal(plainPlan("- **a **nested** b**"), "a nested b");
  for (const plan of [...PLANS, ...TWO_PASS_LINES, PLANS.join("\n"), TWO_PASS_LINES.join("\n")]) {
    const once = plainPlan(plan);
    assert.equal(plainPlan(once), once, `cleaned twice is not cleaned once: ${JSON.stringify(plan)}`);
  }
  assert.equal(plainPlan("- # Title"), "Title");
  assert.equal(plainPlan("a\n**---**\nb"), "a\nb", "a rule inside stars is still a rule");
});

test("plainPlan still cleans what it cleaned, and which lines are days does not move", () => {
  assert.equal(plainPlan(PLANS[0]), "Day 1: Monday\nReview 5 cards\nYou've got this!");
  assert.equal(plainPlan("- Step 2: free recall on the key terms"), "- Step 2: free recall on the key terms");
  assert.equal(plainPlan("Day 3—Wednesday"), "Day 3: Wednesday");
  for (const plan of PLANS) {
    for (const raw of plan.split("\n")) {
      const clean = plainPlan(raw);
      if (clean === "") continue;
      assert.equal(isPlanDayHeading(clean), isPlanDayHeading(raw), `${raw} → ${clean}`);
    }
  }
});

// ── proseLinesOf ───────────────────────────────────────────────────────────

test("a pack field prints its table as rows and its list without the markers", () => {
  assert.deepEqual(
    proseLinesOf("Three cases:\n- a\n* b\n| Case | Roots |\n|---|---|\n| D > 0 | two |"),
    ["Three cases:", "a", "b", `Case${DOT}Roots`, `D > 0${DOT}two`],
  );
  assert.deepEqual(
    proseLinesOf("- **D > 0**: two real roots\n* D = 0: one root\n- 2 ATP per glucose"),
    ["D > 0: two real roots", "D = 0: one root", "2 ATP per glucose"],
  );
  assert.deepEqual(proseLinesOf("| **x** | \\( x^2 \\) |\n|---|---|\n| 3 | 9 |"), [`x${DOT}x${SQUARED}`, `3${DOT}9`]);
});

test("proseLinesOf: bars without a line of dashes, a minus and a rule are not a table or a bullet", () => {
  assert.deepEqual(proseLinesOf(TRIANGLE), [TRIANGLE]);
  assert.deepEqual(proseLinesOf(MONEY), [MONEY]);
  for (const line of ["-5", "- 5", "-  5", "- 3x = 7", "- 3 = 7 - 10", "x - 3 = 7", "3 * 4 = 12"]) {
    assert.deepEqual(proseLinesOf(line), [line], `${line} lost something`);
  }
  assert.deepEqual(proseLinesOf("First\n* * *\nSecond\n- - -\nThird"), ["First", "Second", "Third"]);
  assert.deepEqual(proseLinesOf("- "), ["-"], "a field that is only a marker is not drawn blank");
  // In a list a number keeps its minus unless words follow it.
  assert.deepEqual(proseLinesOf("- first\n- 5\n- 3x = 7\n-  .5\n- 2 ATP"), ["first", "- 5", "- 3x = 7", "-  .5", "2 ATP"]);
  // A fenced block is never a table.
  assert.deepEqual(
    proseLinesOf(`See:\n${FENCE}py\n| a | b |\n|---|---|\n| 1 | 2 |\n${FENCE}`),
    ["See:", "| a | b |", "|---|---|", "| 1 | 2 |"],
  );
});

test("one line is never a list: a card's signed answer keeps its sign", () => {
  // A card face is drawn through proseLinesOf too, and these are whole answers.
  for (const answer of [
    "- 285.8 kJ/mol", "- 40 kJ/mol", "- 13.6 eV", "- 3 cm", "- 0.5 mol", "- 273.15 degrees Celsius",
    "- sin x", "- \u221e", "- x", "- 273 \u00b0C", "- 9.8 m/s\u00b2", "  - x", "* x",
  ]) {
    assert.deepEqual(proseLinesOf(answer), [answer.trim()], `${answer} lost its sign`);
  }
  // Nor is one marked line under a sentence, or beside a table or a blank line.
  assert.deepEqual(proseLinesOf("The enthalpy of formation is\n- 285.8 kJ/mol"), ["The enthalpy of formation is", "- 285.8 kJ/mol"]);
  assert.deepEqual(proseLinesOf("- sin x\n\n"), ["- sin x"]);
  assert.deepEqual(proseLinesOf("- sin x\n- 5"), ["- sin x", "- 5"], "a minus line beside it does not make a list");
  assert.deepEqual(proseLinesOf("- sin x\n* * *\n---"), ["- sin x"], "a rule is not a second item");
  // Two marked lines are a list.
  assert.deepEqual(proseLinesOf("- sin x\n- cos x"), ["sin x", "cos x"]);
  assert.deepEqual(proseLinesOf("Either:\n  - one\n\n  * two"), ["Either:", "one", "two"]);
});

// ── one reading of each line ───────────────────────────────────────────────

/** Loose on purpose (the suite runs beside fifteen builds): milliseconds against minutes. */
const LINEAR_MS = 1000;
function bestOfThree(run: () => unknown): number {
  let best = Infinity;
  for (let i = 0; i < 3 && best >= LINEAR_MS; i++) {
    const from = performance.now();
    run();
    best = Math.min(best, performance.now() - from);
  }
  return best;
}

test("ninety kilobytes of table or formula are still read in one pass", () => {
  const texts: [string, string][] = [
    ["a 90 kB table", "| Phase | Result |\n|---|---|\n" + "| Mitosis | 2 cells |\n".repeat(4200)],
    ["one 90 kB row", "| a | b |\n|---|---|\n|" + " cell |".repeat(12800)],
    ["90 kB of separators", "|---|---|\n".repeat(9000)],
    ["90 kB of pipes", "|".repeat(90000)],
    ["90 kB of formulas on one line", "$a^2$ ".repeat(15000)],
    ["90 kB of unclosed brackets", "\\(".repeat(45000)],
    ["90 kB of nested stars", "**a ".repeat(13000) + "b**".repeat(13000)],
    ["90 kB of bullets", "- ".repeat(45000)],
    ["a bullet, 60 kB of spaces and 30 kB of digits", "- " + " ".repeat(60000) + "1 ".repeat(15000)],
    ["two such bullets", ("- " + " ".repeat(30000) + "1 ".repeat(7500) + "\n").repeat(2)],
    ["a bullet and 90 kB of spaces", "x\n- " + " ".repeat(90000)],
    ["90 kB of spaces and a bullet", " ".repeat(90000) + "- 1 a"],
    ["a numbered bullet and 90 kB of letters apart", "- a\n- 1" + " a".repeat(45000)],
  ];
  for (const [name, text] of texts) {
    assert.equal(text.length >= 88000, true, name);
    for (const [fn, run] of [
      ["plainProse", () => plainProse(text)],
      ["plainPlan", () => plainPlan(text)],
      ["proseLinesOf", () => proseLinesOf(text)],
    ] as const) {
      const took = bestOfThree(run);
      assert.ok(took < LINEAR_MS, `${fn}, ${name}: ${took.toFixed(0)} ms`);
    }
  }
  assert.equal(plainProse("| a | b |\n|---|---|\n" + "| 1 | 2 |\n".repeat(3)), `a${DOT}b\n1${DOT}2\n1${DOT}2\n1${DOT}2`);
});

// ── where the reading comes from ───────────────────────────────────────────

test("the three cleaners ask lib/table-row and lib/math-plain, which import nothing back", () => {
  for (const file of ["lib/model-json.ts", "lib/study-plan-text.ts", "lib/model-prose.ts"]) {
    assert.match(withoutComments(src(file)), /import \{[^}]*\btableLines\b[^}]*\} from "\.\/table-row";/, file);
  }
  for (const file of ["lib/model-json.ts", "lib/study-plan-text.ts"]) {
    assert.match(withoutComments(src(file)), /import \{ mathToPlain \} from "\.\/math-plain";/, file);
  }
  for (const file of ["lib/table-row.ts", "lib/math-plain.ts"]) {
    assert.doesNotMatch(withoutComments(src(file)), /\bfrom\s+"/, `${file} imports something: a cycle is possible`);
  }
  assert.doesNotMatch(
    withoutComments(src("lib/markdown-inline.ts")),
    /from\s+"\.\/(model-json|study-plan-text|model-prose)"/,
  );
});
