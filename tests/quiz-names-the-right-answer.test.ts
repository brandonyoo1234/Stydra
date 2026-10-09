/**
 * The answer the quiz shows and doesn't say.
 *
 * Answer a quiz question wrong and the screen does two things at once: it marks
 * your option red with a ✗, and it turns the option that was right green and
 * puts a ✓ on it. The first of those is a verdict, and the verdict is spoken —
 * `tests/answer-announced.test.ts` put "Incorrect" into a live region for
 * exactly this reason, which is why both glyphs are `aria-hidden` today. The
 * second is not a verdict. It is the answer, and it was said nowhere at all: a
 * green border and a tick that reads out as "check mark", in a language nobody
 * wrote.
 *
 * So a student reading this screen with anything but their eyes was told they
 * were wrong and never told what right was.
 *
 * The explanation underneath is not a substitute, in three separate ways. It
 * only fires when the pack loaded (`if (isWrong && pack)`); it is a metered
 * model call that can fail or come back truncated; and a resumed run has none
 * by design — the answers come back out of storage, the paid explanation of
 * them does not. On a quiz picked back up mid-question there was nothing on the
 * screen naming the right answer in words, ever.
 *
 * The fix is the sentence the results list already uses for this same job,
 * `quiz.correctLabel` — "Correct: {answer}" — put in the live region as its own
 * paragraph next to the verdict. `role="status"` is atomic, so the two are read
 * as one; two dictionary sentences concatenated would be a sentence no
 * translator wrote.
 *
 * The rule, and the reason this is not four examples:
 *
 *   Over every question and every answer a student can give it, the option the
 *   screen marks as the right one and the option it names in words are the same
 *   option — and it names one exactly when it has marked one the student didn't
 *   pick.
 *
 * Both halves are lifted out of the page rather than restated. The colour and
 * glyph decisions come from the source of the options map, compiled and run;
 * the spoken sentences come from the source of the `sr-only` paragraphs, with a
 * `t` that records what it was asked for. What the corpus drives is the
 * screen's own code.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import { proseLinesOf } from "../lib/model-prose";

const QUIZ = withoutComments(src("app/quiz/[id]/page.tsx"));

// ───────────────────────── what the screen draws ─────────────────────────

/**
 * The body of the options map, up to the JSX it returns.
 *
 * `new Function` compiles JavaScript, and three of these locals carry a `:
 * string` annotation, so the annotations come off — narrowly, on a declaration,
 * and then checked for. A page that grows a fourth in some shape this doesn't
 * match fails here rather than lifting a smaller block and passing.
 */
const STYLE_SRC = (() => {
  const from = QUIZ.indexOf("const isSelected = selected === i;");
  if (from < 0) throw new Error("couldn't find the quiz options map");
  const to = QUIZ.indexOf("return (", from);
  return QUIZ.slice(from, to).replace(/(\b(?:let|const) [A-Za-z]+): string /g, "$1 ");
})();

test("the options map was lifted whole", () => {
  assert.doesNotMatch(STYLE_SRC, /:\s*[A-Za-z]/, "a type annotation the lift doesn't know how to strip");
  for (const name of ["borderColor", "bgColor", "showResult", "isCorrect", "isSelected"]) {
    assert.ok(STYLE_SRC.includes(name), `the options map no longer computes ${name}`);
  }
});

type Q = { question: string; options: string[]; correct: number };
type Look = { borderColor: string; bgColor: string; showResult: boolean; isCorrect: boolean; isSelected: boolean };

/** Fake tokens, distinguishable from each other and from a hex colour. */
const S = { border: "TOKEN_border", surface: "TOKEN_surface", text: "TOKEN_text", primary: "TOKEN_primary", muted: "TOKEN_muted", accent: "TOKEN_accent", primaryDark: "TOKEN_primaryDark" };

const lookOf = new Function(
  "selected", "i", "questions", "current", "S",
  `${STYLE_SRC} return { borderColor, bgColor, showResult, isCorrect, isSelected };`,
) as (selected: number | null, i: number, questions: Q[], current: number, s: typeof S) => Look;

/**
 * The `{guard && <span aria-hidden>✓</span>}` marks, as compiled guards.
 *
 * The mark has two spellings — the literal glyph in a hidden span, and the
 * drawn `<Icon name="check">` / `<Icon name="x">` — and the rule is about the
 * mark, not the spelling, so both are lifted and the icon names normalise to
 * the glyph they replaced.
 */
const GLYPHS = (() => {
  const out: { glyph: string; on: (showResult: boolean, isCorrect: boolean, isSelected: boolean) => boolean }[] = [];
  const lift = (guard: string, glyph: string) =>
    out.push({
      glyph,
      on: new Function("showResult", "isCorrect", "isSelected", `return !!(${guard});`) as (a: boolean, b: boolean, c: boolean) => boolean,
    });
  for (const m of QUIZ.matchAll(/\{([^\n{}]*?) && <span className="[^"]*" aria-hidden>([✓✗])<\/span>\}/g)) {
    lift(m[1], m[2]);
  }
  for (const m of QUIZ.matchAll(/\{([^\n{}]*?) && <Icon name="(check|x)"[^\n>]*\/>\}/g)) {
    lift(m[1], m[2] === "check" ? "✓" : "✗");
  }
  return out;
})();

/** Which options carry a given glyph, for one question and one answer. */
function marked(glyph: string, q: Q, chosen: number | null): number[] {
  const out: number[] = [];
  for (let i = 0; i < q.options.length; i++) {
    const look = lookOf(chosen, i, [q], 0, S);
    if (GLYPHS.some((g) => g.glyph === glyph && g.on(look.showResult, look.isCorrect, look.isSelected))) out.push(i);
  }
  return out;
}

/** Which options are drawn in the "this one is right" colour. */
function tinted(q: Q, chosen: number | null): number[] {
  const out: number[] = [];
  for (let i = 0; i < q.options.length; i++) {
    const look = lookOf(chosen, i, [q], 0, S);
    if (look.showResult && look.borderColor === S.primary) out.push(i);
  }
  return out;
}

// ───────────────────────── what the screen says ─────────────────────────

type Said = { key: string; answer?: string };

/**
 * The guarded `sr-only` paragraphs of the question view, lifted and compiled.
 *
 * A guard here is one line and holds no braces; the sentence inside can hold
 * several (`{ answer: … }`), so that one is taken by brace matching rather
 * than by a regex that would stop at the first `}` it met.
 */
const SPOKEN = (() => {
  const out: { at: number; guard: string; on: (chosen: number | null, questions: Q[], current: number) => boolean; say: (chosen: number | null, questions: Q[], current: number, t: unknown, plain: unknown) => Said }[] = [];
  for (const m of QUIZ.matchAll(/\{([^\n{}]*?) && \(\s*<p className="sr-only">/g)) {
    const open = QUIZ.indexOf("{", m.index + m[0].length);
    const expr = block(QUIZ, open).slice(1, -1);
    out.push({
      at: m.index,
      guard: m[1],
      on: new Function("selected", "questions", "current", `return !!(${m[1]});`) as (a: number | null, b: Q[], c: number) => boolean,
      say: new Function("selected", "questions", "current", "t", "plainAnswer", `return (${expr});`) as (a: number | null, b: Q[], c: number, t: unknown, plain: unknown) => Said,
    });
  }
  return out;
})();

/**
 * The page's own `plainAnswer`, lifted like the rest: the option goes into the
 * sentence as its words, without the model's "**" and "\(", and which option
 * it is must survive that.
 */
const PLAIN_ANSWER = (() => {
  const m = /function plainAnswer\(option: unknown\): string (\{[^}]*\})/.exec(QUIZ);
  assert.ok(m, "the quiz no longer cleans the option it puts in a sentence");
  return new Function("proseLinesOf", `return function plainAnswer(option) ${m[1]};`)(proseLinesOf) as (option: unknown) => string;
})();

/** Everything the live region holds, for one question and one answer. */
function spoken(q: Q, chosen: number | null): Said[] {
  const t = (key: string, vars?: { answer?: string }) => ({ key, answer: vars?.answer });
  return SPOKEN.filter((s) => s.on(chosen, [q], 0)).map((s) => s.say(chosen, [q], 0, t, PLAIN_ANSWER));
}

// ──────────────────────────────── the corpus ────────────────────────────────

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

const WORDS = ["Kepler", "Halley", "Brahe", "Cassini", "mitochondria", "ribosome", "1815", "1914", "entropy", "enthalpy", "iambic", "trochaic", "Lima", "Quito", "λ", "μ", "ㄱ", "आ", "の", "西"];

/** Questions whose four options are all different, so naming one is a claim. */
const QUESTIONS: Q[] = (() => {
  const next = rng(20260818);
  const out: Q[] = [];
  for (let n = 0; n < 64; n++) {
    const options: string[] = [];
    while (options.length < 4) {
      const w = `${WORDS[Math.floor(next() * WORDS.length)]}-${Math.floor(next() * 100000)}`;
      if (!options.includes(w)) options.push(w);
    }
    out.push({ question: `q${n}`, options, correct: Math.floor(next() * 4) });
  }
  return out;
})();

/** Every question against every answer a student can give it, and none. */
const READINGS: { q: Q; chosen: number | null }[] = QUESTIONS.flatMap((q) =>
  ([null, 0, 1, 2, 3] as (number | null)[]).map((chosen) => ({ q, chosen })),
);

const show = (r: { q: Q; chosen: number | null }) =>
  `correct=${r.q.correct}, chosen=${r.chosen === null ? "none" : r.chosen}`;

// ───────────────────────────────── the lift ─────────────────────────────────

test("both of the screen's channels were lifted from it", () => {
  assert.deepEqual(GLYPHS.map((g) => g.glyph).sort(), ["✓", "✗"], "the option marks are gone from the question view");
  assert.equal(SPOKEN.length, 2, `lifted ${SPOKEN.length} spoken claims from the question view`);
  const keys = new Set(SPOKEN.flatMap((s) => [...s.say.toString().matchAll(/t\("([^"]+)"/g)].map((m) => m[1])));
  assert.deepEqual(
    [...keys].sort(),
    ["quiz.answerCorrect", "quiz.answerWrong", "quiz.correctLabel"],
    "the question view no longer says all three of the things it draws",
  );
});

test("everything spoken is inside the region that speaks", () => {
  // A `sr-only` paragraph outside the live region is read only by somebody who
  // happens to walk over it, which is not the same as being told.
  const region = QUIZ.indexOf('<div role="status" aria-live="polite">');
  // Located by the handler it calls, not by the props that happen to precede
  // it: a `ref=` added to hand focus on is not the region moving.
  const next = QUIZ.search(/<button [^>]*onClick=\{handleNext\}/);
  assert.ok(region > 0 && next > region, "the live region or the Next button has moved");
  for (const s of SPOKEN) {
    assert.ok(s.at > region && s.at < next, `the claim under \`${s.guard}\` sits outside the live region`);
  }
});

// ────────────────────────────────── the rule ─────────────────────────────────

test("the option marked right and the option named right are the same option", () => {
  for (const r of READINGS) {
    if (r.chosen === null) continue;
    const ticked = marked("✓", r.q, r.chosen);
    assert.deepEqual(ticked, [r.q.correct], `the tick is on ${ticked} rather than the answer (${show(r)})`);
    assert.deepEqual(tinted(r.q, r.chosen), [r.q.correct], `the right-answer colour is on the wrong option (${show(r)})`);

    const named = spoken(r.q, r.chosen).filter((s) => s.answer !== undefined);
    if (r.chosen === r.q.correct) {
      assert.equal(named.length, 0, `the screen corrects an answer that was right (${show(r)})`);
      continue;
    }
    assert.equal(named.length, 1, `a wrong answer is told the right one ${named.length} times (${show(r)})`);
    assert.equal(
      named[0].answer,
      r.q.options[r.q.correct],
      `the screen names an option other than the one it marked (${show(r)})`,
    );
  }
});

test("a question not yet answered is neither marked nor spoken", () => {
  for (const r of READINGS) {
    if (r.chosen !== null) continue;
    assert.deepEqual(marked("✓", r.q, null), [], `the answer is given away before it is asked for (${show(r)})`);
    assert.deepEqual(marked("✗", r.q, null), []);
    assert.deepEqual(spoken(r.q, null), [], "the live region is full before there is anything to say");
  }
});

test("the verdict still matches the answer that was given", () => {
  for (const r of READINGS) {
    if (r.chosen === null) continue;
    const keys = spoken(r.q, r.chosen).map((s) => s.key);
    const right = r.chosen === r.q.correct;
    assert.ok(keys.includes(right ? "quiz.answerCorrect" : "quiz.answerWrong"), `the verdict is wrong (${show(r)})`);
    assert.ok(!keys.includes(right ? "quiz.answerWrong" : "quiz.answerCorrect"), `both verdicts at once (${show(r)})`);
    // And the ✗ is on the student's own option, only when they missed.
    assert.deepEqual(marked("✗", r.q, r.chosen), right ? [] : [r.chosen], `the cross is misplaced (${show(r)})`);
  }
});

// ──────────────────────── and the corpus means something ────────────────────

test("the corpus can tell the right option from any other option", () => {
  const counts = [0, 0, 0, 0];
  let right = 0;
  let wrong = 0;
  for (const q of QUESTIONS) {
    counts[q.correct]++;
    assert.equal(new Set(q.options).size, 4, `a question with a repeated option: ${q.options.join(", ")}`);
  }
  for (const r of READINGS) {
    if (r.chosen === null) continue;
    if (r.chosen === r.q.correct) right++;
    else wrong++;
  }
  for (let i = 0; i < 4; i++) assert.ok(counts[i] >= 8, `only ${counts[i]} questions have their answer at index ${i}`);
  assert.ok(right >= 40 && wrong >= 120, `${right} right and ${wrong} wrong readings`);
  // Every option text in the corpus is unique, so "named the right one" cannot
  // be satisfied by naming a different option that happens to read the same.
  const all = QUESTIONS.flatMap((q) => q.options);
  assert.equal(new Set(all).size, all.length, "two options in the corpus read the same");
});

test("the sentence that carries the answer has somewhere to put it, in every language", () => {
  for (const loc of LOCALES) {
    const m = /\n {4}correctLabel: "([^"]+)",/.exec(src(`lib/i18n/dictionaries/${loc}.ts`));
    assert.ok(m, `${loc} has no quiz.correctLabel`);
    assert.match(m[1], /\{answer\}/, `${loc}'s correctLabel names no answer`);
  }
});
