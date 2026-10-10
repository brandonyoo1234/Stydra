/**
 * A pack never holds the same card twice, or more cards than the plan builds.
 *
 * The card count used to live in the prompt and nowhere else: "build exactly
 * 10 flashcards" is a request, and whatever the model answered with was sent,
 * saved and billed. Ten copies of one card were ten cards to rate. Twelve cards
 * on a free pack were twelve saved — and the padlock offer under a free pack is
 * keyed on the deck holding exactly the free number (lib/upload-offer-truth),
 * while the pack page says "built at Pro size" above it, so an overshoot gave
 * Pro's size away and switched off the one place the cut is sold.
 *
 * Held here at both levels: lib/card-repair.ts one stream at a time, and the
 * real /api/generate handler on a canned provider stream with a stub Supabase.
 * Nothing here calls a model or a database.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { POST } from "../app/api/generate/route";
import { createCardRepairStream, repairCards } from "../lib/card-repair";
import { createJsonObjectStream } from "../lib/jsonl-stream";
import { coerceCard, type Flashcard } from "../lib/pack-shape";
import { PLAN_CARDS } from "../lib/plan";
import { claimsCutCards } from "../lib/upload-offer-truth";

const card = (i: number): Flashcard => ({
  question: `What is thing number ${i}?`,
  answer: `Answer number ${i} is this`,
});
const line = (c: Flashcard) => `${JSON.stringify({ t: "card", ...c })}\n`;
const cards = (n: number, from = 0) => Array.from({ length: n }, (_, i) => card(from + i));

type Item = { t?: string; question?: string; answer?: string };

/** A JSONL text through the repair stream, in chunks that split its lines. */
function run(text: string, opts?: { maxCards?: number }) {
  const out: Item[] = [];
  const stream = createCardRepairStream((l) => out.push(JSON.parse(l) as Item), opts);
  for (let i = 0; i < text.length; i += 37) stream.push(text.slice(i, i + 37));
  stream.flush({});
  return { stream, out, cards: out.filter((o) => o.t === "card") };
}

// ── The stream: the same card once ─────────────────────────────────────────

test("ten copies of one card are one card", () => {
  const { stream, cards: sent } = run(Array.from({ length: 10 }, () => line(card(1))).join(""));
  assert.equal(sent.length, 1);
  assert.equal(stream.duplicates, 9);
  assert.equal(stream.kept, true);
});

test("ten distinct cards are ten cards", () => {
  const { stream, cards: sent } = run(cards(10).map(line).join(""));
  assert.equal(sent.length, 10);
  assert.equal(stream.duplicates, 0);
  assert.equal(stream.over, 0);
});

test("a copy that differs only in case and spacing is the same card", () => {
  const text =
    line({ question: "What is osmosis?", answer: "Water moving across a membrane." }) +
    line({ question: "  what  is\tOSMOSIS? ", answer: "water moving   across a membrane.\n" });
  const { cards: sent } = run(text);
  assert.deepEqual(sent, [{ t: "card", question: "What is osmosis?", answer: "Water moving across a membrane." }]);
});

test("the same question with a different answer is another card", () => {
  const text =
    line({ question: "Name a cause of World War I.", answer: "The alliance system." }) +
    line({ question: "Name a cause of World War I.", answer: "Militarism." });
  assert.equal(run(text).cards.length, 2);
});

test("a question and an answer are not run together into one key", () => {
  // "x|y" + "z" and "x" + "y|z" are two cards, whatever stands between the
  // two sides of the key: a bar, a NUL, a tab, or the pair's own `","`.
  for (const sep of ["|", "\u0000", "\t", '","', "\n", " "]) {
    const text =
      line({ question: `Define x${sep}y`, answer: "z" }) + line({ question: "Define x", answer: `y${sep}z` });
    assert.equal(run(text).cards.length, 2, `run together across ${JSON.stringify(sep)}`);
  }
});

test("a copy that arrives when the pack is full is counted as a copy", () => {
  const { stream, cards: sent } = run([...cards(10), card(0)].map(line).join(""), { maxCards: 10 });
  assert.equal(sent.length, 10);
  assert.equal(stream.duplicates, 1);
  assert.equal(stream.over, 0);
});

test("two cards that the repair trims to the same card are one card", () => {
  const text =
    line({ question: "What was the blank cheque, and why did it matter?", answer: "Germany's promise to back Austria." }) +
    line({ question: "What was the blank cheque?", answer: "Germany's promise to back Austria." });
  const { cards: sent } = run(text);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].question, "What was the blank cheque?");
});

test("a pack whose cards were all copies still went out as a pack of one", () => {
  const { stream, cards: sent } = run(line(card(1)) + line(card(1)));
  assert.equal(sent.length, 1);
  assert.equal(stream.kept, true);
});

// ── The stream: no more cards than asked for ───────────────────────────────

test("twelve cards on a ten-card pack are ten, the first ten", () => {
  const { stream, cards: sent } = run(cards(12).map(line).join(""), { maxCards: PLAN_CARDS.free });
  assert.equal(sent.length, PLAN_CARDS.free);
  assert.deepEqual(sent.map((c) => c.question), cards(10).map((c) => c.question));
  assert.equal(stream.over, 2);
  assert.equal(
    claimsCutCards({ studyable: sent.length, fromTopic: false }),
    true,
    "a free pack the model overshot no longer reads as the free size",
  );
});

test("two hundred cards on a Pro pack are twenty-five", () => {
  const { stream, cards: sent } = run(cards(200).map(line).join(""), { maxCards: PLAN_CARDS.pro });
  assert.equal(sent.length, 25);
  assert.equal(stream.over, 175);
});

test("a Max pack has no ceiling, and neither has a stream given none", () => {
  assert.equal(run(cards(12).map(line).join(""), { maxCards: Infinity }).cards.length, 12);
  assert.equal(run(cards(12).map(line).join("")).cards.length, 12);
  assert.equal(run(cards(12).map(line).join(""), {}).cards.length, 12);
  assert.equal(run(cards(12).map(line).join(""), { maxCards: NaN }).cards.length, 12);
});

test("a copy does not spend a place in the pack", () => {
  // Nine cards, the ninth again, then two more: ten distinct cards in a
  // ten-card pack, and the one left out is the eleventh distinct one.
  const text = [...cards(9), card(8), ...cards(2, 9)].map(line).join("");
  const { stream, cards: sent } = run(text, { maxCards: 10 });
  assert.deepEqual(sent.map((c) => c.question), cards(10).map((c) => c.question));
  assert.equal(stream.duplicates, 1);
  assert.equal(stream.over, 1);
});

test("a card about the pack does not spend a place either", () => {
  const meta = { question: "What does this card cover?", answer: "Nothing." };
  const text = [meta, ...cards(10)].map(line).join("");
  const { stream, cards: sent } = run(text, { maxCards: 10 });
  assert.equal(sent.length, 10);
  assert.equal(stream.dropped, 1);
  assert.equal(stream.over, 0);
});

test("steps, concepts and the title pass a full pack untouched", () => {
  const title = '{"t":"title","title":"Things"}\n';
  const step = (i: number) => `${JSON.stringify({ t: "step", step: i, heading: "Same heading", content: "Same content" })}\n`;
  const concept = `${JSON.stringify({ t: "concept", term: "Thing", definition: "A thing." })}\n`;
  // Identical steps and concepts, and all of them after the last card allowed.
  const text = title + cards(3).map(line).join("") + step(1) + step(1) + concept + concept + concept;
  const { out } = run(text, { maxCards: 2 });
  assert.equal(out.filter((o) => o.t === "card").length, 2);
  assert.equal(out.filter((o) => o.t === "step").length, 2);
  assert.equal(out.filter((o) => o.t === "concept").length, 3);
  assert.equal(out.filter((o) => o.t === "title").length, 1);
});

test("a pack that held nothing but cards past a ceiling of none was not kept", () => {
  const { stream, cards: sent } = run(cards(3).map(line).join(""), { maxCards: 0 });
  assert.equal(sent.length, 0);
  assert.equal(stream.kept, false, "a skipped card counted as a card the student received");
  assert.equal(stream.over, 3);
});

// ── The finished pack: the same two bounds ─────────────────────────────────

test("repairCards drops a copy and stops at the ceiling, order kept", () => {
  assert.equal(repairCards(Array.from({ length: 10 }, () => card(1))).length, 1);
  assert.equal(repairCards(cards(10)).length, 10);
  assert.deepEqual(repairCards(cards(12), { maxCards: 10 }), cards(10));
  assert.equal(repairCards(cards(12), { maxCards: Infinity }).length, 12);
  assert.equal(repairCards(cards(12)).length, 12);
  assert.deepEqual(repairCards([...cards(9), card(8), ...cards(2, 9)], { maxCards: 10 }), cards(10));
});

test("repairCards and the stream make the same pack of the same cards", () => {
  const messy = [...cards(4), card(2), { question: " WHAT IS THING NUMBER 0? ", answer: "answer number 0 is this" }, ...cards(9, 4)];
  for (const maxCards of [3, 10, Infinity]) {
    const streamed = run(messy.map(line).join(""), { maxCards }).cards.map(({ question, answer }) => ({ question, answer }));
    assert.deepEqual(repairCards(messy, { maxCards }), streamed, `disagree at ${maxCards}`);
  }
});

// ── The route: a canned provider stream through the real handler ───────────

const STUDENT = "88888888-8888-4888-8888-888888888888";
const frame = (obj: unknown) => `event: x\ndata: ${JSON.stringify(obj)}\n\n`;
const START = frame({ type: "message_start", message: { model: "claude-sonnet-4-6", usage: { input_tokens: 131 } } });
const END_TURN = frame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 900 } });
const STOP = frame({ type: "message_stop" });
const deltaFrame = (text: string) => frame({ type: "content_block_delta", delta: { type: "text_delta", text } });

/** What the stub provider writes next, the caller's plan, and packs built before. */
let modelCards: Flashcard[] = [];
let plan = "free";
let packsBefore = 1;
let voids = 0;
let server: Server;
const realFetch = globalThis.fetch;

const TITLE = '{"t":"title","title":"Things"}\n';
const STEP = '{"t":"step","step":1,"heading":"Things","content":"There are things."}\n';

function answer(init?: RequestInit): Response {
  const asked = JSON.parse(String(init?.body ?? "{}")) as { stream?: boolean };
  if (!asked.stream) {
    return Response.json({
      model: "claude-sonnet-4-6",
      stop_reason: "end_turn",
      content: [
        {
          type: "text",
          text: JSON.stringify({
            title: "Things",
            study_guide: [{ step: 1, heading: "Things", content: "There are things." }],
            key_concepts: [{ term: "Thing", definition: "A thing." }],
            flashcards: modelCards,
          }),
        },
      ],
      usage: { input_tokens: 131, output_tokens: 900 },
    });
  }
  const text = TITLE + STEP + modelCards.map(line).join("");
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(encoder.encode(START));
      for (let i = 0; i < text.length; i += 23) c.enqueue(encoder.encode(deltaFrame(text.slice(i, i + 23))));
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
      return json(200, { id: STUDENT, email: "bounds@school.test", aud: "authenticated" });
    }
    if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan }]);
    if (url.startsWith("/rest/v1/api_usage")) {
      if (method === "HEAD") {
        return json(200, [], { "Content-Range": packsBefore ? `0-0/${packsBefore}` : "*/0" });
      }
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

/** Every card in a JSONL text, read with /upload's parser and coercer. */
function cardsOf(text: string): Flashcard[] {
  const found: Flashcard[] = [];
  const items = createJsonObjectStream((obj) => {
    const o = obj as { t?: unknown };
    if (o && typeof o === "object" && o.t === "card") {
      const c = coerceCard(o);
      if (c) found.push(c);
    }
  });
  items.push(text);
  items.flush();
  return found;
}

type Scene = { plan: string; packsBefore: number; cards: Flashcard[]; stream: boolean };

/** One generation through the real handler: the cards the student's screen got. */
async function generate(scene: Scene): Promise<{ status: number; firstPack: string | null; cards: Flashcard[]; text: string }> {
  ({ plan, packsBefore } = scene);
  modelCards = scene.cards;
  voids = 0;
  const quiet = { error: console.error, log: console.log };
  console.log = () => {};
  console.error = () => {};
  try {
    const res = await POST(
      new Request("https://stydra.test/api/generate", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: JSON.stringify({ topic: "Things and their numbers", stream: scene.stream, language: "en" }),
      }),
    );
    const text = await res.text();
    const sent = scene.stream ? cardsOf(text) : ((JSON.parse(text) as { flashcards?: Flashcard[] }).flashcards ?? []);
    return { status: res.status, firstPack: res.headers.get("X-First-Pack"), cards: sent, text };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
  }
}

for (const stream of [true, false]) {
  const how = stream ? "streamed" : "asked for whole";

  test(`${how}: a free pack the model wrote twelve cards for holds ten`, async () => {
    const got = await generate({ plan: "free", packsBefore: 1, cards: cards(12), stream });
    assert.equal(got.status, 200);
    assert.equal(got.firstPack, "0");
    assert.deepEqual(got.cards, cards(10));
    assert.equal(claimsCutCards({ studyable: got.cards.length, fromTopic: false }), true);
    assert.equal(voids, 0, "a pack the student received was handed back");
  });

  test(`${how}: a free account's first pack holds up to Pro's twenty-five`, async () => {
    const got = await generate({ plan: "free", packsBefore: 0, cards: cards(30), stream });
    assert.equal(got.status, 200);
    assert.equal(got.firstPack, "1");
    assert.deepEqual(got.cards, cards(PLAN_CARDS.pro));
  });

  test(`${how}: a Pro pack holds twenty-five and a Max pack every card written`, async () => {
    const pro = await generate({ plan: "pro", packsBefore: 4, cards: cards(40), stream });
    assert.deepEqual(pro.cards, cards(25));
    const max = await generate({ plan: "max", packsBefore: 4, cards: cards(40), stream });
    assert.deepEqual(max.cards, cards(40));
  });

  test(`${how}: ten copies of one card reach the student as one`, async () => {
    const got = await generate({ plan: "free", packsBefore: 1, cards: Array.from({ length: 10 }, () => card(1)), stream });
    assert.equal(got.status, 200);
    assert.deepEqual(got.cards, [card(1)]);
    assert.equal(voids, 0);
  });

  test(`${how}: a pack under its size is sent as written`, async () => {
    const got = await generate({ plan: "free", packsBefore: 1, cards: cards(7), stream });
    assert.deepEqual(got.cards, cards(7));
  });
}

test("streamed: the step and the title of an overshot pack still arrive", async () => {
  const got = await generate({ plan: "free", packsBefore: 1, cards: cards(12), stream: true });
  assert.ok(got.text.includes('"t":"title"'));
  assert.ok(got.text.includes('"t":"step"'));
});
