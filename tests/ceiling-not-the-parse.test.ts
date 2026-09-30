/**
 * Blaming the parse for a ceiling.
 *
 * Three of this app's routes ask the model for a structure rather than prose —
 * a pack, an article, a quiz — and every one of them reads the answer the same
 * way: strip the fences, `JSON.parse`, coerce. What that reading cannot see is
 * why it failed. A model that answered in prose instead of JSON and a model
 * that was cut off at `max_tokens` mid-object arrive at the same `catch` with
 * the same throw, because the structure is one object and half of one object is
 * not JSON either way.
 *
 * Only `stop_reason` tells them apart, and /api/quiz never asked. So a quiz
 * whose ten questions didn't fit came back as `ai_empty` — "The AI came back
 * empty. Try that once more — it usually works on a second go." Two false
 * things in one sentence: the AI had written eight of the ten questions, and
 * trying once more is the one thing that cannot help, since the same deck
 * against the same ceiling is cut in the same place every time. The student
 * presses Generate, waits, reads the same sentence, and is never told the only
 * thing that would have worked — use a smaller deck.
 *
 * Two rules, both read off the tree rather than listed here:
 *
 *   1. A reading that names why it failed has asked whether the model ran out
 *      of room. A reading that names nothing needn't — lib/grade-answer answers
 *      `null` for every unusable grade and the recall screen asks the student,
 *      so there is no sentence there for the ceiling to be wrong inside of.
 *   2. The name it gives the ceiling is the ceiling's own. A branch that knows
 *      the model ran out of room and then reports what it reports for a model
 *      that answered badly has read `stop_reason` and thrown the answer away.
 *
 * Derived because the list is what rots: the fourth structured route, written
 * next year by someone who never saw this file, is the one the rules are for.
 * The reading itself is tested below against the shapes a real cut-off quiz
 * ends in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { readQuizAnswer } from "../lib/quiz-answer";
import { apiErrorMessage } from "../lib/api-response";
import { block, blockEnd, skipString, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── The tree ───────────────────────────────────────────────────────────────

/**
 * Every file that turns a model's reply into a structure, comment-free.
 *
 * Both halves are needed to be one: `proseText` is how a file gets at what the
 * model wrote, and `parseModelJson` is what it does to it — or a bare
 * `JSON.parse`, which is what every one of them called before that existed.
 * lib/model-json declares both of the first two and drops out, which is right —
 * it is the thing being called, not a caller.
 */
function structuredReadings(): [string, string][] {
  return sources()
    .map(([rel, raw]) => [rel, withoutComments(raw)] as [string, string])
    .filter(([, code]) => !/function parseModelJson\(/.test(code))
    .filter(([, code]) => /proseText\(/.test(code) && /(?:JSON\.parse|parseModelJson)\(/.test(code));
}

/**
 * Does this file tell anyone why the answer was no good?
 *
 * A `code:` is an error response with a sentence behind it; a `reason:` is a
 * named failure a caller turns into one. A reading with neither hands back
 * `null` and has made no claim about anything, which is lib/grade-answer's
 * whole design — see its docblock. The two helpers are named too, because a
 * route whose only failure is `aiEmptyResponse("x")` carries its code inside
 * lib/ai-error rather than in its own text.
 */
function namesTheCause(code: string): boolean {
  return /code:\s*"|reason:\s*"|aiEmptyResponse\(|aiUpstreamFailure\(/.test(code);
}

test("a reading that names why it failed has asked whether the model ran out of room", () => {
  const readings = structuredReadings();
  // A walker that finds nothing passes every rule stated over it.
  assert.ok(readings.length >= 3, `only ${readings.length} structured readings found`);
  for (const [rel, code] of readings) {
    if (!namesTheCause(code)) continue;
    assert.match(
      code,
      /hitCeiling\(/,
      `${rel}: parses a model's answer and says why when it can't, without ever asking whether the model ran out of room — so a cut-off answer is reported as a bad one`,
    );
  }
});

/**
 * The branches that know the model ran out of room.
 *
 * Two spellings, because the knowledge travels: `hitCeiling(…)` is where it is
 * read off the API, and `=== "truncated"` is where a reader's answer for it is
 * acted on a file later. `function hitCeiling(` is the declaration in
 * lib/model-json, which knows nothing about anybody's ceiling.
 */
const CEILING_BRANCH = /(?<!function )hitCeiling\([^()]*\)|=== "truncated"/g;

/**
 * What the branch beginning at `at` does — its `{…}` block, or the single
 * statement it runs.
 *
 * `at` is just past the test, so the first unbalanced `)` is the one closing
 * the `if` around it. A ceiling read somewhere other than an `if` head — the
 * `truncated:` field of `readProse` is the one — has no such paren, and ends at
 * its own statement's semicolon instead.
 */
function branchAt(code: string, at: number): string {
  for (let i = at; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "(") { i = code.indexOf(")", i); continue; }
    if (c === ";" || c === "}") return code.slice(at, i + 1);
    if (c !== ")") continue;
    let j = i + 1;
    while (j < code.length && /\s/.test(code[j])) j++;
    if (code[j] === "{") return block(code, j);
    const end = code.indexOf(";", j);
    return code.slice(j, end === -1 ? code.length : end + 1);
  }
  return code.slice(at);
}

/** The failure names a stretch of code hands out, in the order it hands them. */
function causesIn(code: string): string[] {
  // The trailing `,` or `}` is what tells a name being *given* from a name
  // being *declared*: a union writes `reason: "truncated" | "unusable"`, and a
  // type that listed the same word as a return would answer for it here.
  return [...code.matchAll(/(?:code|reason):\s*"([a-z_]+)"\s*[,}]/g)].map((m) => m[1]);
}

test("the name a branch gives the ceiling is the ceiling's own", () => {
  let named = 0;
  for (const [rel, code] of sources().map(([r, raw]) => [r, withoutComments(raw)] as [string, string])) {
    for (const m of code.matchAll(CEILING_BRANCH)) {
      const branch = branchAt(code, m.index + m[0].length);
      const causes = causesIn(branch);
      // A branch that only sets a flag — lib/sse-relay's `ceiling` — names
      // nothing here and answers for nothing here.
      if (causes.length === 0) continue;
      assert.equal(causes.length, 1, `${rel}: the ceiling branch names ${causes.length} causes: ${causes}`);
      named++;
      const elsewhere = causesIn(code.slice(0, m.index)).concat(
        causesIn(code.slice(m.index + m[0].length + branch.length)),
      );
      assert.ok(
        !elsewhere.includes(causes[0]),
        `${rel}: reports "${causes[0]}" for the model running out of room and for something else too, so reading stop_reason changed nothing the student sees`,
      );
    }
  }
  assert.ok(named >= 4, `only ${named} branches name the ceiling`);
});

// ── The reading ────────────────────────────────────────────────────────────

/** A question the coercer accepts. */
const Q = (n: number) => ({
  question: `Q${n}: which best explains the Calvin cycle?`,
  options: ["It fixes carbon", "It splits water", "It makes ATP only", "It is a membrane"],
  correct: 0,
});

const TEN = { questions: Array.from({ length: 10 }, (_, i) => Q(i + 1)) };

/** A Messages response carrying `text`, stopped for `stop`. */
function answer(text: string, stop = "end_turn"): unknown {
  return {
    id: "msg_01",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-4-6",
    content: [{ type: "text", text }],
    stop_reason: stop,
    usage: { input_tokens: 1400, output_tokens: 2990 },
  };
}

/** The whole quiz, cut where the ceiling would have cut it. */
const CUT = JSON.stringify(TEN).slice(0, 900);

test("ten questions the model finished are ten questions", () => {
  const r = readQuizAnswer(answer(JSON.stringify(TEN)));
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.questions.length, 10);
});

test("a quiz in a code fence is unwrapped too", () => {
  const r = readQuizAnswer(answer("```json\n" + JSON.stringify(TEN) + "\n```"));
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.questions.length, 10);
});

test("a quiz cut off at the ceiling says so", () => {
  // The defect, from the student's side: eight questions written, none
  // returned, and the reason is a thing they can act on.
  assert.deepEqual(readQuizAnswer(answer(CUT, "max_tokens")), { ok: false, reason: "truncated" });
});

test("a quiz cut off anywhere says so, not just where the fixture cut it", () => {
  // A ceiling lands mid-string, mid-key, on a brace, between questions. Every
  // one of them is the same unterminated object and the same answer.
  const whole = JSON.stringify(TEN);
  for (let at = 1; at < whole.length; at += 37) {
    assert.deepEqual(
      readQuizAnswer(answer(whole.slice(0, at), "max_tokens")),
      { ok: false, reason: "truncated" },
      `cut at ${at}`,
    );
  }
});

test("the same cut with no ceiling behind it is not called one", () => {
  // The other direction, and the one that keeps rule 2 honest: `truncated` has
  // advice in it, and advice about a length that was never the problem sends a
  // student to shorten a deck that would have worked.
  assert.deepEqual(readQuizAnswer(answer(CUT)), { ok: false, reason: "unusable" });
});

test("a whole quiz whose last brace was the last token is still a quiz", () => {
  // `stop_reason` is `max_tokens` and the object closed anyway. Refusing this
  // is the same failure pointing the other way: a finished quiz thrown out,
  // and the student told to try a smaller deck about a deck that fit.
  const r = readQuizAnswer(answer(JSON.stringify(TEN), "max_tokens"));
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.questions.length, 10);
});

test("prose where a quiz was asked for is a bad answer, not a long one", () => {
  assert.deepEqual(
    readQuizAnswer(answer("I'd be happy to help! Which topic should the quiz cover?")),
    { ok: false, reason: "unusable" },
  );
});

test("a reply with no text at all is read for the ceiling too", () => {
  // The ceiling falling before the first word. There is nothing to parse, so
  // the only thing that knows why is `stop_reason`.
  assert.deepEqual(readQuizAnswer(answer("", "max_tokens")), { ok: false, reason: "truncated" });
  assert.deepEqual(readQuizAnswer(answer("")), { ok: false, reason: "unusable" });
});

test("an empty question list is not a quiz", () => {
  assert.deepEqual(readQuizAnswer(answer('{"questions":[]}')), { ok: false, reason: "unusable" });
});

test("questions that aren't questions leave nothing behind", () => {
  // Three options and an answer index nobody stated — lib/quiz-shape drops
  // both, and what's left is no quiz at all.
  const bad = { questions: [{ question: "Q?", options: ["a", "b", "c"], correct: 1 }] };
  assert.deepEqual(readQuizAnswer(answer(JSON.stringify(bad))), { ok: false, reason: "unusable" });
});

test("nothing the model can send makes the reading throw", () => {
  // It runs after the quiz has been counted, so a throw here is a 500 on a
  // request that reached the model — and the refund is on the other side of it.
  for (const body of [null, undefined, 7, "text", [], {}, { content: {} }, answer("null"), answer("7"), answer("[1,2]")]) {
    assert.equal(readQuizAnswer(body).ok, false);
  }
});

// ── What the student is handed ─────────────────────────────────────────────

const ROUTE = "app/api/quiz/route.ts";

/** The `if (…) { … }` whose head holds `test`, in comment-free `code`. */
function branchWhose(code: string, test: RegExp): string {
  const at = code.search(test);
  assert.notEqual(at, -1, `no branch matching ${test}`);
  const open = code.indexOf("{", at);
  return code.slice(open, blockEnd(code, open));
}

test("the quiz that didn't fit is handed back before it is explained", () => {
  // Counted before the model call, so every ending that returns no quiz has to
  // give the attempt back — a student who is told to use a smaller deck and is
  // charged for being told has paid for the sentence.
  //
  // PREMISE CHANGED, deliberately (w34): this used to require
  // `refundRateLimit(`. The quiz still comes off the student's count here. But
  // a refund deletes the row from the burst and fair-use meters as well, and
  // this is exactly the ending that repeats: the same deck is cut in the same
  // place every time, so refunding it made a deck that never fits an
  // unmetered loop over a full 3000-token answer. `voidRateLimit` gives the
  // quiz back and keeps the spend counted; a refund here is the hole reopening.
  // See lib/ai-billed.ts and tests/ai-void.test.ts.
  const code = withoutComments(src(ROUTE));
  const failed = branchWhose(code, /if \(!answer\.ok\)/);
  const ceiling = branchWhose(failed, /reason === "truncated"/);
  assert.match(failed, /voidRateLimit\(/, "the quiz route stopped handing back a failed generation");
  assert.doesNotMatch(failed, /refundRateLimit\(/, "the quiz route refunds an answer the provider billed");
  assert.ok(
    failed.indexOf("voidRateLimit(") < failed.indexOf(ceiling),
    "the ceiling ending returns before the attempt is handed back",
  );
});

test("the ceiling is an ending the browser reads as one", () => {
  // `readApi` calls any 2xx carrying an object a success, so this same body
  // behind a 200 reaches the quiz screen as a quiz with no questions in it —
  // and the screen shows its own "couldn't generate", which is the sentence
  // with the least in it of all of them.
  const code = withoutComments(src(ROUTE));
  const ceiling = branchWhose(branchWhose(code, /if \(!answer\.ok\)/), /reason === "truncated"/);
  const status = /status:\s*(\d{3})/.exec(ceiling);
  assert.ok(status, "the ceiling ending sends no status, so it answers 200 with an error in the body");
  assert.ok(Number(status[1]) >= 400, `the ceiling ending answers ${status[1]} with a body the screen reads as a failure`);
});

test("the student reads it in their own language", () => {
  // The route's own sentence is English and always will be. What a Sinhala
  // reader gets instead is whatever `code` maps to, so a ceiling reported with
  // a code the browser doesn't recognise is a ceiling reported in English.
  const code = withoutComments(src(ROUTE));
  const ceiling = branchWhose(branchWhose(code, /if \(!answer\.ok\)/), /reason === "truncated"/);
  const sent = /code:\s*"([a-z_]+)"/.exec(ceiling);
  assert.ok(sent, "the ceiling ending stopped naming itself");
  const english = /error:\s*"([^"]+)"/.exec(ceiling)![1];

  const translated = apiErrorMessage(
    { status: 502, error: english, code: sent[1], body: null },
    (key) => `si:${key}`,
    "quiz.generateFailed",
  );
  assert.match(
    translated,
    /^si:errors\./,
    `${sent[1]} is not a code the browser can translate, so the sentence shipped is "${english}"`,
  );
  // And it is not the sentence this whole file exists to stop being shown.
  assert.notEqual(translated, "si:errors.aiEmpty");
});

test("the sentence the student ends up reading tells them what to do", async () => {
  const en = (await import("../lib/i18n/dictionaries/en")).default;
  const code = withoutComments(src(ROUTE));
  const ceiling = branchWhose(branchWhose(code, /if \(!answer\.ok\)/), /reason === "truncated"/);
  const sent = /code:\s*"([a-z_]+)"/.exec(ceiling)![1];
  const key = apiErrorMessage({ status: 502, error: null, code: sent, body: null }, (k) => k, "x").split(".")[1];
  const sentence = (en.errors as Record<string, string>)[key];
  assert.equal(typeof sentence, "string");
  assert.ok(sentence.length > 40, `${key} is too short to explain what happened`);
  assert.notEqual(sentence, en.errors.aiEmpty);
});
