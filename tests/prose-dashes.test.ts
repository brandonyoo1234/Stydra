/**
 * One dash rule, on every screen that draws a model's prose.
 *
 * `plainProse` turned a dash between two thoughts into the comma it stood in
 * for, and nothing else did. The quiz's explanation read `the cell, it adds a
 * phosphate, so` while the tutor bubble beside it, /solve, a deep dive, a card
 * and a study plan drew the same sentence with both em dashes in it: the mark
 * the owner names first when asked how AI text is told from a person's.
 *
 * The rule is lib/prose-dashes.ts now, and each cleaner is held to it here
 * with one set of lines: an aside loses its em dashes, and a minus, a range,
 * a command typed inside a sentence and a line of code keep theirs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { articleBlocks } from "../lib/article-blocks";
import { codeLineAsProse, lineAsProse, proseLine } from "../lib/markdown-inline";
import { plainProse } from "../lib/model-json";
import { proseLinesOf } from "../lib/model-prose";
import { proseDashes, proseEmDashes } from "../lib/prose-dashes";
import { replyLines } from "../lib/reply-lines";
import { solveHintText } from "../lib/solve-hint-text";
import { isPlanDayHeading, plainPlan } from "../lib/study-plan-text";

/** Every cleaner as text in, lines out. */
const CLEANERS: [string, (text: string) => string[]][] = [
  ["proseLinesOf", (text) => proseLinesOf(text)],
  ["replyLines", (text) => replyLines(text).flatMap((line) => (line.kind === "space" ? [] : line.text.split("\n")))],
  [
    "articleBlocks",
    (text) =>
      articleBlocks(text).flatMap((block) =>
        block.kind === "paragraph" || block.kind === "heading" ? block.text.split("\n") : [],
      ),
  ],
  ["plainPlan", (text) => plainPlan(text).split("\n").filter((line) => line !== "")],
  ["solveHintText", (text) => solveHintText(text).split("\n").filter((line) => line !== "")],
  ["plainProse", (text) => plainProse(text).split("\n").filter((line) => line !== "")],
];

const ASIDE = "Hexokinase traps glucose in the cell — it adds a phosphate — so it cannot leave.";
const ASIDE_READ = "Hexokinase traps glucose in the cell, it adds a phosphate, so it cannot leave.";

/** Lines whose dashes are Chinese, Japanese or Korean punctuation, and stay. */
const CJK_KEPT = [
  "光合作用——植物将光能转化为化学能的过程——发生在叶绿体中。",
  "光合成—植物が光を使う過程—は葉緑体で起こる。",
  "세포 호흡 — 포도당을 분해하는 과정 — 은 미토콘드리아에서 일어난다.",
  "ATP 合成酶——链中最后一个酶——利用梯度。",
  "유사분열은 세포 두 개를 만들어요 — 감수분열은 네 개를 만들죠.",
  // One side is enough: Latin letters or a number before, Han or Hangul after.
  "ATP — 合成酶",
  "ATP合成酶 — the last enzyme — 利用梯度。",
  "1914 — 전쟁이 시작된 해 — 유럽이 바뀌었어요.",
  "カルビン回路—ATPを使う。",
  // Katakana alone beside the dash, with Latin letters on its other side.
  "クエン酸サイクル—ATPを作る。",
  "ATP—エネルギーの通貨。",
  // A loanword ends on the long-vowel mark, which is no script's own letter.
  "エネルギー—ATPの形で蓄える。",
  "エネルギー — ATP — を使う。",
  "カロリー—energy—の単位。",
  "コンピューター — a machine — は計算する。",
  // Hiragana alone, the same way.
  "ATP — これがエネルギーの通貨です。",
  // Their brackets and full-width forms either side, and no letter.
  "「光合作用」——「呼吸作用」的逆过程。",
  "（见上文）——（见下文）",
  // A curly or straight quote says nothing, so the character past it is asked,
  // on either side alone.
  "他说“选择”——“机会成本”的来源。",
  '他说"选择"——"机会成本"的来源。',
  "这就是“选择”——the core idea.",
  "The core idea——“选择”",
];

test("the dash rule itself leaves Chinese, Japanese and Korean dashes byte for byte, both ways it is asked", () => {
  // The last has full-width brackets beside the dash and no Han character
  // within reach. It is asked of the rule only: a study plan reads a short
  // line that ends on a dash as a day's label (lib/study-plan-text.ts).
  for (const kept of [...CJK_KEPT, "见（1）——（2）"]) {
    assert.equal(proseDashes(kept), kept);
    assert.equal(proseEmDashes(kept), kept);
  }
  // A spaced en dash and two hyphens are read by `proseDashes` alone, and it keeps these too.
  for (const kept of ["세포 – 생명의 단위 – 분열해요.", "細胞 -- 生命の単位 -- は分裂します。"]) assert.equal(proseDashes(kept), kept);
  for (const read of [proseDashes, proseEmDashes]) {
    assert.equal(read("ATP synthase — the last enzyme — uses the gradient."), "ATP synthase, the last enzyme, uses the gradient.");
    // A quote with Latin letters past it is still an aside's.
    assert.equal(read("He said “choice”—“cost” came later."), "He said “choice”, “cost” came later.");
    // Two characters away is too far: the Han word is not beside this dash.
    assert.equal(read("The word 細胞 means cell — the unit of life — in Japanese."), "The word 細胞 means cell, the unit of life, in Japanese.");
    // Scripts with no dash of their own keep the comma: Greek, Cyrillic, Thai.
    assert.equal(read("το κύτταρο — η μονάδα της ζωής"), "το κύτταρο, η μονάδα της ζωής");
    assert.equal(read("Клетка — единица жизни"), "Клетка, единица жизни");
    // Left wrong, knowingly: a Latin aside behind a bracket gets one of each.
    assert.equal(read("細胞 (cell) — the unit of life — は分裂します。"), "細胞 (cell), the unit of life — は分裂します。");
  }
});

for (const [name, lines] of CLEANERS) {
  test(`${name} reads an aside's dashes as commas`, () => {
    assert.deepEqual(lines(ASIDE), [ASIDE_READ]);
    assert.deepEqual(lines("Mitosis makes two cells—meiosis makes four."), ["Mitosis makes two cells, meiosis makes four."]);
  });

  // Two hyphens are an option, a comment or a decrement on every screen that
  // draws code inside a sentence, and its backticks are off before the dashes
  // are read. The quiz's explanation reads them as an aside, as it did.
  test(`${name} ${name === "plainProse" ? "reads" : "never reads"} two hyphens as an aside`, () => {
    for (const [typed, drawn, asAside] of [
      ["Use `git checkout -- file.txt` to discard the change.", "Use git checkout -- file.txt to discard the change.", "Use git checkout, file.txt to discard the change."],
      ["Run `git log -- src` and read it.", "Run git log -- src and read it.", "Run git log, src and read it."],
      ["The loop does i -- each time", "The loop does i -- each time", "The loop does i, each time"],
      ["It is fast -- really fast -- and cheap.", "It is fast -- really fast -- and cheap.", "It is fast, really fast, and cheap."],
    ]) {
      assert.deepEqual(lines(typed), [name === "plainProse" ? asAside : drawn]);
    }
    if (name === "plainProse") return;
    for (const [typed, drawn] of [
      ["Write `SELECT 1 -- one` there.", "Write SELECT 1 -- one there."],
      ["In Haskell a comment is `-- like this` and it runs to the end.", "In Haskell a comment is -- like this and it runs to the end."],
      // Beside an em dash on the same line, the aside is read and the option is not.
      ["Use `git checkout -- file.txt` — it discards the change.", "Use git checkout -- file.txt, it discards the change."],
    ]) {
      assert.deepEqual(lines(typed), [drawn]);
      // Read again with its backticks gone, as a stored plan is on every visit.
      assert.deepEqual(lines(drawn), [drawn]);
    }
  });

  // Chinese and Japanese write their own dash and a full-width comma, and a
  // Korean particle belongs to the noun before the dash: `과정, 은` cut it off.
  // Each of these came out with an ASCII comma and a space in it.
  test(`${name} leaves a Chinese, Japanese or Korean dash as typed`, () => {
    for (const kept of CJK_KEPT) assert.deepEqual(lines(kept), [kept]);
    // The guard reads the dash's neighbours and nothing else: the same line in
    // Latin letters still gets its commas.
    assert.deepEqual(lines("ATP synthase — the last enzyme — uses the gradient."), [
      "ATP synthase, the last enzyme, uses the gradient.",
    ]);
  });

  test(`${name} keeps a minus, a range and a bond`, () => {
    for (const kept of ["ΔG = ΔH − TΔS", "ΔG = ΔH – TΔS", "The run is 10–20 km long.", "The C—H bond is short.", "x - 3 = 7"]) {
      assert.deepEqual(lines(kept), [kept]);
    }
  });

  // The quiz's explanation always read a spaced en dash as an aside, and still
  // does. No screen that draws working reads one: between two words it is as
  // often the minus of a difference or the dash of a range, and on main these
  // screens left every dash alone.
  if (name !== "plainProse") test(`${name} leaves every en dash as typed, the minus and the range between two words`, () => {
    for (const kept of [
      "sin A – sin B",
      "cos θ – sin θ",
      "Subtract: a – b",
      "the difference a – b is 3",
      "revenue – cost",
      "final – initial",
      "AB – CD",
      "Monday – Friday",
      "Mon – Wed: review cards",
      "It is fast – really fast – and cheap.",
    ]) {
      assert.deepEqual(lines(kept), [kept]);
    }
    // Beside an em dash on the same line, the aside is read and the minus is not.
    assert.deepEqual(lines("Take revenue – cost — that is profit."), ["Take revenue – cost, that is profit."]);
  });

  // A plan's fences were always taken off with its other backticks, and the
  // stored copy is cleaned again on every read: its em dash is read, and its
  // two hyphens stay as they do on every line. See the test below.
  if (name !== "plainPlan") test(`${name} leaves a line of code its dashes`, () => {
    const out = lines(["The loop counts down — slowly.", "```", "a -- b — c", "```", "It ends at zero."].join("\n"));
    assert.deepEqual(out, ["The loop counts down, slowly.", "a -- b — c", "It ends at zero."]);
  });
}

test("a study plan's day is still a day, and the dashes after its label are read", () => {
  assert.equal(plainPlan("Day 1 — Glycolysis"), "Day 1: Glycolysis");
  assert.equal(plainPlan("## Day 1 — Glycolysis — the ten steps"), "Day 1: Glycolysis, the ten steps");
  assert.equal(plainPlan("Day 1: Glycolysis — the ten steps"), "Day 1: Glycolysis, the ten steps");
  for (const day of ["Day 1 — Glycolysis", "## Day 1 — Glycolysis — the ten steps", "**Day 2 – Krebs cycle**", "Day 1-2 — Review"]) {
    const out = plainPlan(day);
    assert.ok(isPlanDayHeading(out), `${day} came out ${out}, which is not a day`);
    assert.ok(!/[—–]/.test(out), `${day} came out ${out}`);
  }
});

test("a study plan's task loses its aside's dashes and does not become a day", () => {
  const plan = ["Day 1 — Glycolysis", "- Recall the ten steps — out loud — twice", "- Step 2: recall — then rest"].join("\n");
  const out = plainPlan(plan).split("\n");
  assert.deepEqual(out, ["Day 1: Glycolysis", "Recall the ten steps, out loud, twice", "- Step 2: recall, then rest"]);
  assert.deepEqual(out.map(isPlanDayHeading), [true, false, false]);
});

test("a study plan read twice is the plan read once", () => {
  const plan = [
    "## Day 1 — Glycolysis — the ten steps",
    "- Recall the cycle — out loud",
    "Day 2 – Krebs cycle",
    "ΔG = ΔH − TΔS and 10–20 km",
    "```",
    "left -- right — done",
    "```",
  ].join("\n");
  const once = plainPlan(plan);
  assert.equal(plainPlan(once), once);
  assert.ok(once.endsWith("ΔG = ΔH − TΔS and 10–20 km\n\nleft -- right, done"), once);
});

test("a heading, a bullet, a numbered step and a table cell are read by the same rule", () => {
  const reply = ["## Why — in short", "1. Bind — then split", "* one — two", "* three", "| Step | What — why |", "|---|---|", "| 1 | trap — hold |"].join("\n");
  const texts = replyLines(reply).map((line) => (line.kind === "space" ? "" : line.text));
  assert.deepEqual(texts, ["Why, in short", "1. Bind, then split", "one, two", "three", "Step · What, why", "1 · trap, hold"]);
  assert.equal(lineAsProse("## Why — in short"), "Why, in short");
});

test("a line with no em dash comes back byte for byte", () => {
  for (const line of ["  x - 3 = 7", "a - b", "well-known", "i-- and --i", "2 --> 3", "\tindented  twice", "left -- right", "a – b  "]) {
    assert.equal(proseLine(line), line);
  }
});

test("a line that ends on a dash after a word loses it, and a dash that is the whole cell stays", () => {
  // What a reply drawn while it streams ends on for a moment.
  assert.equal(proseLine("Hexokinase traps glucose in the cell —"), "Hexokinase traps glucose in the cell");
  assert.equal(proseLine("Hexokinase traps glucose in the cell — "), "Hexokinase traps glucose in the cell");
  assert.equal(proseLine("—"), "—");
  assert.equal(proseLine("x = 5 —"), "x = 5 —");
});

test("a line of code on a card keeps its dashes and still loses its marks", () => {
  assert.equal(codeLineAsProse("**left** -- right — done"), "left -- right — done");
  assert.equal(proseLine("**left** -- right — done"), "left -- right, done");
});

test("the quiz's explanation still reads a spaced en dash and two hyphens as an aside, and the rule without them reads the em dash", () => {
  assert.equal(plainProse("It is fast – really fast – and cheap."), "It is fast, really fast, and cheap.");
  assert.equal(proseDashes("It is fast – really fast – and cheap."), "It is fast, really fast, and cheap.");
  assert.equal(proseEmDashes("It is fast – really fast – and cheap."), "It is fast – really fast – and cheap.");
  assert.equal(proseDashes("fast — really fast -- and cheap"), "fast, really fast, and cheap");
  assert.equal(proseEmDashes("fast — really fast -- and cheap"), "fast, really fast -- and cheap");
  assert.equal(proseEmDashes("git checkout -- file.txt"), "git checkout -- file.txt");
  assert.equal(proseEmDashes("a 10—fold increase in revenue – cost"), "a 10-fold increase in revenue – cost");
});

test("proseDashes is the rule plainProse always had", () => {
  assert.equal(proseDashes("CO2 — carbon dioxide — is a gas"), "CO2, carbon dioxide, is a gas");
  assert.equal(proseDashes("a 10—fold increase"), "a 10-fold increase");
  assert.equal(proseDashes("fell to — 40 °C"), "fell to — 40 °C");
  assert.equal(plainProse("CO2 — carbon dioxide — is a gas"), "CO2, carbon dioxide, is a gas");
});

/**
 * A long line is still read once. Session 58's tests fail in seconds when the
 * rule turns quadratic inside `plainProse`; these ask the same of the path
 * the tutor, /solve, a deep dive and a card now take. A tenth of each line is
 * read first, so a broken rule fails here and does not hang the suite.
 */
const QUICK_MS = 250;
const LONG_LINES: [string, (tenths: number) => string][] = [
  ["20,000 characters of spaced asides", (tenths) => "the cell — a unit ".repeat(111 * tenths)],
  ["20,000 characters of a— pairs", (tenths) => "a—".repeat(1000 * tenths)],
  ["one 20,000 character token with 40 dashes", (tenths) => ("a".repeat(50 * tenths) + "—").repeat(40)],
  ["a dash, 20,000 spaces and a dash", (tenths) => "a —" + " ".repeat(2000 * tenths) + "— b" + " ".repeat(2000 * tenths)],
];
function bestMs(run: () => void): number {
  let best = Infinity;
  let spent = 0;
  for (let i = 0; i < 3 && best >= QUICK_MS && spent < 2000; i++) {
    const from = performance.now();
    run();
    const ms = performance.now() - from;
    best = Math.min(best, ms);
    spent += ms;
  }
  return best;
}
for (const [name, build] of LONG_LINES) {
  test(`lineAsProse and replyLines read ${name} in milliseconds`, () => {
    const small = build(1);
    const smallMs = bestMs(() => { lineAsProse(small); replyLines(small); });
    assert.ok(smallMs < QUICK_MS, `${name}: a tenth of it took ${Math.round(smallMs)} ms, so the whole line was not read`);
    const whole = build(10);
    assert.ok(whole.length >= 19_000);
    const ms = bestMs(() => { lineAsProse(whole); replyLines(whole); });
    assert.ok(ms < QUICK_MS, `${name}: ${Math.round(ms)} ms`);
  });
}
