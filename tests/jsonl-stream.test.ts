/**
 * The parser that turns a model's response into the pack a student watches
 * appear.
 *
 * Both callers are the two screens the whole funnel runs through — /try, which
 * is the first thing a visitor ever sees, and /upload, which is where a signed-
 * in student spends one of their monthly packs. When this returns nothing, both
 * screens say generation failed on a request that cost real money and actually
 * succeeded, which is the most expensive way this product can be wrong.
 *
 * The input is model output, so "well-formed" is a hope rather than a contract.
 * The tests below are mostly the malformed shapes: fences, arrays, prose, and —
 * the one that used to cost the entire response — a brace or a quote in that
 * prose that never closes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { createJsonObjectStream, MAX_OBJECT_CHARS } from "../lib/jsonl-stream";

/** Feed `chunks` through a fresh stream and collect everything it emits. */
function run(...chunks: string[]): unknown[] {
  return runStreaming(...chunks).all;
}

/**
 * The same, but keeping what had been emitted before the stream ended.
 *
 * Both screens render each object as it lands, so "arrives at flush" and
 * "arrives while streaming" are the difference between a pack appearing line
 * by line and a student watching a blank panel for the whole generation. On
 * /try that panel is the product's entire first impression.
 */
function runStreaming(...chunks: string[]): { all: unknown[]; beforeFlush: unknown[] } {
  const all: unknown[] = [];
  const s = createJsonObjectStream((o) => all.push(o));
  for (const c of chunks) s.push(c);
  const beforeFlush = [...all];
  s.flush();
  return { all, beforeFlush };
}

const CARD1 = '{"t":"card","question":"Q1","answer":"A1"}';
const CARD2 = '{"t":"card","question":"Q2","answer":"A2"}';
const TITLE = '{"t":"title","title":"Photosynthesis"}';

/** The three objects the happy-path fixtures below all carry. */
const EXPECTED = [
  { t: "title", title: "Photosynthesis" },
  { t: "card", question: "Q1", answer: "A1" },
  { t: "card", question: "Q2", answer: "A2" },
];

// ── The shapes the model actually sends ────────────────────────────────────

test("plain JSONL, which is what the prompt asks for", () => {
  assert.deepEqual(run(`${TITLE}\n${CARD1}\n${CARD2}\n`), EXPECTED);
});

test("JSONL inside a ```json fence, which is what it sometimes sends anyway", () => {
  assert.deepEqual(run("```json\n", `${TITLE}\n${CARD1}\n${CARD2}\n`, "```\n"), EXPECTED);
});

test("a JSON array, brackets and commas and all", () => {
  assert.deepEqual(run(`[\n  ${TITLE},\n  ${CARD1},\n  ${CARD2}\n]`), EXPECTED);
});

test("pretty-printed objects across many lines", () => {
  const pretty = EXPECTED.map((o) => JSON.stringify(o, null, 2)).join("\n");
  assert.deepEqual(run(pretty), EXPECTED);
});

test("prose either side of the pack", () => {
  assert.deepEqual(
    run(`Sure! Here is your study pack:\n\n${TITLE}\n${CARD1}\n${CARD2}\n\nLet me know if you want more.`),
    EXPECTED,
  );
});

test("the last object arrives without a trailing newline", () => {
  const out: unknown[] = [];
  const s = createJsonObjectStream((o) => out.push(o));
  s.push(`${TITLE}\n${CARD1}`);
  assert.equal(out.length, 2, "a complete object was held back waiting for a newline");
  s.flush();
  assert.equal(out.length, 2);
});

// ── Chunk boundaries, which fall wherever the network puts them ────────────

test("the same objects come out however the stream is cut up", () => {
  const whole = "```json\n" + `${TITLE}\n${CARD1}\n${CARD2}\n` + "```";
  for (let i = 0; i <= whole.length; i++) {
    assert.deepEqual(
      run(whole.slice(0, i), whole.slice(i)),
      EXPECTED,
      `split at ${i} lost or duplicated an object`,
    );
  }
});

test("one character at a time still produces the pack", () => {
  assert.deepEqual(run(...`${TITLE}\n${CARD1}\n${CARD2}`.split("")), EXPECTED);
});

test("objects are emitted as they complete, not held to the end", () => {
  const out: unknown[] = [];
  const s = createJsonObjectStream((o) => out.push(o));
  s.push(`${TITLE}\n`);
  // The whole point of streaming: the title lands on screen before the cards
  // have been written, so the student sees something happening.
  assert.equal(out.length, 1);
  s.push(`${CARD1}\n`);
  assert.equal(out.length, 2);
});

// ── Braces and quotes that belong to the content ───────────────────────────

test("braces inside an answer are content, not structure", () => {
  const card = '{"t":"card","question":"What does {} mean?","answer":"The empty set, written {}."}';
  assert.deepEqual(run(card), [
    { t: "card", question: "What does {} mean?", answer: "The empty set, written {}." },
  ]);
});

test("escaped quotes inside an answer don't end the object early", () => {
  const card = '{"t":"card","question":"Translate \\"hello\\"","answer":"\\u0dc4\\u0dd9\\u0dbd\\u0ddd"}';
  assert.deepEqual(run(card), [{ t: "card", question: 'Translate "hello"', answer: "හෙලෝ" }]);
});

test("a nested object is one object, not two", () => {
  assert.deepEqual(run('{"t":"step","meta":{"n":1},"heading":"H"}'), [
    { t: "step", meta: { n: 1 }, heading: "H" },
  ]);
});

test("balanced braces that aren't valid JSON cost one object, not the pack", () => {
  assert.deepEqual(run(`{"t":"card",,,}\n${CARD1}\n${CARD2}`), EXPECTED.slice(1));
});

// ── The prose that used to swallow everything after it ─────────────────────

test("a brace in a sentence doesn't eat the pack behind it", () => {
  // Reads as an object opening at depth 1 and never returning to 0, so every
  // object after it used to be skipped and the student was told it failed.
  // Rejected on sight rather than at the end of the stream: a JSON object is
  // `{"` or `{}`, so this never had to be treated as one that might still
  // close, and the cards land as they arrive like any other response.
  const { all, beforeFlush } = runStreaming(`Here you go {see below\n${TITLE}\n${CARD1}\n${CARD2}`);
  assert.deepEqual(all, EXPECTED);
  assert.deepEqual(beforeFlush, EXPECTED, "the pack was held back until the stream ended");
});

test("a brace in a sentence that does close is skipped on its own", () => {
  const { all, beforeFlush } = runStreaming(`Use {braces} carefully.\n${TITLE}\n${CARD1}\n${CARD2}`);
  assert.deepEqual(all, EXPECTED);
  assert.deepEqual(beforeFlush, EXPECTED);
});

test("an unterminated string in prose doesn't eat the pack behind it", () => {
  // Nastier than a bare brace: the quote parity means every later `}` reads as
  // being inside a string, so nothing closes right through to the end of the
  // response. Only the end of the stream proves it was never an object.
  assert.deepEqual(run(`{"note": "use braces\n${TITLE}\n${CARD1}\n${CARD2}`), EXPECTED);
});

/** A fresh stream over `chunks`: what it emitted before the flush, after it, and what it counted. */
function counted(chunks: string[], flush?: { cutOff?: boolean }) {
  const all: unknown[] = [];
  const s = createJsonObjectStream((o) => all.push(o));
  for (const c of chunks) s.push(c);
  const beforeFlush = [...all];
  const before = s.unreadable;
  s.flush(flush);
  return { all, beforeFlush, before, after: s.unreadable };
}

test("a line with an unpaired quote is counted at its end, and the pack behind it arrives", () => {
  // An odd number of quotes on a line leaves the scan inside a string at the
  // newline, and a JSON string never holds a raw newline — so nothing can read
  // the line, and it is known the moment the line ends. It used to go
  // uncounted, and to hold every card behind it until the end of the stream
  // (or 16K characters), because each quote after it read the wrong way round.
  const odd = '{"t":"card","question":"he said "stop","answer":"A"}';
  assert.equal((odd.match(/"/g) ?? []).length % 2, 1, "the fixture has an even number of quotes");
  const r = counted([`${odd}\n${TITLE}\n${CARD1}\n${CARD2}\n`]);
  assert.deepEqual(r.beforeFlush, EXPECTED, "the pack behind the line waited for the end of the stream");
  assert.equal(r.before, 1, "the line was dropped without a count");
  assert.deepEqual(r.all, EXPECTED, "the line was read as a card");
  assert.equal(r.after, 1, "the line was counted twice");
});

test("an unpaired quote on the last line counts once, whether or not a newline ends it", () => {
  const odd = '{"t":"card","question":"he said "stop","answer":"A"}';
  const ended = counted([`${TITLE}\n${odd}\n`]);
  assert.deepEqual([ended.before, ended.after], [1, 1]);
  // No newline, so only the end of a stream the model finished can show it.
  const r = counted([`${TITLE}\n${odd}`]);
  assert.deepEqual([r.before, r.after], [0, 1]);
  assert.deepEqual(r.all, [EXPECTED[0]]);
  // The same tail when the stream was cut is the cut's, and TRUNCATED_LINE
  // already says so.
  assert.equal(counted([`${TITLE}\n${odd}`], { cutOff: true }).after, 0);
});

test("the newline rule leaves every well-formed shape alone", () => {
  // Pretty-printing puts newlines between tokens, never inside a string, and
  // an escaped `\n` is two characters, not a newline.
  const pretty = EXPECTED.map((o) => JSON.stringify(o, null, 2)).join("\n");
  assert.deepEqual(counted([pretty]).after, 0);
  const escaped = '{"t":"card","question":"line one\\nline two","answer":"a \\"quoted\\" word"}';
  const r = counted([`${escaped}\n`]);
  assert.deepEqual(r.all, [{ t: "card", question: "line one\nline two", answer: 'a "quoted" word' }]);
  assert.equal(r.after, 0);
  // A newline split from its line by a chunk boundary is still the line's end.
  const odd = '{"t":"card","question":"he said "stop","answer":"A"}';
  const split = counted([odd, "\n", `${CARD1}\n`]);
  assert.deepEqual([split.before, split.beforeFlush], [1, [EXPECTED[1]]]);
});

test("a poisoned candidate is abandoned mid-stream, not held to the end", () => {
  const out: unknown[] = [];
  const s = createJsonObjectStream((o) => out.push(o));
  // Over the ceiling, so the parser has to conclude it isn't an object while
  // the response is still arriving — a student on a slow connection would
  // otherwise watch an empty screen for the whole generation.
  s.push('{"note": "' + "x".repeat(MAX_OBJECT_CHARS + 1));
  s.push(`\n${CARD1}\n`);
  assert.deepEqual(out, [EXPECTED[1]], "the ceiling never fired, so nothing rendered until flush");
});

test("a truncated final object is dropped, and everything before it kept", () => {
  assert.deepEqual(run(`${TITLE}\n${CARD1}\n{"t":"card","question":"Q2","ans`), EXPECTED.slice(0, 2));
});

// ── Junk that must not turn into a freeze ──────────────────────────────────

test("a response of nothing but braces terminates", () => {
  assert.deepEqual(run("{".repeat(50_000)), []);
});

test("repeated unclosable candidates terminate rather than rescanning forever", () => {
  // Every brace here looks like an object start and none of them close. Left
  // unbounded this is quadratic on the main thread while the student watches.
  const started = Date.now();
  assert.deepEqual(run('{"a'.repeat(40_000)), []);
  assert.ok(Date.now() - started < 2_000, "the scan is not bounded");
});

test("a brace followed by nothing but whitespace is not a pending object", () => {
  const out: unknown[] = [];
  const stream = createJsonObjectStream((o) => out.push(o));
  // The one shape that can't be settled by looking at the next character.
  // Without a ceiling on the run it stays undecided, so the whole thing is
  // held and re-examined from the brace on every chunk — quadratic again, and
  // this time in whitespace nobody will ever see.
  const started = Date.now();
  stream.push("{");
  for (let i = 0; i < 2_000; i++) stream.push(" ".repeat(1_000));
  stream.push(`\n${CARD1}\n`);
  stream.flush();
  assert.deepEqual(out, [EXPECTED[1]]);
  assert.ok(Date.now() - started < 2_000, "the undecided brace is not bounded");
});

test("an empty stream, and a stream with no JSON in it at all", () => {
  assert.deepEqual(run(), []);
  assert.deepEqual(run(""), []);
  assert.deepEqual(run("I'm sorry, I can't help with that."), []);
});

test("an empty object is an object", () => {
  assert.deepEqual(run("{}"), [{}]);
});
