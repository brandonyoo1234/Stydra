/**
 * What the model calls cost, and whether anything is still reading it.
 *
 * `.claude/million/w5/ECONOMICS.md` §1 prices every action in this app from a
 * chain of estimates, and the weakest link in it is a fact about students, not
 * about code: how much text a person pastes before pressing Generate. The
 * range between a plausible low and a plausible high is 4.3× on the single
 * largest per-action cost, which is wide enough that the app is either
 * comfortably profitable per pack or not, and nothing in the repo could settle
 * it. The provider has been answering the question on every call since the
 * first one — `usage`, on the response body and on the stream's own frames —
 * and until lib/ai-usage.ts nothing read it.
 *
 * Two kinds of check here, because the measurement can fail in two ways.
 *
 * The first is that the readers are wrong: a shape arrives that `readUsage`
 * does not recognise, or `mergeUsage` throws away the input count on its way
 * to the output count, and the log fills with lines that are confidently
 * incomplete. Those are exercised against the shapes Anthropic actually sends.
 *
 * The second is quieter and is the reason for the source scan at the end. Ten
 * of the twelve call sites are covered by one read inside `anthropicFetch`, so
 * they cannot regress without someone deleting that read. The other two — the
 * two that stream, which are also the two most expensive — are covered only
 * because their route files remember to log what the relay handed back. A
 * refactor that rewrites either streaming route, or a third streaming route
 * added next year, drops out of the dataset silently: no test fails, no error
 * is thrown, the log simply stops mentioning the route and the median it was
 * measuring quietly becomes the median of the routes that still report.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { logAnthropicUsage, mergeUsage, readUsage } from "../lib/ai-usage";
import { apiRoutes, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── readUsage, against the shapes the provider sends ───────────────────────

test("reads usage off a buffered response body", () => {
  // What /api/grade, /api/chat and the other eight non-streaming calls hold.
  const body = {
    id: "msg_01",
    model: "claude-sonnet-5",
    usage: { input_tokens: 1873, output_tokens: 4210, cache_read_input_tokens: 0 },
  };
  assert.deepEqual(readUsage(body), {
    input_tokens: 1873,
    output_tokens: 4210,
    cache_read_input_tokens: 0,
  });
});

test("reads usage off both frames of a stream", () => {
  // `message_start` carries the input counts and `message_delta` the output
  // one, which is why the streaming path needs a merge and the buffered one
  // does not.
  const start = { type: "message_start", message: { model: "claude-sonnet-5", usage: { input_tokens: 903, output_tokens: 1 } } };
  const delta = { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2048 } };
  assert.deepEqual(readUsage(start.message), { input_tokens: 903, output_tokens: 1 });
  assert.deepEqual(readUsage(delta), { output_tokens: 2048 });
});

test("answers null rather than an empty object when there is nothing to report", () => {
  // Each of these is a real thing a caller holds: an error body, a content
  // frame, a non-object, and a `usage` that is present but says nothing. One
  // null check at the call site is the point.
  assert.equal(readUsage({ type: "error", error: { type: "overloaded_error" } }), null);
  assert.equal(readUsage({ type: "content_block_delta", delta: { text: "a" } }), null);
  assert.equal(readUsage(null), null);
  assert.equal(readUsage("[]"), null);
  assert.equal(readUsage({ usage: null }), null);
  assert.equal(readUsage({ usage: { input_tokens: "1873" } }), null);
});

test("drops a field that is not a finite number instead of printing it", () => {
  // A number that is not a number would reach the log as `in=NaN` and survive
  // every grep an operator would think to write, because `NaN` matches `.*`.
  const u = readUsage({ usage: { input_tokens: Number.NaN, output_tokens: 12 } });
  assert.deepEqual(u, { output_tokens: 12 });
});

// ── mergeUsage, which is where a streamed call gets its input count ────────

test("a later frame wins, and does not erase what an earlier one said", () => {
  // The whole reason this is not a spread. `message_delta` restates
  // `output_tokens` as the answer grows and says nothing about the input, so a
  // spread would report the most expensive call in the app with no input count.
  const start = { input_tokens: 903, output_tokens: 1, cache_read_input_tokens: 0 };
  const delta = { output_tokens: 2048 };
  assert.deepEqual(mergeUsage(start, delta), {
    input_tokens: 903,
    output_tokens: 2048,
    cache_read_input_tokens: 0,
  });
});

test("merging with nothing is the thing itself", () => {
  const u = { input_tokens: 903 };
  assert.deepEqual(mergeUsage(null, u), u);
  assert.deepEqual(mergeUsage(u, null), u);
  assert.equal(mergeUsage(null, null), null);
});

test("an explicit zero is kept, because zero is the interesting answer", () => {
  // `cache_read=0` on every line is the provider confirming that prompt
  // caching has never fired here; a merge that treated 0 as absent would hide
  // the day it starts firing.
  assert.deepEqual(mergeUsage({ cache_read_input_tokens: 512 }, { cache_read_input_tokens: 0 }), {
    cache_read_input_tokens: 0,
  });
});

// ── the line itself, which is the dataset ──────────────────────────────────

const logged = (fn: () => void): string[] => {
  const lines: string[] = [];
  const real = console.log;
  console.log = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  try {
    fn();
  } finally {
    console.log = real;
  }
  return lines;
};

test("one greppable line per call, in the format the docblock promises", () => {
  const lines = logged(() =>
    logAnthropicUsage("generate", "claude-sonnet-5", {
      input_tokens: 1873,
      output_tokens: 4210,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    }),
  );
  assert.deepEqual(lines, [
    "[usage] route=generate model=claude-sonnet-5 in=1873 out=4210 cache_read=0 cache_write=0",
  ]);
});

test("a field the provider omitted prints as a dash, not a zero", () => {
  // "It was zero" and "we were not told" are different answers, and for
  // `cache_read` the difference is the whole point of the field being there.
  const lines = logged(() => logAnthropicUsage("try", null, { input_tokens: 400 }));
  assert.deepEqual(lines, ["[usage] route=try model=- in=400 out=- cache_read=- cache_write=-"]);
});

test("says nothing when there is nothing to say", () => {
  // An all-zero line is indistinguishable from a real call that cost nothing,
  // and an error response carries no usage at all.
  assert.deepEqual(logged(() => logAnthropicUsage("chat", "claude-haiku-4-5", null)), []);
});

test("cannot take a generation down with it", () => {
  // It runs inside a `ReadableStream.start` on the pack route, where a throw
  // is a student watching their pack die halfway through.
  const real = console.log;
  console.log = () => {
    throw new Error("logger is gone");
  };
  try {
    assert.doesNotThrow(() => logAnthropicUsage("generate", "m", { input_tokens: 1 }));
  } finally {
    console.log = real;
  }
});

// ── the two routes the buffered read cannot cover ──────────────────────────

test("every streaming Anthropic call site reports what it spent", () => {
  // Derived, not listed. `anthropicFetch` logs on its buffered path, so the
  // call sites that opt out of buffering with `until: "headers"` are exactly
  // the ones that have to log for themselves — including whichever route does
  // it next.
  const streaming = apiRoutes().filter(([, source]) => withoutComments(source).includes('until: "headers"'));
  assert.ok(streaming.length >= 2, `expected the streaming routes, found ${streaming.length}`);

  for (const [path, source] of streaming) {
    const code = withoutComments(source);
    assert.match(
      code,
      /logAnthropicUsage\(/,
      `${path} streams past anthropicFetch's buffered read, so nothing measures it unless it logs itself`,
    );
    assert.match(
      code,
      /const \{[^}]*\busage\b[^}]*\} = await relayTextDeltas\(/,
      `${path} calls logAnthropicUsage but does not take usage off the relay, so the line it writes is empty`,
    );
  }
});

test("the buffered read is still there, and still covers everything else", () => {
  // The other ten call sites are covered by one read; deleting it takes them
  // all out at once and no route file changes.
  const code = withoutComments(src("lib/ai-error.ts"));
  assert.match(code, /logAnthropicUsage\(route, model, readUsage\(parsed\)\)/);
});
