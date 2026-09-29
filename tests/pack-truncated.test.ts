/**
 * The one line that says a pack is short on purpose.
 *
 * When the model hits its output ceiling, the request still succeeds: the
 * status was 200 long before, the stream simply stops mid-object. lib/jsonl-
 * stream drops that unterminated object — correctly, it isn't JSON — and
 * /upload saves what arrived as a finished pack, having spent one of the
 * student's monthly generations on two thirds of one. Nothing in the stream
 * distinguishes that from a model that finished early because the material was
 * short, so the student is never told.
 *
 * /api/generate closes the gap by appending lib/pack-stream's TRUNCATED_LINE
 * when `stop_reason` is `max_tokens`. The catch is where it lands: right after
 * whatever the ceiling cut in half, with no chance to tidy up first. An object
 * left open swallows the announcement's braces, so the announcement survives
 * only because lib/jsonl-stream steps over a candidate that never closes and
 * rescans behind it. (A cut inside a string is given up sooner, at the newline
 * the announcement starts with, since no JSON string holds one.)
 *
 * That makes this file a test of an interaction rather than of a function. The
 * salvage was written for a stray brace in the model's prose (#107) and has no
 * idea it is now also load-bearing for an error report; the announcement is one
 * line in a route and has no idea it depends on a rescan. Either could be
 * changed by someone who read only one of them, and the failure is silent in
 * exactly the way the bug was: a short pack, saved, with nothing said.
 *
 * So the fixtures below are the shapes a real cut-off pack ends in — mid-string,
 * mid-key, on a bare brace, and in prose that has its own braces — rather than
 * one tidy example.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { createJsonObjectStream } from "../lib/jsonl-stream";
import { STOPPED_LINE, STOPPED_T, TRUNCATED_LINE, TRUNCATED_T } from "../lib/pack-stream";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Feed `chunks` through a fresh stream, flush, and collect what it emitted. */
function run(...chunks: string[]): unknown[] {
  const out: unknown[] = [];
  const s = createJsonObjectStream((o) => out.push(o));
  for (const c of chunks) s.push(c);
  s.flush();
  return out;
}

const TITLE = '{"t":"title","title":"Photosynthesis"}';
const CARD = '{"t":"card","question":"Q1","answer":"A1"}';

/** What arrived whole before the ceiling — the pack the student keeps. */
const WHOLE = [
  { t: "title", title: "Photosynthesis" },
  { t: "card", question: "Q1", answer: "A1" },
];

/** The announcement, as the client's switch sees it. */
const ANNOUNCEMENT = { t: TRUNCATED_T };

/**
 * The ways a `max_tokens` stop lands, named by where in an object it fell.
 *
 * Every one of these is a partial line with no closing brace, because that is
 * the only thing a ceiling can leave: the model is emitting one object per line
 * and gets cut mid-token.
 */
const CUT_OFF: Record<string, string> = {
  "mid-answer": '{"t":"card","question":"What is the Calvin cycle?","answer":"The light-independent reac',
  "mid-question": '{"t":"card","question":"How does a C4 plant',
  "mid-key": '{"t":"card","que',
  "after the last value, before the brace": '{"t":"card","question":"Q2","answer":"A2"',
  "on the opening brace": "{",
  "one character into the object": '{"',
  // A study-guide step teaching set notation: braces and a quote of its own,
  // inside the string the ceiling then cut. Each one is a candidate the rescan
  // has to reject or abandon before it reaches the announcement.
  "in prose that has its own braces": '{"t":"step","step":3,"heading":"Sets","content":"Write {x : x > 0} for the positives, and {"',
  // The ceiling landing exactly on a line break. The tidy case, and the only one
  // where the announcement is a balanced object on the first pass.
  "cleanly between objects": "",
};

// ── The announcement survives what it is appended to ───────────────────────

for (const [where, partial] of Object.entries(CUT_OFF)) {
  test(`cut off ${where}: the pack arrives and the announcement arrives after it`, () => {
    const out = run(`${TITLE}\n${CARD}\n${partial}`, TRUNCATED_LINE);
    // Everything before the cut is untouched — this is a pack, not a failure.
    assert.deepEqual(out.slice(0, WHOLE.length), WHOLE);
    // And the last thing the client hears is that there was meant to be more.
    // Salvage can emit a stray `{}` from the wreckage in between; the client
    // ignores shapes with no `t`, so only the ends are pinned.
    assert.deepEqual(out.at(-1), ANNOUNCEMENT);
  });
}

test("the announcement split across chunks still lands", () => {
  // The route enqueues it in one write, but a write is not a chunk: the edge,
  // the runtime and TCP may each split it anywhere.
  const cut = CUT_OFF["mid-answer"];
  for (let i = 1; i < TRUNCATED_LINE.length; i++) {
    const out = run(
      `${TITLE}\n${CARD}\n${cut}`,
      TRUNCATED_LINE.slice(0, i),
      TRUNCATED_LINE.slice(i),
    );
    assert.deepEqual(out.slice(0, WHOLE.length), WHOLE, `split at ${i}`);
    assert.deepEqual(out.at(-1), ANNOUNCEMENT, `split at ${i}`);
  }
});

test("the announcement is what the client switches on", () => {
  // The bytes on the wire and the string the screens compare against are the
  // same constant, and the line is one object with nothing else on it.
  assert.deepEqual(JSON.parse(TRUNCATED_LINE.trim()), ANNOUNCEMENT);
  assert.deepEqual(run(TRUNCATED_LINE), [ANNOUNCEMENT]);
});

// ── The other notice lands in the same wreckage ────────────────────────────

// STOPPED_LINE is what the route appends when the provider went away before
// the model finished, and a provider going away cuts an object in half exactly
// as a ceiling does. Same append, same salvage, same shapes — and the same
// silence if it is lost: half a pack, saved as a whole one.
const STOPPED = { t: STOPPED_T };

for (const [where, partial] of Object.entries(CUT_OFF)) {
  test(`stopped ${where}: the pack arrives and the stop notice arrives after it`, () => {
    const out = run(`${TITLE}\n${CARD}\n${partial}`, STOPPED_LINE);
    assert.deepEqual(out.slice(0, WHOLE.length), WHOLE);
    assert.deepEqual(out.at(-1), STOPPED);
  });
}

test("the stop notice is what the client switches on", () => {
  assert.deepEqual(JSON.parse(STOPPED_LINE.trim()), STOPPED);
  assert.deepEqual(run(STOPPED_LINE), [STOPPED]);
});

// ── The two halves of the contract, each without the other ─────────────────

test("a pack that ended on its own says nothing", () => {
  // No announcement, no false alarm: a student whose material simply ran out
  // must not be told their pack is missing something.
  const out = run(`${TITLE}\n${CARD}\n`);
  assert.deepEqual(out, WHOLE);
  assert.equal(
    out.some((o) => (o as { t?: unknown }).t === TRUNCATED_T),
    false,
  );
});

test("without the announcement, a cut-off pack is indistinguishable from a finished one", () => {
  // The bug, held in place so the reason for all of the above stays visible.
  // Same stream, same student, one line shorter — and what /upload receives is
  // a complete-looking pack it will save and bill.
  const out = run(`${TITLE}\n${CARD}\n${CUT_OFF["mid-answer"]}`);
  assert.deepEqual(out, WHOLE);
});

test("the announcement arrives at flush, not before", () => {
  // Why the two screens' read loops must call flush() even when the response
  // ended cleanly: until then the half-written object is still a candidate that
  // might yet close, and the announcement is hiding inside it. The guard below
  // is what keeps that from being forgotten.
  //
  // PREMISE CHANGED (w22): this cut used to be mid-answer. lib/jsonl-stream
  // now gives up a line that ends inside a string at its newline, and
  // TRUNCATED_LINE starts with one, so a cut inside a string lets the
  // announcement through as it arrives (the next test). A cut outside a string
  // still hides it: the object is open, its depth swallows the announcement's
  // braces, and only flush steps over it.
  for (const where of ["after the last value, before the brace", "in prose that has its own braces"]) {
    const seen: unknown[] = [];
    const s = createJsonObjectStream((o) => seen.push(o));
    s.push(`${TITLE}\n${CARD}\n${CUT_OFF[where]}`);
    s.push(TRUNCATED_LINE);
    assert.deepEqual(seen, WHOLE, `cut off ${where}: the announcement arrived before flush`);
    s.flush();
    assert.deepEqual(seen.at(-1), ANNOUNCEMENT, `cut off ${where}: flush did not find the announcement`);
  }
});

test("a cut inside a string lets the announcement through at its newline", () => {
  // The other half of the premise above: no JSON string holds a raw newline,
  // so the line the cut left inside one is given up where it ends, and the
  // announcement on the next line is found without waiting for flush.
  for (const where of ["mid-answer", "mid-question", "mid-key", "one character into the object"]) {
    const seen: unknown[] = [];
    const s = createJsonObjectStream((o) => seen.push(o));
    s.push(`${TITLE}\n${CARD}\n${CUT_OFF[where]}`);
    s.push(TRUNCATED_LINE);
    assert.deepEqual(seen, [...WHOLE, ANNOUNCEMENT], `cut off ${where}`);
    s.flush();
    assert.deepEqual(seen, [...WHOLE, ANNOUNCEMENT], `cut off ${where}: flush announced it twice`);
  }
});

test("something still writes the announcement, and something still reads it", () => {
  // Neither half is worth anything alone, and neither fails loudly when the
  // other goes: a route that stopped sending it looks exactly like a pack that
  // finished, and a screen that stopped reading it drops a shape it doesn't
  // know, which is the parser working as designed. So the check is only that
  // both ends are still connected to lib/pack-stream — by import, not by path,
  // since which file streams packs is not this test's business.
  // Uses, not the declarations — `const TRUNCATED_LINE =` in lib/pack-stream
  // would otherwise answer for both ends of a contract it is only the subject
  // of, and this would pass with nothing left connected to it.
  const app = sources().map(([path, text]) => [path, withoutComments(text)] as const);
  const writers = app.filter(([, text]) => /(?<!const )TRUNCATED_LINE/.test(text));
  // A reader is whoever knows the word and isn't the one saying it — the route
  // names the type too, to keep its own item shape tied to the constant, so
  // "mentions TRUNCATED_T" alone would let it stand in for the screen.
  const readers = app.filter(
    ([, text]) => /(?<!const )TRUNCATED_T\b/.test(text) && !/TRUNCATED_LINE/.test(text),
  );
  assert.ok(
    writers.length > 0,
    "nothing sends TRUNCATED_LINE — a pack cut off at the model's ceiling is saved as a finished one again",
  );
  assert.ok(
    readers.length > 0,
    "nothing reads TRUNCATED_T — the announcement is sent and silently skipped",
  );
  // /api/try and /try are deliberately not among them. The demo asks for a
  // title and six short cards against a 1300-token English budget, which is
  // roughly triple what that costs (453 measured), and Sinhala's is clamped at
  // 3,000, twice the longest one measured (1,456), so the ceiling isn't a case
  // it reaches — and its screen has no truncated variant to render if it did.
});

test("every screen that parses a pack stream flushes it", () => {
  // Callers, not the declaration — `function createJsonObjectStream(` is the
  // one place the name is followed by a paren without being a call.
  const callers = sources()
    .map(([path, text]) => [path, withoutComments(text)] as const)
    .filter(([, text]) => /(?<!function )createJsonObjectStream\(/.test(text));
  // If this ever finds nothing it is guarding an empty set: the helper has been
  // renamed and this needs to follow it.
  assert.ok(callers.length > 0, "no caller of createJsonObjectStream found");
  for (const [path, text] of callers) {
    // PREMISE CHANGED (w33): lib/card-repair.ts wraps the parser for the route
    // and hands `flush` on to whoever holds the wrapper (`flush: (opts) =>
    // scan.flush(opts)`). A wrapper cannot flush for its caller — it does not
    // know when the stream ends — so for a forwarder the flush is owed by every
    // file that calls its factory instead, and that is what is checked.
    const forward = /flush: \((\w+)\) => \w+\.flush\(\1\)/.exec(text);
    if (forward) {
      // The factory is the exported function the forwarder sits in: the last
      // one declared above it.
      const above = [...text.slice(0, forward.index).matchAll(/export function (\w+)\(/g)];
      const factories = above.length > 0 ? [above[above.length - 1][1]] : [];
      assert.ok(factories.length > 0, `${path} forwards flush but no factory of it was found`);
      for (const name of factories) {
        const users = sources()
          .map(([p, t]) => [p, withoutComments(t)] as const)
          .filter(([p, t]) => p !== path && new RegExp(`(?<!function )${name}\\(`).test(t));
        for (const [userPath, userText] of users) {
          assert.match(
            userText,
            /\.flush\((?:\{[^}]*\})?\)/,
            `${userPath} holds a ${name} but never flushes it, so a cut-off pack's last object is dropped`,
          );
        }
      }
      continue;
    }
    // PREMISE CHANGED (w22): lib/sse-relay.ts passes flush whether the stream
    // was cut (`flush({ cutOff })`), so an options object counts as a call.
    assert.match(
      text,
      /\.flush\((?:\{[^}]*\})?\)/,
      `${path} parses a pack stream but never flushes it, so a cut-off pack's last object — and the line saying it was cut off — is dropped`,
    );
  }
});
