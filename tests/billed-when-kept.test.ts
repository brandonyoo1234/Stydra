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
import { TRUNCATED_LINE, TRUNCATED_T, isKeptItem } from "../lib/pack-stream";
import { relayTextDeltas } from "../lib/sse-relay";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => withoutComments(readFileSync(join(ROOT, rel), "utf8"));

const ROUTE = "app/api/generate/route.ts";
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

test("a card hiding behind a broken one is found at flush, not before", () => {
  // A quote the model never closed swallows everything after it, and it is only
  // once the stream ends that the scanner gives up on it and rescans — see
  // lib/jsonl-stream's salvage. Until then the buffer is holding a card that
  // did arrive, that the browser will render, and that the route would
  // otherwise hand back the charge for. The refund has to be decided after the
  // flush for the same reason the screen renders after one.
  let seen = false;
  const scan = createJsonObjectStream((o) => {
    if (isKeptItem(o)) seen = true;
  });
  scan.push(`{"t":"card","question":"un\n${CARD}`);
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
  // billed and announced; a ceiling hit before the first card is refunded.
  const withCards = await relay([delta(`${TITLE}\n${CARD}\n`), CEILING]);
  assert.deepEqual({ kept: withCards.kept, ceiling: withCards.ceiling }, { kept: true, ceiling: true });

  const without = await relay([delta(`${TITLE}\n{"t":"card","question":"What ha`), CEILING]);
  assert.deepEqual({ kept: without.kept, ceiling: without.ceiling }, { kept: false, ceiling: true });
});

test("a relay with no rule to apply charges nobody", async () => {
  // /api/try passes none: an unauthenticated demo paid for out of the API
  // budget, where "refund me when the output was empty" is the lever an abuser
  // pulls. It must not come back claiming a pack arrived.
  const out: string[] = [];
  const r = await relayTextDeltas(readerOf([delta(`${TITLE}\n${CARD}\n`)]), (t) => out.push(t));
  assert.equal(out.join(""), `${TITLE}\n${CARD}\n`);
  assert.equal(r.kept, false);
});

test("the route refunds on the relay's answer, and asks it the shared question", () => {
  const route = src(ROUTE);
  assert.match(route, /relayTextDeltas\(\s*upstream,[\s\S]*?isKeptItem,/, "the route stopped asking the shared question");
  const guard = /if \(!(\w+)\) await refundRateLimit/.exec(route);
  assert.ok(guard, "the streaming path stopped refunding");
  assert.match(
    route,
    new RegExp(`const \\{ ${guard[1]}, \\w+ \\} = await relayTextDeltas`),
    "the refund is decided on something other than what the relay read",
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

test("the screen and the route agree on what an empty pack is", () => {
  // The drift this file exists for, held by reading the page rather than by
  // restating it. Which `t` values buy a pack is asked of `isKeptItem` by
  // probing it, and which ones the screen keeps is read out of its own switch,
  // so renaming either side fails here instead of quietly costing packs.
  const page = src(PAGE);

  const fieldFor = new Map<string, string>();
  for (const m of page.matchAll(/obj\.t === "(\w+)"\)?\s*\{([\s\S]*?)\n {6}\}/g)) {
    const push = /acc\.(\w+)\.push\(/.exec(m[2]);
    if (push) fieldFor.set(m[1], push[1]);
  }
  assert.ok(fieldFor.size >= 3, "the item switch on /upload no longer reads like one");

  const empty = /if \(([^)]*\.length === 0[^)]*)\)\s*\{\s*throw new UserFacingError/.exec(page);
  assert.ok(empty, "the screen stopped refusing an empty pack");
  const refused = new Set([...empty[1].matchAll(/acc\.(\w+)\.length === 0/g)].map((m) => m[1]));
  assert.ok(refused.size > 0, "the emptiness check names no accumulator");
  // Every branch whose absence makes the screen throw is one the route bills
  // for, and every branch it tolerates losing is one the route refunds.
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
    assert.equal(
      buysAPack,
      refused.has(field),
      buysAPack
        ? `the route bills for a "${t}" the screen throws the whole pack away without`
        : `the screen keeps a pack made only of "${t}" and the route refunds it`,
    );
  }
});
