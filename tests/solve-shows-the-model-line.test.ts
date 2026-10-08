/**
 * `**Think about which forces act along the incline**`, stars and all.
 *
 * /solve draws two halves of one model's answer, three inches apart. The hint
 * panel prints the hint, the subject chip and the one-line restatement of the
 * photographed problem; the panel below it draws the worked solution through
 * `stripEmphasis` (lib/markdown-inline.ts), which unwraps an emphasis pair and
 * leaves an arithmetic asterisk exactly where the model put it.
 *
 * Only the second half did. The first printed the model's text verbatim, and
 * the text it prints is written by a model that has just been told to emit
 * three literal labels — lib/solve-hint.ts has to match `**HINT:**` as one
 * because that is what comes back often enough to parse for. A model that
 * decorates the label decorates the sentence after it, so the student read a
 * hint with `**` around it above a solution whose identical `**` had been
 * unwrapped. Neither panel is wrong on its own; the disagreement is the defect.
 *
 * The solution renderer had one line of the same shape. It decides a fully
 * bold line is a heading and drew the group between the outer markers — and
 * that group is not the line unwrapped, because the match is greedy:
 * `**Recall** the **rule**` came out as `Recall** the **rule`, one bold run
 * made of two with the inner markers still on screen.
 *
 * THE RULE, and why this is not a handful of fixtures:
 *
 *   Every channel on this screen that prints a model's own words prints them
 *   through the app's one unwrapper, a line at a time. What a line's *shape*
 *   decides is how it is drawn — bold, indented, bulleted — never what it says.
 *
 * Both channels are lifted out of the page and run, rather than restated: the
 * function the hint hole calls and the one the solution renderer assigns are
 * compiled with `new Function` and driven over a seeded corpus of model replies
 * put through the real `parseSolveHint`. The corpus is generated to hold the
 * shapes that tell the two apart — emphasis that must come off, arithmetic that
 * must stay on, markers left unclosed by a truncated answer, and pairs that
 * span a line break and must NOT be joined — and the discrimination guards
 * below assert it still does, so a later edit to the generator cannot quietly
 * turn the rule into a tautology.
 *
 * Since w46 the solution's line shapes are decided by `replyLines`
 * (lib/reply-lines.ts), which the tutor shares, so that a fenced code block is
 * known for what it is. The renderer is pinned to drawing what that function
 * returns and nothing else, and the solution channel here is that function,
 * imported and run.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { parseSolveHint } from "../lib/solve-hint";
import { headingOf, isRuleLine, lineAsProse, proseLine, stripEmphasis } from "../lib/markdown-inline";
import { replyLines } from "../lib/reply-lines";
import { solveHintText } from "../lib/solve-hint-text";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const SOLVE = withoutComments(src("app/solve/page.tsx"));

// ───────────────────────── lifting the two channels ─────────────────────────

/** The body of a top-level `function name(first, …)`, with its first parameter. */
function declared(name: string): { body: string; param: string } {
  const at = SOLVE.indexOf(`function ${name}(`);
  if (at < 0) throw new Error(`/solve no longer declares ${name}`);
  const close = SOLVE.indexOf(")", at);
  const param = /\(\s*([A-Za-z_$][\w$]*)/.exec(SOLVE.slice(at, close + 1))?.[1];
  if (!param) throw new Error(`${name} takes nothing to draw`);
  return { body: block(SOLVE, SOLVE.indexOf("{", close)).slice(1, -1), param };
}

/** Every JSX text hole on the page, as the expression inside the braces. */
const HOLES = [...SOLVE.matchAll(/\{([^{}]*)\}\s*<\/(?:p|span)>/g)].map((m) => m[1].trim());

/**
 * The field channel: whatever function the hole printing `subject` calls. It
 * is the page's own, and it is lifted and run below.
 */
const FIELD_CALL = /\{\s*([A-Za-z_$][\w$]*)\(\s*subject\s*\)\s*\}/.exec(SOLVE);
if (!FIELD_CALL) throw new Error("the subject is no longer drawn by a call — is it printed raw again?");
const UNWRAP = FIELD_CALL[1];

/**
 * The hint channel. Since w48 the hint is read with the lines around each
 * line, by `replyLines`, so that a table is rows and a fenced block keeps its
 * indent: the hole calls `solveHintText` (lib/solve-hint-text.ts), and that
 * function is imported and run here, the way the solution's classifier is.
 */
const HINT_CALL = /\{\s*([A-Za-z_$][\w$]*)\(\s*hint\s*\)\s*\}/.exec(SOLVE);
if (!HINT_CALL) throw new Error("the hint is no longer drawn by a call — is it printed raw again?");
const HINT_UNWRAP = HINT_CALL[1];

/** The solution channel: whatever function the hole printing `solution` calls. */
const SOLUTION_CALL = /\{\s*([A-Za-z_$][\w$]*)\(\s*solution\b/.exec(SOLVE);
if (!SOLUTION_CALL) throw new Error("the worked solution is no longer drawn by a call");
const RENDERER = declared(SOLUTION_CALL[1]);

/**
 * What that renderer draws: the lines `replyLines` makes of its own argument,
 * under whatever name it gives one of them.
 */
const DRAWN = new RegExp(String.raw`\breplyLines\(\s*${RENDERER.param}\s*\)\s*\.map\(\s*\(\s*([A-Za-z_$][\w$]*)`).exec(RENDERER.body);
if (!DRAWN) throw new Error("the solution renderer no longer draws what replyLines returns");
const ONE_LINE = DRAWN[1];

/** The classifier both screens share, as written. */
const CLASSIFIER = withoutComments(src("lib/reply-lines.ts"));

const lifted = declared(UNWRAP);

test("both channels were lifted as code, not as text", () => {
  // `new Function` compiles JavaScript, so an annotation or a cast inside
  // either lift is a lift that throws — or worse, one that silently stops
  // being the thing the screen runs.
  assert.doesNotMatch(lifted.body, /:\s*[A-Za-z]/, "a type annotation the lift can't compile");
  assert.doesNotMatch(lifted.body, /\bas\s+[A-Za-z]/, "a cast the lift can't compile");
  assert.match(lifted.body, /\.split\("\\n"\)/, `${UNWRAP} stopped working a line at a time`);
  assert.match(CLASSIFIER, /\.split\("\\n"\)/, "the solution stopped being read a line at a time");
  // The renderer decides nothing about a line itself: no shape test, no rewrite.
  assert.doesNotMatch(RENDERER.body, /\.(?:startsWith|match|replace|split|test|exec)\(/, "the solution renderer reads a line's shape itself again");
});

/**
 * What the lifts may call: everything lib/markdown-inline.ts exports to a
 * renderer. Since w45 the page draws through `proseLine` (the unwrap, plus
 * backticks, a quote mark and the bold a particle sits against) and reads
 * headings and rules with the others.
 */
const INLINE = { stripEmphasis, proseLine, lineAsProse, headingOf, isRuleLine };
const INLINE_NAMES = Object.keys(INLINE);
const INLINE_FNS = Object.values(INLINE);

const unwrapFn = new Function(lifted.param, ...INLINE_NAMES, lifted.body) as (
  text: string,
  ...fns: typeof INLINE_FNS
) => string;
/** What the subject chip and the problem line put on screen for a model's field. */
const fieldChannel = (text: string) => unwrapFn(text, ...INLINE_FNS);
/** What the hint panel puts on screen for the model's hint. */
const hintChannel = solveHintText;
/** The channel a parsed field of this kind is drawn through. */
const channelOf = (kind: "subject" | "problem" | "hint") => (kind === "hint" ? hintChannel : fieldChannel);

/**
 * What the solution panel puts on screen for one line of the working: the
 * words of the one line `replyLines` makes of it, and nothing for a gap.
 */
const solutionChannel = (line: string) => {
  const drawn = replyLines(line);
  assert.equal(drawn.length, 1, `one line of working was drawn as ${drawn.length}: ${JSON.stringify(line)}`);
  const only = drawn[0];
  return only.kind === "space" ? "" : only.text;
};

/**
 * The renderer's own test for a fully bold line, found by asking every regex
 * literal in it which one recognises that shape rather than by restating it.
 */
const FULL_BOLD = (() => {
  for (const m of CLASSIFIER.matchAll(/\/((?:\\.|\[(?:\\.|[^\]\n])*\]|[^/\\\n])+)\/([gimsuy]*)/g)) {
    let re: RegExp;
    try {
      re = new RegExp(m[1], m[2]);
    } catch {
      continue;
    }
    if (re.test("**Recall** the **rule**") && !re.test("plain words")) return re;
  }
  throw new Error("the solution renderer no longer recognises a fully bold line");
})();

// ─────────────────────────────── the corpus ───────────────────────────────

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

/** Sentences a tutor writes, in the languages this app ships in. */
const SENTENCES = [
  "Think about which forces act along the incline",
  "You already wrote the formula you need",
  "ඔබට අවශ්‍ය සූත්‍රය දැනටමත් ලියා තිබේ",
  "まず単位をそろえてください",
  "Commence par isoler la variable",
  "Zerlege den Bruch, bevor du kürzt",
];

/** Asterisks that are arithmetic, and must reach the student untouched. */
const MATHS = [
  "3 * (x + 2) = 15",
  "Area = 1/2 * b * h",
  "2 ** 3 = 8",
  "5 * 10^3 kg",
  "4*3 and 2*x",
  "Δ*χ and ප*ව",
];

const SUBJECTS = ["Calculus", "Physics", "රසායන විද්‍යාව", "化学", "Biologie", "Mechanics"];

type Field = { kind: "subject" | "problem" | "hint"; raw: string };

/**
 * What each generated line promises the student, recorded by the generator
 * that built it and therefore owing nothing to the unwrapper under test.
 *
 * `maths` is the operator-bearing tail the line ends with, which has to reach
 * the screen character for character. `closed` says every marker the line's
 * shape opened, that shape also closed — so the only asterisks left on screen
 * are the ones `maths` brought. Both assertions below are counts and
 * substrings taken from the corpus's own construction; neither can be
 * satisfied by an unwrapper that agrees with itself.
 */
const PROMISE = new Map<string, { maths: string | null; closed: boolean }>();

const FIELDS: Field[] = (() => {
  const next = rng(20260820);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)];
  /**
   * One line as a model writes it.
   *
   * The decoration is chosen by position rather than by the die, so every
   * shape is present in known numbers and neighbouring lines in one hint carry
   * neighbouring shapes — which is what puts an unclosed opener on one line and
   * an unclosed closer on the next, the pair a whole-field unwrap would join
   * and a line-at-a-time one leaves alone. The words and the arithmetic are
   * still drawn, so no two lines in the corpus read alike.
   */
  const line = (shape: number, tag: number): string => {
    const words = `${pick(SENTENCES)} ${tag}`;
    const head =
      shape === 0 ? `**${words}**`
      : shape === 1 ? `*${words}*`
      : shape === 2 ? `***${words}***`
      : shape === 3 ? `**${words}`                              // cut off mid-marker
      : shape === 4 ? `${words}**`                              // and the other half
      : shape === 5 ? `**${pick(SENTENCES)} ${tag}b** and **${words}**`
      : shape === 6 ? words
      : `**${words}**`;
    // The two half-markers never get arithmetic appended: a `2 ** 3` on the
    // same line would close the run this line is meant to leave open.
    const open = shape === 3 || shape === 4;
    const maths = !open && (shape === 7 || next() < 0.4) ? pick(MATHS) : null;
    const whole = maths ? `${head}: ${maths}` : head;
    PROMISE.set(whole, { maths, closed: !open });
    return whole;
  };
  const label = (name: string, n: number) => {
    const r = n % 5;
    return r === 0 ? `**${name}:**` : r === 1 ? `## ${name}:` : r === 2 ? `- ${name}:` : `${name}:`;
  };
  // A hint's first line is the one that carries the HINT label, and
  // lib/solve-hint.ts eats the decoration around a label — so the shapes whose
  // whole point is a marker left open live on the continuation lines.
  const FIRST = [0, 1, 2, 5, 6, 7];
  const out: Field[] = [];
  for (let n = 0; n < 64; n++) {
    const extra = n % 4;
    const hintLines = Array.from({ length: 1 + extra }, (_, k) =>
      line(k === 0 ? FIRST[n % FIRST.length] : (n + k) % 8, n * 10 + k));
    const reply = [
      `${label("SUBJECT", n)} ${pick(SUBJECTS)} ${n}`,
      `${label("PROBLEM", n)} ${line((n + 5) % 8, n + 500)}`,
      `${label("HINT", n)} ${hintLines[0]}`,
      ...hintLines.slice(1),
    ].join("\n");
    const parsed = parseSolveHint(reply);
    if (parsed.subject) out.push({ kind: "subject", raw: parsed.subject });
    if (parsed.problem) out.push({ kind: "problem", raw: parsed.problem });
    out.push({ kind: "hint", raw: parsed.hint });
  }
  return out;
})();

/** Every line the two channels are asked about, from every field. */
const LINES = FIELDS.flatMap((f) => f.raw.split("\n"));

/** `stripEmphasis` over a whole field at once — what "a line at a time" is not. */
const wholeString = (text: string) => stripEmphasis(text);
/** The library, applied the way the app applies it. */
const perLine = (text: string) => text.split("\n").map((l) => stripEmphasis(l)).join("\n");

// ───────────────────── discrimination: what the corpus holds ─────────────────────

test("the corpus holds the shapes this file exists for", () => {
  assert.ok(FIELDS.length >= 60, `only ${FIELDS.length} fields came out of the parser`);

  // Every raw field is distinct, so an equality below cannot be satisfied by
  // two fields happening to carry the same words.
  const raws = FIELDS.map((f) => f.raw);
  assert.equal(new Set(raws).size, raws.length, "two fields in the corpus are the same string");

  const decorated = FIELDS.filter((f) => perLine(f.raw) !== f.raw);
  assert.ok(decorated.length >= 12, `only ${decorated.length} fields carry emphasis to unwrap`);

  const arithmetic = LINES.filter((l) => stripEmphasis(l).includes("*"));
  assert.ok(arithmetic.length >= 12, `only ${arithmetic.length} lines keep an asterisk of their own`);

  const multiline = FIELDS.filter((f) => f.raw.includes("\n"));
  assert.ok(multiline.length >= 8, `only ${multiline.length} fields arrived as more than one line`);

  // The shape that tells "a line at a time" from "the whole field at once": a
  // marker left open at the end of one line and another left open on a later
  // one are two truncations, not one pair.
  const spanning = FIELDS.filter((f) => wholeString(f.raw) !== perLine(f.raw));
  assert.ok(spanning.length >= 8, `only ${spanning.length} fields hold a marker pair across a line break`);

  // And the shape the solution renderer's heading branch got wrong.
  const bold = LINES.filter((l) => FULL_BOLD.test(l));
  assert.ok(bold.length >= 8, `only ${bold.length} lines are fully bold`);
  const misread = bold.filter((l) => FULL_BOLD.exec(l)![1] !== stripEmphasis(l));
  assert.ok(misread.length >= 6, `only ${misread.length} fully bold lines are misread by the inner group`);

  for (const kind of ["subject", "problem", "hint"] as const) {
    assert.ok(FIELDS.some((f) => f.kind === kind), `the parser never produced a ${kind}`);
  }
});

// ──────────────────────────────── the rule ────────────────────────────────

test("the two channels unwrap a model's line the same way", () => {
  for (const line of LINES) {
    assert.equal(
      hintChannel(line),
      solutionChannel(line),
      `the hint panel and the solution panel disagree about ${JSON.stringify(line)}`,
    );
    assert.equal(
      fieldChannel(line),
      solutionChannel(line),
      `the subject chip and the solution panel disagree about ${JSON.stringify(line)}`,
    );
  }
});

test("and what they draw is the app's unwrapper, a line at a time", () => {
  for (const f of FIELDS) {
    const drawn = channelOf(f.kind)(f.raw);
    assert.equal(drawn, perLine(f.raw), `the ${f.kind} is not drawn as the app unwraps it`);
    // Which is the same as saying: no marker pair is read across a line break,
    // and every asterisk that was not half of a pair is still there.
    assert.equal(
      drawn.split("\n").length,
      f.raw.split("\n").length,
      "a line went missing on the way to the screen",
    );
  }
});

const stars = (text: string) => (text.match(/\*/g) ?? []).length;

test("an operator reaches the student and a marker does not", () => {
  // The two assertions above compare the screen with `stripEmphasis`, so they
  // hold just as well when `stripEmphasis` is wrong. This one compares the
  // screen with what the generator wrote, which is the student's side of it:
  // the arithmetic it put on a line has to still be there, and the markers it
  // opened and closed have to be gone — every asterisk left on screen was one
  // the arithmetic brought.
  const intact = LINES.filter((l) => PROMISE.has(l));
  assert.ok(intact.length >= 40, `only ${intact.length} generated lines reached the corpus intact`);

  let carrying = 0;
  let balanced = 0;
  for (const raw of intact) {
    const { maths, closed } = PROMISE.get(raw)!;
    if (maths) carrying++;
    if (closed) balanced++;
    for (const [name, drawn] of [["hint", hintChannel(raw)], ["subject", fieldChannel(raw)], ["solution", solutionChannel(raw)]] as const) {
      if (maths) {
        assert.ok(
          drawn.includes(maths),
          `the ${name} panel changed the arithmetic in ${JSON.stringify(raw)} to ${JSON.stringify(drawn)}`,
        );
      }
      if (closed) {
        assert.equal(
          stars(drawn),
          maths ? stars(maths) : 0,
          `the ${name} panel left a marker on screen: ${JSON.stringify(raw)} → ${JSON.stringify(drawn)}`,
        );
      }
    }
  }
  assert.ok(carrying >= 10, `only ${carrying} intact lines carry arithmetic`);
  assert.ok(balanced >= 20, `only ${balanced} intact lines close every marker they open`);
});

test("every hole that draws the model's own words calls it", () => {
  const drawn = HOLES.filter((h) => /\b(hint|subject|problem)\b/.test(h));
  assert.ok(drawn.length >= 3, `only ${drawn.length} holes on /solve draw a model-written field`);
  for (const hole of drawn) {
    assert.match(
      hole,
      new RegExp(`^${/\bhint\b/.test(hole) ? HINT_UNWRAP : UNWRAP}\\(`),
      `/solve prints a model's own words without unwrapping them: {${hole}}`,
    );
  }
  // The hint's reader is the one this file imports and runs, not a namesake.
  assert.equal(HINT_UNWRAP, "solveHintText");
  assert.match(SOLVE, /import \{ solveHintText \} from "@\/lib\/solve-hint-text";/);
  assert.doesNotMatch(SOLVE, /function solveHintText\(/, "the page shadows the hint reader this test runs");
});

test("no line of the worked solution has its text decided by its shape", () => {
  const holes = [...RENDERER.body.matchAll(/\{([^{}]*)\}\s*<\/p>/g)].map((m) => m[1].trim());
  assert.ok(holes.length >= 5, `only ${holes.length} line shapes are drawn by the solution renderer`);
  for (const hole of holes) {
    assert.equal(
      hole,
      `${ONE_LINE}.text`,
      `a line of the worked solution is drawn as something other than what replyLines read: {${hole}}`,
    );
    // And it is handed the line, not what recognising the line captured. A
    // shape test's capture group is an artefact of the test — greedy here,
    // partial there — and the moment it reaches a hole the student is reading
    // the regex's opinion of their working rather than their working. Cleaning
    // the group does not save it: `**Recall** the **rule**` captures
    // `Recall** the **rule`, whose surviving markers are no longer a pair the
    // cleaner will touch.
    assert.doesNotMatch(
      hole,
      /\[\s*\d+\s*\]|\.groups\b/,
      `a line of the worked solution is drawn out of what its shape test captured: {${hole}}`,
    );
  }
  // The same two promises, where the words are now chosen: every `text` the
  // classifier hands a screen is the cleaner's, or the code block's own lines,
  // and none is a capture group.
  const texts = [...CLASSIFIER.matchAll(/\btext:\s*([^,}\n]+?)\s*[,}]/g)].map((m) => m[1].trim()).filter((t) => t !== "string");
  assert.ok(texts.length >= 4, `only ${texts.length} line shapes carry words out of the classifier`);
  // The bold line and the plain one share a `text` bound once, to the cleaner.
  assert.match(CLASSIFIER, /const text = proseLine\(line\);/, "a plain line's words are no longer the cleaner's");
  for (const t of texts) {
    assert.ok(t.startsWith("proseLine(") || t === "code.join(\"\\n\")", `the classifier hands a screen uncleaned words: text: ${t}`);
    assert.doesNotMatch(t, /\[\s*\d+\s*\]|\.groups\b/, `the classifier hands a screen a capture group: text: ${t}`);
  }
});

test("the corpus is what would have caught this, not the assertions", () => {
  // The hint panel as it stood: the field, printed. If this stops finding
  // markers, the corpus has stopped holding a decorated field and every
  // assertion above is passing on nothing.
  const shown = FIELDS.filter((f) => f.raw !== perLine(f.raw));
  assert.ok(shown.length >= 12, `only ${shown.length} fields would have reached the student decorated`);

  // And the heading branch as it stood: the group between the outer markers.
  const wrong = LINES.filter((l) => FULL_BOLD.test(l)).filter(
    (l) => FULL_BOLD.exec(l)![1] !== solutionChannel(l),
  );
  assert.ok(wrong.length >= 6, `only ${wrong.length} bold lines would have kept an inner marker`);
});
