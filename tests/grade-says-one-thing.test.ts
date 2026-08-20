/**
 * "Correct ✓" and "Couldn't grade that", one under the other, about one answer.
 *
 * Recall mode sends a typed-from-memory answer to /api/grade and gets back two
 * things: a verdict, and a sentence. They do not arrive together. The verdict
 * is the part the route insists on — lib/grade-answer.ts returns `null` rather
 * than invent one — while the sentence is a courtesy the model may simply not
 * write. `readGrade` says so in as many words: a grade with no words is a grade
 * with no words, `{ verdict: "correct", feedback: "" }`, and it is also what the
 * route produces when the model writes its sentence as an object, which is
 * dropped rather than handed to React.
 *
 * The screen filled that gap with its own sentence — `pack.gradeFailed`,
 * "Couldn't grade that — compare with the model answer below." — because the
 * same gap is what an ungraded answer looks like from the outside. But the two
 * are not the same thing, and the difference is exactly the thing the screen is
 * about to spend: a verdict is tallied into the session and written into the
 * card's spaced-repetition schedule. So a terse grader produced a panel that
 * said the answer was correct, counted it as correct, rescheduled the card as
 * `easy` to prove it — and printed "Couldn't grade that" between the badge and
 * the model answer. With a verdict on screen the self-grade buttons are gone as
 * well, so the student could not answer the sentence that was asking them to.
 *
 * THE RULE, and the reason this is not four fixtures:
 *
 *   A sentence the screen wrote is a claim about the grading, and the screen may
 *   only make it where there is no grade. Over every answer /api/grade can send,
 *   the words shown beside a verdict are the words that answer carried, or none
 *   at all — never a sentence the screen supplied. And an answer with no verdict
 *   is never left wordless, because that is the case the sentence exists for.
 *
 * Both halves are run rather than restated. The corpus is built by generating
 * model replies and putting them through the real `readGrade`, so the route
 * answers under test are the ones the route actually produces; the screen's
 * side is the `if (r.ok)` branch of `runCheck`, lifted out of the page and
 * compiled, with a `t` that stains whatever it is asked for so a screen-written
 * sentence is recognisable wherever it ends up.
 *
 * Out of scope on purpose: the self-grade buttons carry `result.feedback`
 * forward when the student grades their own answer, so the ungraded sentence
 * does sit under a badge there. That verdict is the student's, not the route's,
 * and the sentence is the record of why they were asked for it —
 * tests/recall-ungraded.test.ts pins that path.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { readGrade, VERDICTS, type Grade } from "../lib/grade-answer";
import { apiTextOr } from "../lib/api-response";
import { block, guardsAt, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
const ROUTE = withoutComments(src("app/api/grade/route.ts"));

// ───────────────────────── what the route can send ─────────────────────────

/**
 * The body the route sends when `readGrade` found no grade, read out of the
 * route rather than restated — it is one half of the corpus, and a route that
 * started sending a fourth word here would otherwise never reach this file.
 */
const SELF_CHECK = (() => {
  const m = /function selfCheck\(\) \{\s*return NextResponse\.json\((\{[\s\S]*?\})\);/.exec(ROUTE);
  if (!m) throw new Error("couldn't find the route's no-grade answer");
  return new Function(`return (${m[1]});`)() as { verdict: unknown; feedback: unknown };
})();

test("the route's no-grade answer is a null verdict and no words", () => {
  assert.deepEqual(SELF_CHECK, { verdict: null, feedback: "" });
  // The other exit. Whatever `readGrade` returns is sent through unchanged, so
  // the corpus below can be built from `readGrade` alone.
  assert.match(ROUTE, /return NextResponse\.json\(grade\);/,
    "the grading route no longer sends the grade it read");
});

/** A Messages response carrying `blocks` worth of prose. */
function answer(text: string, withThinking: boolean): unknown {
  const content: unknown[] = withThinking
    ? [{ type: "thinking", thinking: "Weighing what they actually captured…" }, { type: "text", text }]
    : [{ type: "text", text }];
  return { id: "msg_01", type: "message", role: "assistant", content, stop_reason: "end_turn" };
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

/** Sentences a grader writes, and the shapes it writes instead of one. */
const SENTENCES = [
  "You named the mechanism — light, not soil. That's the whole idea.",
  "Close: the mitochondrion makes the ATP, the ribosome makes the protein.",
  "ඔබ මූලික අදහස ගත්තා — දැන් ඒක වචන දෙකකින් කියන්න.",
  "正解です。反応が吸熱であることまで書けています。",
  "Il te manque la constante d'intégration.",
];

/** Feedback fields that carry no words the screen can print. */
const WORDLESS: unknown[] = ["", "   ", "\n\t ", null, undefined, { text: "it was close" }, ["nearly"], true];

type Case = {
  /** What the route sent, as the browser reads it back off the wire. */
  body: { verdict: unknown; feedback: unknown };
  /** Whether the route found a grade at all. */
  graded: boolean;
};

/**
 * The corpus: model replies, put through the real reader, kept as route answers.
 *
 * Every axis that decides which of the two shapes comes out is varied — the
 * verdict word (three real ones, and words we made a meaning for), the feedback
 * field (prose, and eight ways of holding no prose), the wrapping a model puts
 * round JSON, and whether a thinking block sits in front of it.
 */
const CASES: Case[] = (() => {
  const next = rng(20260819);
  const out: Case[] = [];
  const words = [...VERDICTS, "almost", "Correct", "partially correct", "", "true", "correcto"];
  const wrap = [
    (j: string) => j,
    (j: string) => "```json\n" + j + "\n```",
    (j: string) => `Here's my assessment:\n\n${j}`,
    (j: string) => `${j}\n\nHope that helps!`,
  ];
  for (let n = 0; n < 96; n++) {
    const word = words[Math.floor(next() * words.length)];
    const wordless = next() < 0.5;
    const feedback = wordless
      ? WORDLESS[Math.floor(next() * WORDLESS.length)]
      : SENTENCES[Math.floor(next() * SENTENCES.length)];
    // `undefined` has to be absent rather than present-and-undefined, which is
    // what JSON.stringify does with it anyway — the model omitting the field.
    const payload: Record<string, unknown> = { verdict: word };
    if (feedback !== undefined) payload.feedback = feedback;
    const text = wrap[Math.floor(next() * wrap.length)](JSON.stringify(payload));
    const grade: Grade = readGrade(answer(text, next() < 0.4));
    out.push({ body: grade ?? SELF_CHECK, graded: grade !== null });
  }
  // Two shapes a generator can't reach through JSON.stringify: a reply that is
  // prose all the way down, and one cut off mid-object. Both are `null` grades,
  // and both are what a student on a bad connection actually meets.
  for (const text of ["The student has the right idea about entropy.", '{"verdict":"partial","feedb']) {
    const grade = readGrade(answer(text, false));
    out.push({ body: grade ?? SELF_CHECK, graded: grade !== null });
  }
  return out;
})();

// ───────────────────── discrimination: what the corpus holds ─────────────────────

const withVerdict = CASES.filter((c) => c.graded);
const wordlessGrades = withVerdict.filter((c) => !apiTextOr(c.body.feedback, "").trim());
const wordedGrades = withVerdict.filter((c) => apiTextOr(c.body.feedback, "").trim());
const ungraded = CASES.filter((c) => !c.graded);

test("the corpus holds the shape this file exists for", () => {
  // A grade with no words is not a hypothetical: it is what the route sends
  // whenever the model wrote the verdict and skipped the sentence, or wrote the
  // sentence as an object. Without these cases every assertion below passes on
  // a screen that still contradicts itself.
  assert.ok(wordlessGrades.length >= 8, `only ${wordlessGrades.length} graded answers came back wordless`);
  assert.ok(wordedGrades.length >= 8, `only ${wordedGrades.length} graded answers carried words`);
  assert.ok(ungraded.length >= 8, `only ${ungraded.length} replies failed to produce a grade`);
  for (const v of VERDICTS) {
    assert.ok(withVerdict.some((c) => c.body.verdict === v), `no answer in the corpus is graded "${v}"`);
  }
  // Every graded body's verdict is one of the three and nothing else, which is
  // the premise the screen's `VERDICTS.find` is allowed to lean on.
  for (const c of withVerdict) {
    assert.ok(VERDICTS.includes(c.body.verdict as (typeof VERDICTS)[number]),
      `the route sent a verdict outside the three: ${JSON.stringify(c.body.verdict)}`);
  }
});

// ───────────────────────── what the screen makes of it ─────────────────────────

/**
 * The `if (r.ok)` arm of `runCheck`, lifted whole and compiled.
 *
 * Taken by brace matching from the read it follows, so a branch that grows a
 * third statement is carried along rather than silently left out of the test.
 */
const OK_BRANCH = (() => {
  const at = PACK.indexOf("const r = await readApi<{ verdict?: string | null; feedback?: string }>(res);");
  if (at < 0) throw new Error("couldn't find recall mode's read of the grading answer");
  const guard = PACK.indexOf("if (r.ok) {", at);
  if (guard < 0) throw new Error("the grading answer is no longer branched on r.ok");
  return block(PACK, PACK.indexOf("{", guard)).slice(1, -1);
})();

test("the branch that reads a grade was lifted whole", () => {
  assert.ok(/\bverdict = /.test(OK_BRANCH), "the lifted branch no longer decides a verdict");
  assert.ok(/\bfeedback = /.test(OK_BRANCH), "the lifted branch no longer decides the words");
  // `new Function` compiles JavaScript. A declaration with a type on it would
  // be a lift that throws rather than one that tests anything, and an `as` cast
  // the same — so neither may appear without this file being taught about it.
  assert.doesNotMatch(OK_BRANCH, /\b(?:let|const|var)\s+\w+\s*:/, "a type annotation the lift can't compile");
  assert.doesNotMatch(OK_BRANCH, /\bas\s+[A-Za-z]/, "a cast the lift can't compile");
});

/**
 * A `t` that stains what it returns.
 *
 * The rule is about provenance, not about wording: it does not matter which
 * sentence the screen reached for, only that the screen is the one who wrote
 * it. So every dictionary lookup comes back marked, and a mark that survives
 * into the feedback is a screen-authored sentence on screen.
 */
const MARK = "\u0001screen-wrote\u0001";
const stained = (key: string) => `${MARK}${key}${MARK}`;

type Shown = { verdict: unknown; feedback: string };

const shownFor = new Function(
  "r", "VERDICTS", "apiTextOr", "t",
  `let verdict = null;\nlet feedback = "";\n${OK_BRANCH}\nreturn { verdict, feedback };`,
) as (
  r: { ok: true; data: { verdict: unknown; feedback: unknown } },
  v: typeof VERDICTS,
  f: typeof apiTextOr,
  t: typeof stained,
) => Shown;

const show = (c: Case): Shown => shownFor({ ok: true, data: c.body }, VERDICTS, apiTextOr, stained);

// ──────────────────────────────── the rule ────────────────────────────────

test("no sentence the screen wrote is shown beside a verdict", () => {
  for (const c of CASES) {
    const shown = show(c);
    if (shown.verdict === null) continue;
    assert.ok(
      !shown.feedback.includes(MARK),
      `a graded answer (${JSON.stringify(c.body)}) is shown with a sentence the screen wrote: ${JSON.stringify(shown.feedback)}`,
    );
  }
});

test("the words shown beside a verdict are the words the answer carried", () => {
  for (const c of CASES) {
    const shown = show(c);
    if (shown.verdict === null) continue;
    const carried = typeof c.body.feedback === "string" && c.body.feedback.trim() ? c.body.feedback : "";
    assert.equal(shown.feedback, carried,
      `the screen changed the grader's words for ${JSON.stringify(c.body)}`);
  }
});

test("an answer nobody graded is never left wordless", () => {
  // The other half of the rule, and the reason the sentence exists at all: with
  // no verdict the panel has no badge, so a blank one would be a coloured box
  // holding the model answer and no account of why.
  for (const c of CASES) {
    const shown = show(c);
    if (shown.verdict !== null) continue;
    assert.ok(shown.feedback.trim().length > 0,
      `an ungraded answer (${JSON.stringify(c.body)}) is shown with nothing to read`);
    assert.ok(shown.feedback.includes(MARK),
      "the ungraded sentence stopped coming out of the dictionary");
  }
});

test("the verdict on screen is the verdict the route sent", () => {
  for (const c of CASES) {
    const shown = show(c);
    assert.equal(shown.verdict, c.graded ? c.body.verdict : null,
      `the screen read a different verdict out of ${JSON.stringify(c.body)}`);
  }
});

test("the corpus is what would have caught this, not the assertions", () => {
  // The line as it stood: the same read, with the screen's sentence as an
  // unconditional fallback. If this passes the rule above, the corpus has
  // stopped holding a graded answer with no words and the whole file is
  // measuring nothing.
  const before = new Function(
    "r", "VERDICTS", "apiTextOr", "t",
    `let verdict = null;\nlet feedback = "";
     verdict = VERDICTS.find((v) => v === r.data.verdict) ?? null;
     feedback = apiTextOr(r.data.feedback, t("pack.gradeFailed"));
     return { verdict, feedback };`,
  ) as typeof shownFor;
  const contradicted = CASES.filter((c) => {
    const shown = before({ ok: true, data: c.body }, VERDICTS, apiTextOr, stained);
    return shown.verdict !== null && shown.feedback.includes(MARK);
  });
  assert.ok(contradicted.length >= 8,
    `only ${contradicted.length} cases put a screen-written sentence under a badge`);
});

// ─────────────────────── and the panel that draws it ───────────────────────

test("a grade with no sentence draws no paragraph", () => {
  // An empty paragraph under a badge is a margin and nothing else, and with a
  // terse grader it is now a shape the panel can genuinely be asked to draw.
  // Named as the rule and not as the line: the class list and the colour on
  // that paragraph belong to whoever styles this screen next.
  const prints = [...PACK.matchAll(/<p\b[^>]*>\{result\.feedback\}<\/p>/g)];
  assert.equal(prints.length, 1, `${prints.length} paragraphs print the grader's sentence`);
  const guards = guardsAt(PACK, prints[0].index);
  assert.ok(
    guards.some((g) => /result\.feedback\s*&&/.test(g)),
    `the feedback paragraph is drawn whether or not there is a sentence in it: ${JSON.stringify(guards)}`,
  );
});

test("the sentence the screen owns is still the one it reaches for elsewhere", () => {
  // Three failures never reach the route at all — a transport error, a refusal,
  // a timeout — and all three are the ungraded case seen from the browser. They
  // keep the same sentence; it is only the graded branch that had to stop
  // borrowing it.
  const uses = [...PACK.matchAll(/"pack\.gradeFailed"/g)];
  assert.ok(uses.length >= 3, `only ${uses.length} places still name the ungraded sentence`);
  assert.match(PACK, /feedback = apiErrorMessage\(r, t, "pack\.gradeFailed"\);/,
    "a refused grading request stopped saying why");
  assert.match(PACK, /feedback = userMessage\(err, t\("pack\.gradeFailed"\)\);/,
    "a grading request that threw stopped saying why");
});
