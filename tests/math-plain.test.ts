/**
 * LaTeX the model wrote is read as plain characters, not as backslashes.
 *
 * Nothing in the app draws LaTeX. A card, a quiz question, a /solve step, a
 * tutor reply and a deep dive are all text, so `\( x^2 - 5x + 6 = 0 \)` reached
 * the student with its backslashes and `$$` sat on a line of its own. The
 * prompts already ask for plain characters and the model still writes LaTeX
 * now and then, so `mathToPlain` in lib/math-plain.ts writes it out after the
 * fact, and leaves alone everything it is not sure of: two prices on one line,
 * a Windows path, a regex, a line of code.
 *
 * Every symbol here is spelled as an escape, so this file says which character
 * it means and the whole-tree guards have nothing to read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { mathToPlain, plainQuizQuestion } from "../lib/math-plain";
import { lineAsProse, proseLine } from "../lib/markdown-inline";
import { createCardRepairStream, repairCard, repairCards } from "../lib/card-repair";
import { articleBlocks } from "../lib/article-blocks";
import { replyLines } from "../lib/reply-lines";
import { shuffleOptions } from "../lib/quiz-order";
import type { StudyPack } from "../lib/pack-shape";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

import en from "../lib/demo-packs/en";
import es from "../lib/demo-packs/es";
import fr from "../lib/demo-packs/fr";
import pt from "../lib/demo-packs/pt";
import de from "../lib/demo-packs/de";
import hi from "../lib/demo-packs/hi";
import zh from "../lib/demo-packs/zh";
import ja from "../lib/demo-packs/ja";
import ko from "../lib/demo-packs/ko";
import si from "../lib/demo-packs/si";

const SQUARED = "\u00b2";
const PLUS_MINUS = "\u00b1";
const ROOT = "\u221a";
const DELTA = "\u0394";
const QUADRATIC = `x = (-b ${PLUS_MINUS} ${ROOT}(b${SQUARED}-4ac))/(2a)`;

/** What the model wrote, and what the student reads. */
const TABLE: [string, string][] = [
  ["\\( x^2 - 5x + 6 = 0 \\)", `x${SQUARED} - 5x + 6 = 0`],
  ["Factor: $(x-2)(x-3)=0$", "Factor: (x-2)(x-3)=0"],
  ["$$\nx = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}\n$$", QUADRATIC],
  ["$$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$$", QUADRATIC],
  ["\\[ \\Delta H = -285.8\\ \\text{kJ/mol} \\]", `${DELTA}H = -285.8 kJ/mol`],
  ["\\[ \\Delta H = -285.8\\,\\mathrm{kJ/mol} \\]", `${DELTA}H = -285.8 kJ/mol`],
  ["$a \\times b \\cdot c \\div d$", "a \u00d7 b \u00b7 c \u00f7 d"],
  ["$a \\leq b \\geq c \\neq d \\approx e$", "a \u2264 b \u2265 c \u2260 d \u2248 e"],
  ["$x \\rightarrow \\infty$ and $x \\to 0$", "x \u2192 \u221e and x \u2192 0"],
  ["$\\alpha + \\beta = \\pi$", "\u03b1 + \u03b2 = \u03c0"],
  ["$x^{12}$ and $H_2O$ and $10^{-3}$", "x\u00b9\u00b2 and H\u2082O and 10\u207b\u00b3"],
  ["Solve for $x$.", "Solve for x."],
  ["\\(\\frac{1}{2}mv^2\\)", `(1/2)mv${SQUARED}`],
  // One term under a root or in a fraction needs no brackets; more than one gets them.
  ["$\\sqrt{2}$ and $\\sqrt{x+1}$", `${ROOT}2 and ${ROOT}(x+1)`],
  ["Formula:\n$$\nE = mc^2\n$$\nwhere c is the speed of light", `Formula:\nE = mc${SQUARED}\nwhere c is the speed of light`],
  // One line of a display block, as a screen that reads line by line meets it.
  ["x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}", QUADRATIC],
  ["$$", ""],
  ["  \\]  ", ""],
  ["\uc774\ucc28\ubc29\uc815\uc2dd $x^2=4$ \uc758 \uadfc", `\uc774\ucc28\ubc29\uc815\uc2dd x${SQUARED}=4 \uc758 \uadfc`],
];

/** Text that only looks like it, and comes back byte for byte. */
const UNCHANGED = [
  "Cost is $5 and $10 total.",
  "It costs $5,$10 or $15.",
  "a $US$ price",
  "$HOME/bin:$PATH",
  "2**3 = 8",
  "snake_case and a_b",
  "C:\\Users\\name",
  "C:\\Users\\name\\theta",
  "H2O",
  "10^-3",
  "regex `\\(\\d+\\)` in a span",
  "\\(\\foo{x}\\)",
  "\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}",
  "```\n\\( x^2 \\)\n$$\n```",
  "\uc774\ucc28\ubc29\uc815\uc2dd\uc758 \uadfc\uc740 2\uc785\ub2c8\ub2e4.",
  "\u0dc0\u0dbb\u0dca\u0d9c \u0dc3\u0db8\u0dd3\u0d9a\u0dbb\u0dab\u0dba\u0dda \u0db8\u0dd6\u0dbd 2 \u0dba\u0dd2.",
  "a { b } c",
  "\\frac{a}{b",
  "",
];

test("LaTeX is written out as the characters it stands for", () => {
  for (const [wrote, reads] of TABLE) assert.equal(mathToPlain(wrote), reads, JSON.stringify(wrote));
});

test("nothing a student should not see is left of the four lines the audit found", () => {
  const seen = [
    "\\( x^2 - 5x + 6 = 0 \\)",
    "$(x-2)(x-3)=0$",
    "$$\nx = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}\n$$",
    "\\[ \\Delta H = -285.8\\ \\text{kJ/mol} \\]",
  ];
  for (const line of seen) assert.doesNotMatch(mathToPlain(line), /[\\$]/, JSON.stringify(line));
});

test("prices, paths, powers, snake_case, code and unknown commands come back byte for byte", () => {
  for (const text of UNCHANGED) assert.equal(mathToPlain(text), text, JSON.stringify(text));
});

test("two prices on one line are not a formula, whatever stands between them", () => {
  // Each of these has a pair of dollars with something a formula could hold
  // between them. A guard that says yes to every pair fails all four.
  assert.equal(mathToPlain("Cost is $5 and $10 total."), "Cost is $5 and $10 total.");
  assert.equal(mathToPlain("From $5 = low to $10 = high."), "From $5 = low to $10 = high.");
  assert.equal(mathToPlain("Set A_$ and B_$ apart."), "Set A_$ and B_$ apart.");
  assert.equal(mathToPlain("pay $x_1 or US$y_2$ later"), "pay $x_1 or US$y_2$ later");
  // And the formula beside a price is still read.
  assert.equal(mathToPlain("It costs $5 when $x^2=4$."), `It costs $5 when x${SQUARED}=4.`);
});

test("what is written out cannot be read as a different formula", () => {
  // A raised or lowered letter with no small character of its own keeps its
  // caret, so whatever follows it must not run into it; the same for a root
  // with one term under it and for a fraction with something after it.
  const cases: [string, string][] = [
    ["$e^x\\sin x$", "e^x sin x"],
    ["$\\int e^{x}\\sin x\\,dx$", "\u222b e^x sin x dx"],
    ["$2^{x}y$", "2^(x)y"],
    ["$e^{x}y$", "e^(x)y"],
    ["$a^{b}c$", "a^(b)c"],
    ["$x_{b}y$", "x_(b)y"],
    ["$v_{max}t$", "v_(max)t"],
    ["$e^{x}(x+1)$", "e^(x)(x+1)"],
    ["$e^x\\pi$", "e^(x)\u03c0"],
    ["$x\\sin x$", "x sin x"],
    ["$\\frac{a}{b}^2$", `(a/b)${SQUARED}`],
    ["$\\frac{a}{b+c}d$", "(a/(b+c))d"],
    ["$\\sqrt{x}y$", `${ROOT}(x)y`],
    ["$\\sqrt{2}x$", `${ROOT}(2)x`],
    ["$\\sqrt{x}^2$", `(${ROOT}x)${SQUARED}`],
    ["$\\sqrt{x+1}^2$", `(${ROOT}(x+1))${SQUARED}`],
    ["$\\sqrt{a}\\sqrt{b}$", `${ROOT}(a)${ROOT}b`],
    // Without dollars, where a caret is the student's own.
    ["\\frac{a}{b}^2 and \\sqrt{x}y", `(a/b)^2 and ${ROOT}(x)y`],
    // And nothing is bracketed that did not need it.
    ["$e^x + 1$", "e^x + 1"],
    ["$a^b$", "a^b"],
    ["$x_b$, then", "x_b, then"],
    ["$a^b\\cdot c$", "a^b\u00b7 c"],
    ["$x^{2}y$", `x${SQUARED}y`],
    ["$\\sqrt{3}/2$", `${ROOT}3/2`],
    ["$\\sin\\theta$", "sin\u03b8"],
  ];
  for (const [wrote, reads] of cases) assert.equal(mathToPlain(wrote), reads, JSON.stringify(wrote));
});

test("a formula with a particle or a unit written against its dollar is still a formula", () => {
  const HANGUL_UI = "\uc758";
  const cases: [string, string][] = [
    // Korean, Japanese and Sinhala put the particle straight after the formula.
    [`$x^2$${HANGUL_UI} \uac12\uc740 $y$\uc774\ub2e4`, `x${SQUARED}${HANGUL_UI} \uac12\uc740 y\uc774\ub2e4`],
    ["$E=mc^2$\uc5d0\uc11c $m$\uc740 \uc9c8\ub7c9", `E=mc${SQUARED}\uc5d0\uc11c m\uc740 \uc9c8\ub7c9`],
    ["\uc18d\ub3c4 $v$\uc640 \uac00\uc18d\ub3c4 $a$", "\uc18d\ub3c4 v\uc640 \uac00\uc18d\ub3c4 a"],
    ["$x^2$\u306f\u6b63", `x${SQUARED}\u306f\u6b63`],
    ["$x^2$\u0dc4\u0dd2 \u0d85\u0d9c\u0dba", `x${SQUARED}\u0dc4\u0dd2 \u0d85\u0d9c\u0dba`],
    // Chemistry and units hang the formula on the word beside it.
    ["CO$_2$", "CO\u2082"],
    ["H$_2$O", "H\u2082O"],
    ["10$^{-3}$", "10\u207b\u00b3"],
    ["m/s$^2$", `m/s${SQUARED}`],
    ["10$^6$ cells", "10\u2076 cells"],
    ["$\\Delta$H", `${DELTA}H`],
    ["5$\\mu$m", "5\u03bcm"],
    ["The $n$th term", "The nth term"],
  ];
  for (const [wrote, reads] of cases) {
    assert.equal(mathToPlain(wrote), reads, JSON.stringify(wrote));
    assert.equal(proseLine(wrote), reads, JSON.stringify(wrote));
  }
  // Prices and shell variables in the same shapes come back byte for byte.
  const money = [
    "US$5 and US$6",
    "pay $x_1 or US$y_2$ later",
    "$x=$y",
    "$a_1$b and c",
    "x$y$ z",
    "$HOME/bin:$PATH",
    "\uac00\uaca9\uc740 5$\uc774\uace0 10$\uc785\ub2c8\ub2e4",
    "$100\u304b\u3089$200\u307e\u3067",
  ];
  for (const text of money) assert.equal(mathToPlain(text), text, JSON.stringify(text));
});

test("a second reading changes nothing", () => {
  for (const [wrote] of TABLE) {
    const once = mathToPlain(wrote);
    assert.equal(mathToPlain(once), once, JSON.stringify(wrote));
  }
  // Pieces that only read as a formula once the piece beside them is unwrapped.
  for (const text of ["\\sqrt\\[5\\]", "\\sqrt $$a$$", "`$[3]$=a$$$", "C:\\(_\\)\\Delta x", "-\\frac$$22\\pm\\%$$ \\]a"]) {
    const once = mathToPlain(text);
    assert.equal(mathToPlain(once), once, JSON.stringify(text));
  }
  // And thirty thousand strings made of the pieces that matter, from a fixed seed.
  const atoms = ["$", "$$", "\\(", "\\)", "\\[", "\\]", "\\frac", "\\sqrt", "\\alpha", "\\foo", "\\text", "{", "}", "^", "_",
    "x", "2", " ", " ", "\n", "=", "\\ ", "\\,", "\\\\", "`", "```", "5", "a", "\\%", "\\$", "C:\\", "(", ")", "\\Delta", "-", "[3]", "\\pm", "\\left", "\\",
    "\uc758", "\\sin", "{x}", "{b}", "y", "\\mu"];
  let seed = 12345;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  for (let k = 0; k < 30000; k++) {
    let text = "";
    const pieces = 1 + Math.floor(random() * 14);
    for (let j = 0; j < pieces; j++) text += atoms[Math.floor(random() * atoms.length)];
    const once = mathToPlain(text);
    assert.equal(mathToPlain(once), once, JSON.stringify(text));
  }
});

/**
 * What one reading may cost, in milliseconds of this process's own processor
 * time. A wall clock also counts the time the reader spent waiting its turn:
 * with sixteen builds beside the suite a 70 ms reading was clocked at 237 ms
 * against a 200 ms budget, on correct code. Processor time leaves the queue
 * out; what is left of the load is a slower core, which is why the bound is a
 * second and not a fifth of one. The slowest shape here takes about 70 ms on an
 * idle machine, and a rule that re-reads the text for every delimiter takes
 * several seconds.
 */
const READ_CPU_MS = 1000;
function cpuMsOf(run: () => void): number {
  const from = process.cpuUsage();
  run();
  const { user, system } = process.cpuUsage(from);
  return (user + system) / 1000;
}
/**
 * The best of up to three readings: a collection or a compile that lands inside
 * one reading is the runtime's cost, not the reader's. A reading inside the
 * bound ends it, and so does one three times over, which no second try mends.
 */
function bestCpuMs(text: string, bound: number): number {
  let best = Infinity;
  for (let run = 0; run < 3 && best >= bound && best > 0; run++) {
    best = Math.min(best, cpuMsOf(() => mathToPlain(text)));
    if (best >= 3 * bound) break;
  }
  return best;
}

test("ninety kilobytes are read in well under a second of processor time, hostile or not", () => {
  const inputs: [string, string][] = [
    ["formulas", "$a^2$ ".repeat(15000)],
    ["unclosed brackets", "\\(".repeat(45000)],
    ["unclosed fractions", "\\frac{".repeat(15000)],
    ["nested fractions", "\\frac{1}{".repeat(9000) + "x" + "}".repeat(9000)],
    ["nested braces", "$" + "{".repeat(45000) + "}".repeat(45000) + "$"],
    ["dollars", "$".repeat(90000)],
    ["backslashes", "\\".repeat(90001)],
    // One long word of brackets or quotes, then commands: the path check is asked once.
    ["brackets then commands", "(".repeat(45000) + "\\a.".repeat(15000)],
    ["brackets then symbols", "(".repeat(45000) + "\\pi.".repeat(11000)],
    ["quotes then symbols", "\"".repeat(45000) + "\\pi,".repeat(11000)],
    ["nested roots", "\\sqrt[3]{".repeat(10000) + "\\zz" + "}".repeat(10000)],
    ["unclosed root indexes", "\\sqrt[".repeat(15000)],
    ["lone letters", "$x$".repeat(30000)],
  ];
  for (const [name, text] of inputs) {
    mathToPlain(text.slice(0, 2000));
    // The first tenth is read first and held to a tenth of the bound, so a rule gone quadratic on the whole shape
    // is named after a fraction of a second and not after the minute its ninety kilobytes would take.
    assert.ok(bestCpuMs(text.slice(0, text.length / 10), READ_CPU_MS / 10) < READ_CPU_MS / 10, `${name}: its first ${Math.floor(text.length / 10)} characters took over ${READ_CPU_MS / 10} ms of processor time`);
    const took = bestCpuMs(text, READ_CPU_MS);
    assert.ok(took < READ_CPU_MS, `${name}: ${took.toFixed(0)} ms of processor time for ${text.length} characters`);
  }
  assert.equal(mathToPlain("$a^2$ ".repeat(3)), `a${SQUARED} `.repeat(3));
});

test("a line of a reply has its LaTeX written out before its emphasis is read", () => {
  assert.equal(proseLine("\\( x^2 - 5x + 6 = 0 \\)"), `x${SQUARED} - 5x + 6 = 0`);
  assert.equal(lineAsProse("### Solve \\( x^2 = 4 \\)"), `Solve x${SQUARED} = 4`);
  assert.equal(proseLine("**Step 1:** use $x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$"), `Step 1: use ${QUADRATIC}`);
  assert.equal(proseLine("$$"), "");
  // The underscores of a subscript are gone before anything can read them as emphasis.
  assert.equal(proseLine("$v_i$ and $v_f$ differ"), "v\u1d62 and v_f differ");
  // What was fine stays fine.
  assert.equal(proseLine("Cost is $5 and $10 total."), "Cost is $5 and $10 total.");
  assert.equal(proseLine("2**3 = 8"), "2**3 = 8");
});

test("the tutor and a deep dive draw the formula and leave a fenced program alone", () => {
  const reply = ["The roots:", "$$", "x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}", "$$", "```python", "print('\\(x^2\\)', '$a^2$')", "```"].join("\n");
  const lines = replyLines(reply);
  const drawn = JSON.stringify(lines);
  assert.ok(drawn.includes(QUADRATIC), drawn);
  assert.ok(drawn.includes("print('\\\\(x^2\\\\)', '$a^2$')"), drawn);
  assert.ok(!drawn.includes("\\\\frac"), drawn);
  const blocks = JSON.stringify(articleBlocks(reply));
  assert.ok(blocks.includes(QUADRATIC), blocks);
  assert.ok(blocks.includes("print('\\\\(x^2\\\\)', '$a^2$')"), blocks);
  assert.ok(!blocks.includes("\\\\frac"), blocks);
});

test("a card with LaTeX on it is repaired to plain characters, on both sides", () => {
  const card = { question: "What are the roots of \\( x^2 - 5x + 6 = 0 \\)?", answer: "$(x-2)(x-3)=0$, so x = 2 or x = 3" };
  assert.deepEqual(repairCard(card), {
    question: `What are the roots of x${SQUARED} - 5x + 6 = 0?`,
    answer: "(x-2)(x-3)=0, so x = 2 or x = 3",
  });
  // Repaired on the stream and again on the save: the second repair is the same object.
  const once = repairCard(card)!;
  assert.equal(repairCard(once), once);
  // A side that is nothing but a stray delimiter is not emptied.
  assert.deepEqual(repairCard({ question: "$$", answer: "A stray delimiter" }), { question: "$$", answer: "A stray delimiter" });
});

test("the stream sends the plain card and does not count it as a trimmed question", () => {
  const out: string[] = [];
  const stream = createCardRepairStream((line) => out.push(line));
  stream.push(`${JSON.stringify({ t: "card", question: "What is \\( x^2 \\) when x = 3?", answer: "$3^2 = 9$" })}\n`);
  stream.push(`${JSON.stringify({ t: "card", question: "What was the blank cheque, and why did it matter?", answer: "Germany's promise to back Austria-Hungary." })}\n`);
  stream.flush();
  assert.deepEqual(JSON.parse(out[0]), { t: "card", question: `What is x${SQUARED} when x = 3?`, answer: `3${SQUARED} = 9` });
  assert.equal(JSON.parse(out[1]).question, "What was the blank cheque?");
  assert.equal(stream.trimmed, 1);
});

test("every card of every sample deck comes back as the object it went in as", () => {
  const packs: Record<string, StudyPack> = { en, es, fr, pt, de, hi, zh, ja, ko, si };
  let cards = 0;
  for (const [locale, pack] of Object.entries(packs)) {
    for (const card of pack.flashcards) {
      assert.equal(mathToPlain(card.question), card.question, `${locale}: ${card.question}`);
      assert.equal(mathToPlain(card.answer), card.answer, `${locale}: ${card.answer}`);
      assert.equal(repairCard(card), card, `${locale}: ${card.question}`);
      cards++;
    }
    assert.equal(repairCards(pack.flashcards).length, pack.flashcards.length, locale);
  }
  assert.ok(cards >= 100, `${cards} sample cards read`);
});

test("a quiz question and its options are written out, and the right answer is still the right answer", () => {
  const q = { question: "Which is \\( x^2 \\) for x = 3?", options: ["$3^2 = 9$", "$3^2 = 6$", "$3 \\times 3 = 6$", "$\\sqrt{9}$"], correct: 0 };
  const plain = plainQuizQuestion(q);
  assert.deepEqual(plain, {
    question: `Which is x${SQUARED} for x = 3?`,
    options: [`3${SQUARED} = 9`, `3${SQUARED} = 6`, "3 \u00d7 3 = 6", `${ROOT}9`],
    correct: 0,
  });
  const dealt = shuffleOptions(plain, () => 0.3);
  assert.equal(dealt.options[dealt.correct], `3${SQUARED} = 9`);
  // Nothing to write out: the same object.
  const fine = { question: "Which costs $5 and not $10?", options: ["A", "B", "C", "D"], correct: 2 };
  assert.equal(plainQuizQuestion(fine), fine);
  // Two options that would read the same once written out stay as they were written.
  const twins = { question: "Pick $x^2$", options: ["$x^2$", `x${SQUARED}`, "x", "2x"], correct: 0 };
  assert.deepEqual(plainQuizQuestion(twins), { question: `Pick x${SQUARED}`, options: twins.options, correct: 0 });
  // And an option that would be emptied keeps all four.
  const hollow = { question: "Pick one", options: ["$$", "$a^2$", "b", "c"], correct: 1 };
  assert.equal(plainQuizQuestion(hollow), hollow);
});

test("the quiz route writes its questions out before it measures or shuffles them", () => {
  const route = withoutComments(src("app/api/quiz/route.ts"));
  assert.match(route, /import \{ plainQuizQuestion \} from "@\/lib\/math-plain";/);
  const plain = route.indexOf("answer.questions.map((q) => plainQuizQuestion(q))");
  assert.notEqual(plain, -1, "the route no longer maps its questions through plainQuizQuestion");
  const shuffled = route.indexOf("shuffleOptions(q)");
  assert.ok(shuffled > plain, "the options are shuffled before they are written out");
  // Nothing is sent from the questions as the model wrote them.
  assert.equal(route.split("answer.questions").length - 1, 1);
  assert.match(route, /NextResponse\.json\(\{ questions: questions\.map\(\(q\) => shuffleOptions\(q\)\) \}\)/);
});

test("proseLine and repairCard ask mathToPlain, read from their source", () => {
  const inline = withoutComments(src("lib/markdown-inline.ts"));
  assert.match(inline, /stripEmphasis\(mathToPlain\(withoutQuoteMark\(line\)\)\)/);
  const repair = withoutComments(src("lib/card-repair.ts"));
  assert.match(repair, /oneAsk\(plainMath\(card\.question\)\)/);
  assert.match(repair, /plainMath\(card\.answer\)/);
});
