/**
 * A generation is billed when it produced a pack, and not when it didn't.
 *
 * /api/generate spends one of a free account's three monthly packs before it
 * calls the model — it has to, or two requests in flight both read a count that
 * hasn't caught up — and hands it back when the generation came to nothing. The
 * question this file exists for is what "nothing" means, because the route and
 * the screen reading its stream had two different answers.
 *
 * The route's was "not one byte reached the browser". The screen's is "no step
 * and no card arrived", because a title and a list of terms is the shape of a
 * truncation, not of a pack (`isEmptyPack` says so in as many words). Between
 * those sits an ordinary outcome: the model names the pack and then hits its
 * ceiling, or the provider drops the connection partway through the first card.
 * Bytes arrived, so the charge stood. Nothing keepable arrived, so the screen
 * said generation failed. The student is told it didn't work, and is down to
 * two packs for the month.
 *
 * So the rule is one function now, and these are the two halves of holding it
 * there: what `isKeptItem` answers, and that the screen's own definition of an
 * empty pack still matches it — read out of the page rather than restated here,
 * because a restatement is exactly what drifted.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createJsonObjectStream } from "../lib/jsonl-stream";
import { isEmptyPack, type StudyPack } from "../lib/pack-shape";
import { TRUNCATED_LINE, TRUNCATED_T, isKeptItem } from "../lib/pack-stream";
import { relayTextDeltas } from "../lib/sse-relay";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => withoutComments(readFileSync(join(ROOT, rel), "utf8"));

const ROUTE = "app/api/generate/route.ts";
/** The public demo, which asks the same question and answers it differently. */
const TRY_ROUTE = "app/api/try/route.ts";
/** The screen that saves what this stream carries, and spends the pack on it. */
const PAGE = "app/upload/page.tsx";

const TITLE = '{"t":"title","title":"Photosynthesis"}';
const STEP = '{"t":"step","step":1,"heading":"Light","content":"Photons hit."}';
const CONCEPT = '{"t":"concept","term":"Thylakoid","definition":"A membrane."}';
const CARD = '{"t":"card","question":"Q1","answer":"A1"}';

/** What the route does to decide: scan what it re-emits, then flush. */
function kept(...chunks: string[]): boolean {
  let seen = false;
  const scan = createJsonObjectStream((o) => {
    if (isKeptItem(o)) seen = true;
  });
  for (const c of chunks) scan.push(c);
  scan.flush();
  return seen;
}

test("a card is a pack, and so is a step", () => {
  assert.equal(kept(`${TITLE}\n${CARD}\n`), true);
  assert.equal(kept(`${TITLE}\n${STEP}\n`), true);
});

test("a name and a glossary is not a pack", () => {
  // The exact thing a truncated response looks like, and the exact thing the
  // screen throws away. Charging for it is charging for the failure notice.
  assert.equal(kept(`${TITLE}\n${CONCEPT}\n${CONCEPT}\n`), false);
});

test("a card that was cut in half is not a card", () => {
  // The common ceiling hit: the title lands, the first card doesn't finish.
  // Bytes arrived — which is all the route used to ask.
  assert.equal(kept(`${TITLE}\n{"t":"card","question":"What happens when`), false);
});

test("half a card is not half a pack", () => {
  // Closed, parseable, and useless: a question with no answer can't be studied,
  // so the screen drops it and the route may not bill for it.
  assert.equal(kept('{"t":"card","question":"Q1"}\n'), false);
  assert.equal(kept('{"t":"step","step":1,"heading":"Light"}\n'), false);
});

test("the truncation notice is the route talking, not the model", () => {
  // It is appended by the route itself, so a stream that carried nothing else
  // would otherwise bill itself for its own apology.
  assert.equal(isKeptItem({ t: TRUNCATED_T }), false);
  assert.equal(kept(TITLE + TRUNCATED_LINE), false);
});

test("a pack that was cut short is still a pack", () => {
  // The other side of the same line: cards arrived, the student keeps them, the
  // notice says there were meant to be more. That stays billed.
  assert.equal(kept(`${TITLE}\n${CARD}\n${CARD}${TRUNCATED_LINE}`), true);
});

test("a card hiding behind a broken one is found at the broken line's end", () => {
  // A quote the model never closed used to swallow everything after it, until
  // the stream ended and the scanner gave up and rescanned. Now the line it
  // opened on is given up at its newline, since no JSON string holds one — so
  // the card behind it is found as it arrives, and the broken one is counted
  // rather than lost without a word. It is still not a card: nothing about it
  // can be read.
  let seen = 0;
  const scan = createJsonObjectStream((o) => {
    if (isKeptItem(o)) seen += 1;
  });
  scan.push(`{"t":"card","question":"un\n${CARD}`);
  assert.equal(seen, 1, "the card behind the broken line waited for the end of the stream");
  assert.equal(scan.unreadable, 1, "the broken line was dropped without being counted");
  scan.flush();
  assert.equal(seen, 1, "the broken line was read as a card");
  assert.equal(scan.unreadable, 1);
});

test("a card behind a line broken the other way is still found at flush", () => {
  // The flush is still where the relay has to decide, for the case the newline
  // rule cannot see: a brace in the model's prose that opens a depth no line
  // closes. Nothing is inside a string there, so only the end of the stream
  // shows it never closed. The refund is decided after the flush for the same
  // reason the screen renders after one.
  let seen = false;
  const scan = createJsonObjectStream((o) => {
    if (isKeptItem(o)) seen = true;
  });
  scan.push(`{"t":"step","step":1,"body":{"a":1\n${CARD}`);
  assert.equal(seen, false, "the fixture stopped being a flush test");
  scan.flush();
  assert.equal(seen, true);
});

test("an object split across two deltas still counts", () => {
  // The model's text arrives in token-sized pieces, so every real card is split
  // somewhere. A scanner fed per-delta has to survive it.
  assert.equal(kept('{"t":"card","que', 'stion":"Q1","ans', 'wer":"A1"}\n'), true);
});

test("a stray brace in the model's prose doesn't cost the pack", () => {
  // lib/jsonl-stream's salvage, from this side: the poisoned candidate is
  // stepped over and the real card behind it is found. Without that the route
  // would refund a generation the student can see on screen.
  assert.equal(kept(`{"t":"step","step":1,"content":"Use { to denote\n${CARD}\n`), true);
});

/*
 * The relay itself. This used to be fifty lines inside a `ReadableStream.start`
 * in the route, where the billing decision was made and where no test could
 * reach it — the route needs auth, a rate limiter and a provider before that
 * callback runs at all. Which is how the two definitions of "empty" drifted
 * apart in the first place, and why the fix moved it somewhere with a signature.
 */

/** One Anthropic SSE frame. */
function frame(obj: unknown): string {
  return `event: x\ndata: ${JSON.stringify(obj)}\n\n`;
}
const delta = (text: string) => frame({ type: "content_block_delta", delta: { type: "text_delta", text } });
const CEILING = frame({ type: "message_delta", delta: { stop_reason: "max_tokens" } });

/**
 * A reader over `chunks`, byte-for-byte as the provider would hand them over.
 * `boom` makes the read after the last chunk throw, which is a provider that
 * dies mid-pack — the case where the 200 went out long ago and there is no
 * status left to change.
 */
function readerOf(chunks: string[], boom = false): ReadableStreamDefaultReader<Uint8Array> {
  const encoder = new TextEncoder();
  let i = 0;
  return {
    async read() {
      if (i < chunks.length) return { done: false, value: encoder.encode(chunks[i++]) };
      if (boom) throw new Error("upstream died");
      return { done: true, value: undefined };
    },
  } as unknown as ReadableStreamDefaultReader<Uint8Array>;
}

/** Run the relay the way /api/generate runs it, collecting what it emitted. */
async function relay(chunks: string[], boom = false) {
  const out: string[] = [];
  const result = await relayTextDeltas(readerOf(chunks, boom), (t) => out.push(t), isKeptItem);
  return { ...result, text: out.join("") };
}

test("the relay hands over the model's text, in order", async () => {
  const r = await relay([delta(`${TITLE}\n`), delta(`${CARD}\n`)]);
  assert.equal(r.text, `${TITLE}\n${CARD}\n`);
  assert.equal(r.kept, true);
});

test("a title and then nothing is bytes, and is not a pack", async () => {
  // The whole defect, end to end: something arrived, so the old rule billed it;
  // no card arrived, so the screen tells the student it failed.
  const r = await relay([delta(TITLE)]);
  assert.equal(r.text, TITLE);
  assert.equal(r.kept, false);
});

test("a provider that dies mid-pack is reported, not thrown", async () => {
  // The response status went out before the first token. There is nothing left
  // to fail with, so the relay stops and the caller closes.
  const after = await relay([delta(`${TITLE}\n${CARD}\n`)], true);
  assert.equal(after.kept, true, "cards that arrived before the drop still count");

  const before = await relay([delta(TITLE)], true);
  assert.equal(before.kept, false, "and a drop before the first card is refundable");
});

test("every card is passed on, not just the ones the counter needed", async () => {
  // The counter stops reading once the answer is settled. If that shortcut ever
  // gates the emit as well, the student gets a one-card pack out of thirty.
  const cards = Array.from({ length: 30 }, (_, i) =>
    `{"t":"card","question":"Q${i}","answer":"A${i}"}\n`);
  const r = await relay([delta(TITLE + "\n"), ...cards.map(delta)]);
  assert.equal(r.kept, true);
  assert.equal(r.text, `${TITLE}\n${cards.join("")}`);
});

test("a frame split across two chunks is still one frame", async () => {
  // The provider writes bytes, not events. Every real stream splits somewhere.
  const whole = delta(`${TITLE}\n${CARD}\n`);
  const at = Math.floor(whole.length / 2);
  const r = await relay([whole.slice(0, at), whole.slice(at)]);
  assert.equal(r.text, `${TITLE}\n${CARD}\n`);
  assert.equal(r.kept, true);
});

test("keepalives and lines that aren't JSON are stepped over", async () => {
  const r = await relay([": ping\n\n", "event: ping\n\n", "data: [DONE]\n\n", "data: not json\n\n", delta(CARD)]);
  assert.equal(r.text, CARD);
  assert.equal(r.kept, true);
});

test("the ceiling is reported separately from what arrived", async () => {
  // Two different questions. A pack that arrived and was cut short is kept and
  // billed and announced; a ceiling hit before the first card costs the student
  // no pack (see the void below — the attempt itself stays on the meters).
  const withCards = await relay([delta(`${TITLE}\n${CARD}\n`), CEILING]);
  assert.deepEqual({ kept: withCards.kept, ceiling: withCards.ceiling }, { kept: true, ceiling: true });

  const without = await relay([delta(`${TITLE}\n{"t":"card","question":"What ha`), CEILING]);
  assert.deepEqual({ kept: without.kept, ceiling: without.ceiling }, { kept: false, ceiling: true });
});

test("an emit that throws stops the relay, and the relay still answers", async () => {
  // What /api/try's release now rests on. `controller.enqueue` throws once the
  // response stream has been cancelled — the visitor's connection going away —
  // and the route records that and releases their one lifetime demo. Two things
  // have to hold for that to work, and neither is obvious from the relay's
  // signature: the throw has to stop the read loop (there is nobody left to
  // send to), and it must not come out of `relayTextDeltas`, or the release
  // written below the call never runs and the demo is spent anyway.
  //
  // And stopping has to reach the provider. This fixture used to end on the
  // chunk that threw, so a relay that swallowed the throw and read on passed
  // it — which is what the relay did, paying for every token after the
  // visitor left. So there is pack after the throw here, one frame of it in
  // the same chunk, and the reader counts what it was asked for.
  const out: string[] = [];
  let calls = 0;
  let reads = 0;
  let cancels = 0;
  const chunks = [
    delta(`${TITLE}\n`),
    delta(`${CARD}\n`),
    delta(`${CARD}\n`) + delta(`${CARD}\n`),
    delta(`${CARD}\n`),
    frame({ type: "message_stop" }),
  ];
  const encoder = new TextEncoder();
  const reader = {
    async read() {
      if (reads < chunks.length) return { done: false, value: encoder.encode(chunks[reads++]) };
      return { done: true, value: undefined };
    },
    async cancel() {
      cancels += 1;
    },
  } as unknown as ReadableStreamDefaultReader<Uint8Array>;
  const r = await relayTextDeltas(
    reader,
    (t) => {
      calls += 1;
      // Exactly what a cancelled ReadableStream's controller throws, and it
      // goes on throwing: every enqueue after the cancel does.
      if (calls >= 3) throw new TypeError("Invalid state: Controller is already closed");
      out.push(t);
    },
    isKeptItem,
  );
  assert.equal(calls, 3, "the relay went on writing into a socket that had gone");
  assert.equal(reads, 3, "the relay went on reading the provider for a socket that had gone — every token after it is paid for");
  assert.equal(cancels, 1, "the relay stopped reading and left the provider writing — the request was never cancelled");
  // Hung up by us, so the model never finished. The routes tell this from a
  // provider that went away by their own record of the write that threw.
  assert.equal(r.finished, false, "a relay that hung up reports the pack as finished");
  assert.equal(out.join(""), `${TITLE}\n${CARD}\n`);
  // And the gap this closes, stated as an assertion: the relay's own answer is
  // "a pack was written", because that is all it can see. Whether it arrived is
  // the caller's to know, and on this route it is the difference between a
  // retry that works and "you have already used your free demo pack".
  assert.equal(r.kept, true, "the fixture stopped covering a drop after the first card");
});

test("a relay with no rule to apply charges nobody", async () => {
  // Both callers pass a rule now — /api/try started when a dropped stream was
  // found to be spending a visitor's one lifetime demo on nothing — so what
  // this holds is the default itself: a caller that asks no question must not
  // be answered as though a pack arrived. `kept` starting true would silently
  // bill every future caller that forgot the argument.
  const out: string[] = [];
  const r = await relayTextDeltas(readerOf([delta(`${TITLE}\n${CARD}\n`)]), (t) => out.push(t));
  assert.equal(out.join(""), `${TITLE}\n${CARD}\n`);
  assert.equal(r.kept, false);
});

/*
 * What nobody can read, said somewhere. A line with an unpaired quote used to
 * vanish from the pack without a count, a log line or a sign on screen, so a
 * model that did it on every other card read, from the outside, as a model
 * that wrote short packs. The relay is the one place every pack passes through
 * on the server, so it is where the count is logged — Vercel's runtime log is
 * where an operator will look — and the line carries a number and a model id,
 * never the model's text, which is the student's notes in other words.
 */

const STOP = frame({ type: "message_stop" });
const START = frame({ type: "message_start", message: { model: "claude-test-1" } });
/** Two lines that end inside a string, each with a word that must stay out of the log. */
const BROKEN_1 = '{"t":"card","question":"SECRET "WORD","answer":"A"}\n';
const BROKEN_2 = '{"t":"card","question":"PRIVATE "NOTE","answer":"B"}\n';

test("lines nobody can read are counted and logged once, with no content", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  // After the first kept card on purpose: the relay stops asking `keeps` there,
  // and a relay that stopped scanning there as well would count nothing.
  const r = await relay([START, delta(`${TITLE}\n${CARD}\n`), delta(BROKEN_1), delta(`${CARD}\n${BROKEN_2}`), delta(`${CARD}\n`), STOP]);
  assert.equal(r.kept, true);
  assert.equal(r.unreadable, 2, "a line that ended inside a string went uncounted");
  assert.equal(r.text, `${TITLE}\n${CARD}\n${BROKEN_1}${CARD}\n${BROKEN_2}${CARD}\n`, "the relay stopped passing on what it could not read");
  const lines = logged.mock.calls.map((c) => c.arguments.map(String).join(" "));
  assert.equal(lines.length, 1, `the count was logged ${lines.length} times`);
  assert.match(lines[0], /^\[sse-relay\] 2 objects in a claude-test-1 stream /);
  for (const word of ["SECRET", "WORD", "PRIVATE", "NOTE", "question", "card"]) {
    assert.ok(!lines[0].includes(word), `the log line carries the model's text: ${word}`);
  }
});

test("a stream that could all be read logs nothing", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const r = await relay([START, delta(`${TITLE}\n${CARD}\n${CARD}\n`), STOP]);
  assert.equal(r.unreadable, 0);
  assert.equal(logged.mock.calls.length, 0);
});

test("an object the cut left open is the cut's, not an unreadable one", async (t) => {
  // TRUNCATED_LINE and STOPPED_LINE already say so, to the student. Counting
  // the half card again would log every ceiling hit as a model that cannot
  // write JSON.
  const logged = t.mock.method(console, "error", () => {});
  const half = `${TITLE}\n${CARD}\n{"t":"card","question":"What ha`;
  const ceiling = await relay([delta(half), CEILING, STOP]);
  assert.deepEqual({ ceiling: ceiling.ceiling, unreadable: ceiling.unreadable }, { ceiling: true, unreadable: 0 });
  const dropped = await relay([delta(half)], true);
  assert.deepEqual({ finished: dropped.finished, unreadable: dropped.unreadable }, { finished: false, unreadable: 0 });
  assert.equal(logged.mock.calls.length, 0);
});

test("an object still open when the model says it is done is counted", async (t) => {
  // The other side of the cut: the model finished and left a depth open, with
  // no string to end at a newline. Only the end of the stream shows it.
  const logged = t.mock.method(console, "error", () => {});
  const r = await relay([delta(`${CARD}\n{"t":"step","step":1,"body":{"a":1\n`), STOP]);
  assert.equal(r.finished, true);
  assert.equal(r.unreadable, 1);
  assert.equal(logged.mock.calls.length, 1);
  assert.match(String(logged.mock.calls[0].arguments[0]), /^\[sse-relay\] 1 object in a model stream /);
});

/**
 * The names a route takes off `relayTextDeltas`.
 *
 * Read as a set rather than matched as a fixed arity, which the two assertions
 * below used to do — `const { kept, ceiling } = await relayTextDeltas` was
 * written into a regex, so adding a third field to `RelayResult` failed a rule
 * about billing that the third field could not affect. What both of them
 * actually need to know is whether the name their guard branches on came from
 * the relay or from somewhere else, and that is a membership question.
 */
function relayFields(route: string): string[] {
  const m = /const \{([^}]*)\} = await relayTextDeltas/.exec(route);
  return m ? m[1].split(",").map((n) => n.trim()).filter(Boolean) : [];
}

test("the route undoes the pack on the relay's answer, and asks it the shared question", () => {
  // PREMISE CHANGED, deliberately: this used to read `await refundRateLimit`.
  // The rule it held — the student is not charged a pack for a stream that
  // carried no step and no card — has not moved an inch and is still pinned
  // below. What moved is what "not charged" is allowed to mean. A refund
  // deletes the api_usage row, and that row is three meters at once: the free
  // plan's monthly packs, the per-minute burst cap, and the fair-use ceiling.
  // Deleting it gave back all three, which turned "hand the attempt back when
  // the output was empty" into a lever: source material that steers the model
  // into unkeepable output is an unmetered loop over an 8000-token Sonnet
  // call. `voidRateLimit` parks the row on a second route name instead, so the
  // pack comes off the student's count and the spend stays counted. Going back
  // to a refund here is the hole reopening, so that now fails too.
  const route = src(ROUTE);
  assert.match(route, /relayTextDeltas\(\s*upstream,[\s\S]*?isKeptItem,/, "the route stopped asking the shared question");
  const guard = /if \(!(\w+)\) await voidRateLimit/.exec(route);
  assert.ok(guard, "the streaming path stopped taking back the pack it never delivered");
  // PREMISE CHANGED (w33): every card now passes lib/card-repair between the
  // relay and the student, and a card about the pack itself is dropped there.
  // So what the student was sent is what the repair emitted, not what the relay
  // read — a pack whose only card was dropped reached them as no pack — and the
  // guard may stand on the repair's `kept`, provided the repair is the relay's
  // `emit` and applies the same `isKeptItem` (tests/card-repair.test.ts). What
  // still fails is a guard on anything else.
  const fromRepair = new RegExp(
    `const ${guard[1]} = (\\w+)\\.kept;`,
  ).exec(route);
  const repairFed =
    fromRepair !== null &&
    new RegExp(`const ${fromRepair[1]} = createCardRepairStream\\(`).test(route) &&
    new RegExp(`relayTextDeltas\\(\\s*upstream,\\s*\\(text\\) => ${fromRepair[1]}\\.push\\(text\\),`).test(route);
  assert.ok(
    relayFields(route).includes(guard[1]) || repairFed,
    "the undo is decided on something other than what the relay read",
  );
  assert.doesNotMatch(
    route,
    /if \(!\w+\) await refundRateLimit/,
    "the streaming path deletes the row again — that is the burst and fair-use caps, gone",
  );
  // Before the close, not after it — the same rule app/api/try/route.ts is held
  // to below, and for the same reason. This runtime can freeze the instance the
  // moment the response ends, so a write scheduled after `controller.close()`
  // is a write that may never land: the student charged a pack for the stream
  // that carried nothing. It costs the failure path one round trip and the
  // success path nothing at all.
  assert.ok(
    route.indexOf("await voidRateLimit") < route.indexOf("controller.close()"),
    "the pack is handed back after the response is allowed to end",
  );
});

test("only a request the model never answered gets the whole attempt back", () => {
  // The other half of the same rule, on the non-streaming branch. A refund is
  // honest exactly while nothing has been spent — we never reached Anthropic,
  // or Anthropic refused us. Once its answer is in our hands the tokens are
  // gone whatever the answer turned out to say, and every failure past that
  // point (no text, a `max_tokens` stop, a pack that coerced to nothing, a
  // `JSON.parse` that threw on prose the caller asked for) is caller-steerable.
  // So the flag, and so this: past the line that sets it, the only refund left
  // is the `else` of a fork that has already checked it.
  const route = src(ROUTE);
  const at = route.indexOf("answered = true");
  assert.ok(at > 0, "the route stopped recording whether the model ever answered");
  assert.ok(
    route.slice(0, at).includes("await refundRateLimit"),
    "nothing refunds a request that never got an answer out of the provider",
  );
  const tail = route.slice(at);
  assert.match(
    tail,
    /if \(answered\) await voidRateLimit\(user\.id, "generate"\);\s*else await refundRateLimit\(user\.id, "generate"\);/,
    "the catch stopped telling our failures apart from the answer's shape",
  );
  assert.equal(
    (tail.match(/await refundRateLimit/g) ?? []).length,
    (tail.match(/else await refundRateLimit/g) ?? []).length,
    "a failure after the model answered deletes the row again, ceilings and all",
  );
});

test("the demo releases the visitor's pack on the same answer, and does not refund it", () => {
  // The same question, a deliberately different answer. /api/generate hands
  // back a monthly pack; the demo cannot hand anything back, because the row
  // it would delete is also the hourly velocity ceiling and the global daily
  // ceiling that bound what this unauthenticated route can spend, and "refund
  // me when the output was empty" is then a lever worth pulling. So it clears
  // the lifetime identity off the row and leaves the row — `releaseDemo` in
  // lib/anon-quota.ts. A visitor whose stream died may try again; a script
  // looping on empty output still runs out of road.
  const route = src(TRY_ROUTE);
  assert.match(
    route,
    /relayTextDeltas\(\s*upstream,[\s\S]*?isKeptItem,/,
    "the demo stopped asking the shared question",
  );
  // PREMISE CHANGED: this was `if (!kept) await releaseDemo`, and the second
  // term is the reason. `kept` is computed from the text handed to the relay's
  // `emit`, so it proves the route *wrote* a usable card — not that anyone
  // received it. The case the release exists for is a backgrounded webview
  // going away mid-stream, and `kept` only catches that when it happens before
  // the first card; one card in, the visitor's one lifetime demo was spent on a
  // pack that went nowhere. The second term is `enqueue` throwing, which is the
  // runtime saying the stream was cancelled while there was still pack to send.
  //
  // PREMISE CHANGED again: a third term, for a provider that went away partway.
  // The page answers that with "please try again" under the cards that did
  // arrive — the catch a dropped connection lands in — and a retry the cap then
  // refuses is the sentence this release exists to stop. That term, and the
  // one way it must never be read, are held in tests/stream-stopped.test.ts.
  const guard = /if \(!(\w+) \|\| (\w+) \|\| \w+\) await releaseDemo/.exec(route);
  assert.ok(guard, "the demo stopped releasing a pack that was never written or never delivered");
  assert.ok(
    relayFields(route).includes(guard[1]),
    "the release is decided on something other than what the relay read",
  );
  assert.match(
    route,
    new RegExp(String.raw`catch \(error\) \{\s*${guard[2]} = true;\s*throw error;`),
    "the delivery half of the release is set by something other than a failed enqueue",
  );
  // Refused on, never released on. The stop notice reads the abort to tell a
  // provider that went away from a visitor who did, and that negation is the
  // only way the flag may appear.
  assert.doesNotMatch(
    route.replaceAll("!request.signal.aborted", ""),
    /signal\.aborted/,
    "an aborted request is also a visitor who read the whole pack and closed the tab — " +
    "releasing on that is a demo anyone can have as often as they like",
  );
  assert.doesNotMatch(
    route,
    /if \(!\w+\) await refundDemo/,
    "the demo deletes the row on an empty stream — that is both spend ceilings, gone",
  );
  // Before the close, not after it. This runtime can freeze the instance the
  // moment the response ends, and a write that never lands leaves the visitor
  // holding the refusal this exists to prevent.
  assert.ok(
    route.indexOf("await releaseDemo") < route.indexOf("controller.close()"),
    "the release is written after the response is allowed to end",
  );
});

test("the notice is written after the relay has finished reading", () => {
  // It is this route talking, not the model. A stream that carried nothing else
  // would otherwise bill itself for its own apology.
  const route = src(ROUTE);
  assert.ok(
    route.indexOf("await relayTextDeltas") < route.indexOf("encoder.encode(TRUNCATED_LINE)"),
    "the route's own notice can reach the counter that decides",
  );
});

test("neither route kept a second copy of the loop", () => {
  // It was written twice, and the copy in a route is what made it untestable.
  for (const rel of [ROUTE, "app/api/try/route.ts"]) {
    assert.doesNotMatch(src(rel), /content_block_delta/, `${rel} parses SSE frames of its own again`);
    assert.match(src(rel), /relayTextDeltas\(/, `${rel} stopped using the shared relay`);
  }
});

/** Split an argument list on the commas that aren't inside a nested call. */
function args(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let at = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) {
      out.push(list.slice(at, i));
      at = i + 1;
    }
  }
  out.push(list.slice(at));
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * Which accumulator on /upload becomes which column of the pack it saves.
 *
 * `packUpdate` takes its four values positionally and names them on the way
 * out, so this reads the call, the signature and the returned object literal
 * and composes them: `acc.cards` → the fourth argument → `flashcards` → the
 * `flashcards` column.
 */
function columnForAcc(page: string): Map<string, string> {
  const sig = /function packUpdate\(([\s\S]*?)\): PackUpdate \{\s*return \{([\s\S]*?)\};/.exec(page);
  assert.ok(sig, "/upload stopped building its pack in one place");
  const params = args(sig[1]).map((p) => p.split(":")[0].trim());
  // `{ title, study_guide: studyGuide, … }` — shorthand entries are both names.
  const columnOf = new Map<string, string>();
  for (const entry of args(sig[2])) {
    const [key, value] = entry.split(":").map((x) => x.trim());
    columnOf.set(value ?? key, key);
  }

  const call = /const pack = packUpdate\(([\s\S]*?)\);/.exec(page);
  assert.ok(call, "the generation path stopped building the pack it checks and saves");
  const out = new Map<string, string>();
  args(call[1]).forEach((arg, i) => {
    const field = /\bacc\.(\w+)\b/.exec(arg);
    const column = columnOf.get(params[i]);
    if (field && column) out.set(field[1], column);
  });
  return out;
}

test("the screen and the route agree on what an empty pack is", () => {
  // The drift this file exists for, held by reading the page rather than by
  // restating it. Which `t` values buy a pack is asked of `isKeptItem` by
  // probing it; which ones save the screen from throwing the attempt away is
  // asked of `isEmptyPack` the same way, with the item switch and `packUpdate`
  // supplying the two hops between them — `t` to accumulator to column. So
  // renaming either side, or moving a field from one column to another, fails
  // here instead of quietly costing packs.
  const page = src(PAGE);

  const fieldFor = new Map<string, string>();
  for (const m of page.matchAll(/obj\.t === "(\w+)"\)?\s*\{([\s\S]*?)\n {6}\}/g)) {
    const push = /acc\.(\w+)\.push\(/.exec(m[2]);
    if (push) fieldFor.set(m[1], push[1]);
  }
  assert.ok(fieldFor.size >= 3, "the item switch on /upload no longer reads like one");

  assert.match(
    page,
    /if \(isEmptyPack\(pack\)\) \{[\s\S]*?throw new UserFacingError/,
    "the screen stopped refusing an empty pack, or stopped asking the shared question",
  );

  const columns = columnForAcc(page);
  assert.deepEqual(
    [...fieldFor.values()].filter((f) => !columns.has(f)),
    [],
    "an accumulator the stream fills never reaches the pack that gets saved",
  );

  // Every branch whose arrival alone makes the screen keep the attempt is one
  // the route bills for, and every branch it tolerates losing is one the route
  // refunds.
  for (const [t, field] of fieldFor) {
    const buysAPack = isKeptItem({
      t,
      title: "Photosynthesis",
      step: 1,
      heading: "Light",
      content: "Photons hit.",
      term: "Thylakoid",
      definition: "A membrane.",
      question: "Q1",
      answer: "A1",
    });
    // A pack carrying one of this item and nothing else, in the column the
    // screen would have put it in. The item is a bare object because
    // `isEmptyPack` counts columns rather than reading inside them — what is
    // being asked here is which column carries the weight.
    const bare = { title: "Photosynthesis", study_guide: [], key_concepts: [], flashcards: [] };
    const pack = { ...bare, [columns.get(field)!]: [{}] } as unknown as StudyPack;
    const screenKeeps = !isEmptyPack(pack);
    assert.equal(
      buysAPack,
      screenKeeps,
      buysAPack
        ? `the route bills for a "${t}" the screen throws the whole pack away without`
        : `the screen keeps a pack made only of "${t}" and the route refunds it`,
    );
  }
});
