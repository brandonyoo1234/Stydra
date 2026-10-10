/**
 * The card repair, run where it has to run: inside /api/generate, on a stream
 * the model really wrote.
 *
 * tests/card-repair.test.ts holds lib/card-repair.ts to its cases one question
 * at a time. What it cannot show is that the route puts every card through it
 * before the student's screen sees the card — and so before /upload or /notes
 * saves it, since both save the items the stream carried — rather than
 * somewhere a student never looks. This replays a recorded generation from the
 * w32 live run (tests/fixtures/generate-er-wwi-1.json: 1,791 text deltas in the
 * order they arrived, 26 cards, six of them two questions and one about the
 * pack itself) through the real handler, with a stub Anthropic and a stub
 * Supabase, reads the body the way /upload reads it, and compares the cards
 * with the ones the offline evaluator made of the same stream.
 *
 * Nothing here calls a model or a database.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { POST } from "../app/api/generate/route";
import { createJsonObjectStream } from "../lib/jsonl-stream";
import { coerceCard, type Flashcard } from "../lib/pack-shape";
import { isMetaCard, repairCards } from "../lib/card-repair";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Fixture = {
  deltas: string[];
  recordedCards: number;
  offline: { trimmed: number; dropped: number; cards: Flashcard[] };
};
const FIXTURE: Fixture = JSON.parse(
  readFileSync(`${import.meta.dirname}/fixtures/generate-er-wwi-1.json`, "utf8"),
);

/**
 * The w22 two-question patterns, as every run since has counted them (w32's
 * live.mts, and the w33 evaluator). A regex, so it both misses some two-part
 * cards and flags a few that are one — which is why the ship decision rests
 * on a blind read and this is only the floor: no card that trips it may reach
 * the student from a stream this recording is.
 */
const TWO_Q = [
  /\?.*\?/,
  /？.*？/,
  /,?\s+and\s+(why|how|what|which|when|where|who|whose)\b/i,
  /\b(and|then)\s+(explain|describe|state|name|give|identify|outline|list)\b/i,
  /(并|同时|再)(说明|解释|指出|写出|举例)/,
  /是什么.{0,20}(为什么|如何|怎样)/,
];
const twoQ = (q: string) => TWO_Q.some((r) => r.test(q));

/** Every card in a JSONL text, read with /upload's parser and coercer. */
function cardsOf(text: string): Flashcard[] {
  const cards: Flashcard[] = [];
  const items = createJsonObjectStream((obj) => {
    const o = obj as { t?: unknown };
    if (o && typeof o === "object" && o.t === "card") {
      const card = coerceCard(o);
      if (card) cards.push(card);
    }
  });
  items.push(text);
  items.flush();
  return cards;
}

/** How many items of type `t` a JSONL text carries. */
function countOf(text: string, t: string): number {
  let n = 0;
  const items = createJsonObjectStream((obj) => {
    if ((obj as { t?: unknown })?.t === t) n++;
  });
  items.push(text);
  items.flush();
  return n;
}

const RAW = FIXTURE.deltas.join("");

// ── Stub provider and database ─────────────────────────────────────────────

const STUDENT = "77777777-7777-4777-8777-777777777777";
const frame = (obj: unknown) => `event: x\ndata: ${JSON.stringify(obj)}\n\n`;
const START = frame({ type: "message_start", message: { model: "claude-sonnet-4-6", usage: { input_tokens: 131 } } });
const END_TURN = frame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 4351 } });
const STOP = frame({ type: "message_stop" });
const deltaFrame = (text: string) => frame({ type: "content_block_delta", delta: { type: "text_delta", text } });

/** What the stub provider streams next, or answers whole when not streamed. */
let deltas: string[] = [];
let wholeText = "";
let voids = 0;
let server: Server;
const realFetch = globalThis.fetch;

function answer(init?: RequestInit): Response {
  const asked = JSON.parse(String(init?.body ?? "{}")) as { stream?: boolean };
  if (!asked.stream) {
    return Response.json({
      model: "claude-sonnet-4-6",
      stop_reason: "end_turn",
      content: [{ type: "text", text: wholeText }],
      usage: { input_tokens: 131, output_tokens: 4351 },
    });
  }
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(encoder.encode(START));
      // One network chunk per recorded delta, in the recorded order, so a card
      // arrives split across chunks exactly where the model split it.
      for (const d of deltas) c.enqueue(encoder.encode(deltaFrame(d)));
      c.enqueue(encoder.encode(END_TURN + STOP));
      c.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "Content-Type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    req.resume();
    if (url.startsWith("/auth/v1/user")) {
      return json(200, { id: STUDENT, email: "repair@school.test", aud: "authenticated" });
    }
    if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "free" }]);
    if (url.startsWith("/rest/v1/api_usage")) {
      // No pack before this one. The recording is a Pro-size pack (25 cards
      // once repaired), which on a free account is the first pack and no
      // other: since tests/card-repair-bounds.test.ts a later free pack is
      // held to ten, and would lose fifteen of the cards compared below.
      if (method === "HEAD") return json(200, [], { "Content-Range": "*/0" });
      if (method === "POST") return json(201, []);
      if (method === "PATCH") {
        voids++;
        return json(204, []);
      }
      if (method === "DELETE") return json(204, []);
      return json(200, [{ id: 42 }]);
    }
    return json(200, []);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return url.startsWith("https://api.anthropic.com/") ? answer(init) : realFetch(input, init);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

/** One generation through the real handler; the body as the student's screen got it. */
async function generate(stream: boolean): Promise<{ status: number; text: string }> {
  voids = 0;
  const quiet = { error: console.error, log: console.log };
  console.log = () => {};
  console.error = () => {};
  try {
    const res = await POST(
      new Request("https://stydra.test/api/generate", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: JSON.stringify({ topic: "The causes of World War I", stream, language: "en" }),
      }),
    );
    const text = await res.text();
    // The void is awaited before the close, so it has landed by now.
    return { status: res.status, text };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
  }
}

// ── The recording is what it says it is ────────────────────────────────────

test("the recorded stream carries the defects the repair is for", () => {
  const raw = cardsOf(RAW);
  assert.equal(raw.length, FIXTURE.recordedCards, "the fixture's deltas no longer rebuild the recorded pack");
  assert.ok(raw.filter((c) => twoQ(c.question)).length >= 5, "the recording has too few two-question cards to test a repair on");
  assert.equal(raw.filter(isMetaCard).length, 1, "the recording's card about the pack itself is gone");
  assert.equal(FIXTURE.offline.dropped, 1);
  assert.ok(FIXTURE.offline.trimmed >= 5);
});

// ── Streaming: what /upload and /notes show and save ───────────────────────

test("the streamed pack's cards are the offline repair's cards, in order", async () => {
  deltas = FIXTURE.deltas;
  const { status, text } = await generate(true);
  assert.equal(status, 200);
  const sent = cardsOf(text);
  assert.deepEqual(sent, FIXTURE.offline.cards, "the route sent cards other than the ones the repair makes of this stream");
  assert.deepEqual(sent, repairCards(cardsOf(RAW)), "the route's cards and the library's repair of the same text disagree");
  assert.equal(sent.length, FIXTURE.recordedCards - 1, "a card was lost that was not the one about the pack");
});

test("no card on the stream trips a two-question pattern, and none is about the pack", async () => {
  deltas = FIXTURE.deltas;
  const { text } = await generate(true);
  const sent = cardsOf(text);
  assert.deepEqual(sent.filter((c) => twoQ(c.question)).map((c) => c.question), []);
  assert.deepEqual(sent.filter(isMetaCard), []);
});

test("an answer reaches the student exactly as the model wrote it", async () => {
  deltas = FIXTURE.deltas;
  const sent = cardsOf((await generate(true)).text);
  const written = new Set(cardsOf(RAW).map((c) => c.answer));
  for (const card of sent) assert.ok(written.has(card.answer), `an answer was changed: ${card.answer.slice(0, 60)}`);
});

test("the title, steps and concepts pass through untouched", async () => {
  deltas = FIXTURE.deltas;
  const { text } = await generate(true);
  for (const t of ["title", "step", "concept"]) {
    assert.equal(countOf(text, t), countOf(RAW, t), `the stream lost or gained a ${t}`);
  }
});

test("a whole pack streamed is billed, and nothing is voided", async () => {
  deltas = FIXTURE.deltas;
  await generate(true);
  assert.equal(voids, 0, "a pack the student received was handed back");
});

test("a pack whose only card was about the pack is not billed as a pack", async () => {
  // The repair drops the card, so the student is sent a title and nothing
  // else — which /upload refuses as an empty pack. The route has to agree, or
  // the student is told it failed while one of three monthly packs stays spent.
  const meta = cardsOf(RAW).find(isMetaCard);
  assert.ok(meta);
  deltas = ['{"t":"title","title":"Causes of World War I"}\n', `${JSON.stringify({ t: "card", ...meta })}\n`];
  const { text } = await generate(true);
  assert.deepEqual(cardsOf(text), []);
  assert.equal(voids, 1, "the student was charged for a pack whose only card never reached them");
});

// ── Not streamed: the same repair on the one-object answer ─────────────────

/** The recording's pack as the non-streaming contract's single object. */
function wholePack(cards: Flashcard[]): string {
  return JSON.stringify({
    title: "Causes of World War I",
    study_guide: [{ step: 1, heading: "The alliance system", content: "Two blocs formed before 1914." }],
    key_concepts: [{ term: "Militarism", definition: "Building up and glorifying armed forces." }],
    flashcards: cards,
  });
}

test("a pack asked for whole gets the same repaired cards", async () => {
  wholeText = wholePack(cardsOf(RAW));
  const { status, text } = await generate(false);
  assert.equal(status, 200);
  const pack = JSON.parse(text) as { flashcards: Flashcard[] };
  assert.deepEqual(pack.flashcards, FIXTURE.offline.cards);
});

test("the sample pack goes through the same repair on its way out", () => {
  // Read off the source, because no behaviour can show it today: every
  // locale's sample is written one ask to a card (tests/card-repair.test.ts
  // holds that), so the repair returns it unchanged and a sample that skipped
  // it would stream the same bytes. The next edit to a sample is what this is
  // for — a two-part card written into one would otherwise reach every new
  // student's first pack untouched.
  const text = withoutComments(src("app/api/generate/route.ts"));
  const start = text.indexOf("async function samplePackResponse(");
  assert.ok(start >= 0, "the sample pack's response moved");
  const body = text.slice(start, text.indexOf("\nexport async function POST(", start));
  const m = /const (\w+) = \{ \.\.\.(\w+), flashcards: repairCards\(\2\.flashcards\) \};/.exec(body);
  assert.ok(m, "the sample pack's cards no longer pass the repair");
  const [, repaired, raw] = m;
  assert.match(body, new RegExp(`Response\\.json\\(${repaired},`), "the whole sample is answered with other cards than the repaired ones");
  assert.match(body, new RegExp(`\\.\\.\\.${repaired}\\.flashcards\\.map\\(`), "the streamed sample carries other cards than the repaired ones");
  assert.doesNotMatch(body, new RegExp(`\\b${raw}\\.flashcards\\.map\\(`), "the streamed sample carries the unrepaired cards");
});

test("a whole pack whose only card was about the pack is refused as empty", async () => {
  const meta = cardsOf(RAW).find(isMetaCard);
  assert.ok(meta);
  wholeText = JSON.stringify({ title: "Causes of World War I", study_guide: [], key_concepts: [], flashcards: [meta] });
  const { status } = await generate(false);
  assert.notEqual(status, 200, "a pack with nothing to study was handed back as a pack");
  assert.equal(voids, 1);
});
