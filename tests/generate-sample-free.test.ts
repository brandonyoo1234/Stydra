/**
 * The sample notes cost nothing on /api/generate either.
 *
 * /try and /upload stopped sending the sample to the model in Session 40: /api/try
 * answers it from lib/demo-packs, and /upload's sample button opens the pack the
 * account already holds. Neither reaches a bundle a student loaded before that
 * deploy. An /upload tab opened yesterday still has the old button, which pastes
 * the four paragraphs into the box and streams them through /api/generate — a
 * full Sonnet run of notes we wrote, whose pack already exists, and one of a free
 * account's three packs this month. A student can also paste the sample in by
 * hand, from any locale's page, with a phone's line breaks.
 *
 * So the route answers the sample itself, however it was spaced and in whichever
 * locale it was written: the whole ready-made pack, as the stream the screen
 * already reads (or the JSON a non-streaming caller reads), before the plan is
 * read, the quota is charged or the model is called. The old bundle saves what
 * arrives under the title it arrived with, which is the sample's, and a pack
 * under that title is not counted as the student's own (lib/own-pack-count). One
 * word changed and they are the student's notes, and the model runs as before.
 *
 * Supabase is a local server that answers every request and records it; the
 * model is a fetch stub that counts its calls. Nothing leaves the process.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { EN_SAMPLE_NOTES, sampleNotes } from "../lib/demo-packs/sample-notes";
import { SAMPLE_PACK_TITLES, isSamplePackTitle } from "../lib/demo-packs/titles";
import { demoPack } from "../lib/demo-pack";
import { createJsonObjectStream } from "../lib/jsonl-stream";
import {
  coerceCard,
  coerceConcept,
  coerceStep,
  coerceTitle,
  isEmptyPack,
  type StudyPack,
} from "../lib/pack-shape";
import { STOPPED_T, TRUNCATED_T } from "../lib/pack-stream";
import { samplePackLocale } from "../lib/sample-match";

const STUDENT = "5a5a5a5a-5a5a-4a5a-8a5a-5a5a5a5a5a5a";

let rest: string[] = [];
let anthropic = 0;
let server: Server;
const realFetch = globalThis.fetch;

const frame = (obj: unknown) => `event: x\ndata: ${JSON.stringify(obj)}\n\n`;
const ANSWER = [
  frame({ type: "message_start", message: { model: "claude-sonnet-4-6", usage: { input_tokens: 900 } } }),
  frame({
    type: "content_block_delta",
    delta: { type: "text_delta", text: '{"t":"title","title":"Stub"}\n{"t":"card","question":"Q1","answer":"A1"}\n' },
  }),
  frame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 40 } }),
  frame({ type: "message_stop" }),
].join("");
const STUB_PACK = {
  title: "Stub",
  study_guide: [{ step: 1, heading: "H", content: "C." }],
  key_concepts: [],
  flashcards: [{ question: "Q1", answer: "A1" }],
};

type Post = (req: Request) => Promise<Response>;
let POST: Post;
let buildGenerateRequest: (input: {
  notes?: string;
  topic?: string;
  plan: string | null;
  firstPack: boolean;
  language: unknown;
  stream: boolean;
}) => string;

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
      return json(200, { id: STUDENT, email: "sample@school.test", aud: "authenticated" });
    }
    rest.push(`${method} ${url.split("?")[0]}`);
    if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "free" }]);
    if (url.startsWith("/rest/v1/api_usage")) {
      if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
      if (method === "POST") return json(201, []);
      if (method === "PATCH" || method === "DELETE") return json(204, []);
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
    if (url.startsWith("http://127.0.0.1:")) return realFetch(input, init);
    if (url.startsWith("https://api.anthropic.com/")) {
      anthropic++;
      if (JSON.parse(String(init?.body)).stream === true) {
        return new Response(ANSWER, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      return Response.json({
        model: "claude-sonnet-4-6",
        stop_reason: "end_turn",
        usage: { input_tokens: 900, output_tokens: 40 },
        content: [{ type: "text", text: JSON.stringify(STUB_PACK) }],
      });
    }
    throw new Error(`test: blocked request to ${url}`);
  }) as typeof fetch;

  const route = await import("../app/api/generate/route");
  POST = route.POST as Post;
  buildGenerateRequest = route.buildGenerateRequest;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

async function sampleText(locale: Locale): Promise<string> {
  return locale === "en" ? EN_SAMPLE_NOTES : ((await sampleNotes(locale)) as string);
}

/** One request, read to its end, with what it made the model and the database do. */
async function generate(body: Record<string, unknown>) {
  rest = [];
  const calls = anthropic;
  const quiet = { error: console.error, log: console.log, warn: console.warn };
  console.error = () => {};
  console.log = () => {};
  console.warn = () => {};
  try {
    const res = await POST(
      new Request("https://stydra.test/api/generate", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    const text = await res.text();
    return { res, text, model: anthropic - calls, rest: [...rest] };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
    console.warn = quiet.warn;
  }
}

/**
 * What an /upload bundle makes of a streamed body: its parser, its switch on `t`
 * and its coercions (app/upload/page.tsx `handleItem`), and the two flags it
 * reads after the flush.
 */
function asUploadReadsIt(body: string): { pack: StudyPack; stopped: boolean; truncated: boolean } {
  const pack: StudyPack = { title: "", study_guide: [], key_concepts: [], flashcards: [] };
  let stopped = false;
  let truncated = false;
  const stream = createJsonObjectStream((parsed: unknown) => {
    const obj = parsed as { t?: unknown; title?: unknown } | null;
    if (!obj || typeof obj !== "object") return;
    if (obj.t === "title") pack.title = coerceTitle(obj.title, "");
    else if (obj.t === "step") {
      const step = coerceStep(obj, pack.study_guide.length);
      if (step) pack.study_guide.push(step);
    } else if (obj.t === "concept") {
      const concept = coerceConcept(obj);
      if (concept) pack.key_concepts.push(concept);
    } else if (obj.t === "card") {
      const card = coerceCard(obj);
      if (card) pack.flashcards.push(card);
    } else if (obj.t === TRUNCATED_T) truncated = true;
    else if (obj.t === STOPPED_T) stopped = true;
  });
  stream.push(body);
  stream.flush();
  return { pack, stopped, truncated };
}

const ways = (text: string): Record<string, string> => ({
  exact: text,
  crlf: text.replace(/\n/g, "\r\n"),
  "double spaces": `  ${text.replace(/ /g, "  ")}\n\n`,
});

test("the sample, streamed, in every locale and however it was spaced, is the whole sample pack with no model call and no charge", async () => {
  for (const locale of LOCALES) {
    const text = await sampleText(locale);
    for (const page of ["en", locale] as Locale[]) {
      for (const [way, notes] of Object.entries(ways(text))) {
        const label = `${locale} sample (${way}) on a ${page} page`;
        const r = await generate({ notes, stream: true, language: page });
        assert.equal(r.res.status, 200, `${label}: ${r.res.status} ${r.text.slice(0, 200)}`);
        assert.equal(r.model, 0, `${label}: the model was called`);
        assert.deepEqual(r.rest, [], `${label}: the plan, quota or meter was read or written`);
        assert.equal(r.res.headers.get("X-First-Pack"), "0", `${label}: the sample was announced as the student's first pack`);
        assert.match(r.res.headers.get("content-type") ?? "", /^text\/plain/, `${label}: not the stream's content type`);

        const got = asUploadReadsIt(r.text);
        const want = await demoPack(samplePackLocale(locale, page));
        assert.deepEqual(got.pack, want, `${label}: not the ready-made pack, whole, as the screen reads it`);
        assert.equal(got.stopped, false, `${label}: said it stopped partway`);
        assert.equal(got.truncated, false, `${label}: said it hit a ceiling`);
        assert.equal(isEmptyPack(got.pack), false, `${label}: the screen would call this empty`);
        assert.equal(got.pack.title, SAMPLE_PACK_TITLES[samplePackLocale(locale, page)], `${label}: saved under a title the quota counts`);
        assert.ok(isSamplePackTitle(got.pack.title), `${label}: saved as the student's own pack`);
      }
    }
  }
});

test("the sample in the notes' language on an English page, and in the page's language elsewhere", async () => {
  // The same rule /api/try and /upload use (samplePackLocale), pinned here on
  // the two cases that tell the branches apart.
  const fr = await generate({ notes: await sampleText("fr"), stream: true, language: "en" });
  assert.equal(asUploadReadsIt(fr.text).pack.title, SAMPLE_PACK_TITLES.fr);
  const onHi = await generate({ notes: EN_SAMPLE_NOTES, stream: true, language: "hi" });
  assert.equal(asUploadReadsIt(onHi.text).pack.title, SAMPLE_PACK_TITLES.hi);
  const noLanguage = await generate({ notes: EN_SAMPLE_NOTES, stream: true });
  assert.equal(asUploadReadsIt(noLanguage.text).pack.title, SAMPLE_PACK_TITLES.en);
});

test("the sample without a stream is the sample pack as JSON, with no model call and no charge", async () => {
  for (const locale of ["en", "ko", "si"] as Locale[]) {
    for (const [way, notes] of Object.entries(ways(await sampleText(locale)))) {
      const label = `${locale} sample (${way}), not streamed`;
      const r = await generate({ notes, language: locale });
      assert.equal(r.res.status, 200, label);
      assert.equal(r.model, 0, `${label}: the model was called`);
      assert.deepEqual(r.rest, [], `${label}: the plan, quota or meter was read or written`);
      assert.equal(r.res.headers.get("X-First-Pack"), "0", label);
      assert.deepEqual(JSON.parse(r.text), await demoPack(locale), `${label}: not the ready-made pack`);
    }
  }
});

test("one word changed is the student's own notes: the model runs and the pack is charged", async () => {
  for (const locale of ["en", "fr", "ko", "si", "ja"] as Locale[]) {
    const edited = (await sampleText(locale)).replace(/\p{L}{3,}/u, "banana");
    for (const stream of [true, false]) {
      const label = `${locale} sample with one word changed (stream ${stream})`;
      const r = await generate({ notes: edited, stream, language: locale });
      assert.equal(r.res.status, 200, label);
      assert.equal(r.model, 1, `${label}: the model was not called once`);
      assert.ok(r.rest.includes("POST /rest/v1/api_usage"), `${label}: the pack was not charged`);
    }
  }
});

/**
 * One word in the middle of the text changed. The test above changes the first
 * run of three letters, which in a spaced script is the first word but in
 * Japanese or Chinese is a whole clause, and at the very start of the text is
 * a prefix that a matcher comparing only the ends would still catch. So this
 * one edits mid-text: one word where words are spaced, one character where
 * they are not.
 */
function oneWordInTheMiddle(text: string, locale: Locale): string {
  const spaced = !(locale === "ja" || locale === "zh");
  const re = spaced ? /(?<=\s)\p{L}{4,}(?=[\s,.;:])/gu : /\p{L}/gu;
  re.lastIndex = Math.floor(text.length / 2);
  const m = re.exec(text);
  assert.ok(m, `${locale}: no word in the second half of the sample to change`);
  const swap = spaced ? "banana" : m[0] === "水" ? "火" : "水";
  return text.slice(0, m.index) + swap + text.slice(m.index + m[0].length);
}

test("one word changed in the middle is the student's own notes too, in English as in Japanese and Chinese", async () => {
  for (const locale of ["en", "fr", "ja", "zh"] as Locale[]) {
    const text = await sampleText(locale);
    const edited = oneWordInTheMiddle(text, locale);
    assert.notEqual(edited, text);
    for (const stream of [true, false]) {
      const label = `${locale} sample with one word changed mid-text (stream ${stream})`;
      const r = await generate({ notes: edited, stream, language: locale });
      assert.equal(r.res.status, 200, label);
      assert.equal(r.model, 1, `${label}: the model was not called once`);
      assert.ok(r.rest.includes("POST /rest/v1/api_usage"), `${label}: the pack was not charged`);
    }
  }
});

test("the sample with the student's own paragraph added, or with one of its own left out, is the student's notes: one model call, charged", async () => {
  // A matcher that asked whether the notes contain the sample, or start or
  // end with it, would hand these students our pack for notes they wrote.
  const own = "My teacher added that the Calvin cycle stops within seconds in the dark, because it runs on the ATP and NADPH the light reactions make.";
  for (const locale of ["en", "ko"] as Locale[]) {
    const text = await sampleText(locale);
    const paragraphs = text.split(/\n\s*\n/);
    assert.ok(paragraphs.length > 1, `${locale}: the sample is one paragraph, so leaving one out proves nothing`);
    const variants: Record<string, string> = {
      "a paragraph appended": `${text}\n\n${own}`,
      "a paragraph prepended": `${own}\n\n${text}`,
      "its last paragraph left out": paragraphs.slice(0, -1).join("\n\n"),
    };
    for (const [how, notes] of Object.entries(variants)) {
      for (const stream of [true, false]) {
        const label = `${locale} sample with ${how} (stream ${stream})`;
        const r = await generate({ notes, stream, language: locale });
        assert.equal(r.res.status, 200, `${label}: ${r.res.status} ${r.text.slice(0, 200)}`);
        assert.equal(r.model, 1, `${label}: the model was called ${r.model} times, not once`);
        assert.ok(r.rest.includes("POST /rest/v1/api_usage"), `${label}: the pack was not charged`);
        assert.notEqual(r.res.headers.get("X-First-Pack"), null, `${label}: answered without the first-pack header a real run sends`);
      }
    }
  }
});

test("the sample streams its lines in the order the stream contract asks the model for", async () => {
  // /upload reads the sample's stream with the same handler as a real pack's,
  // and its hold-place, "building" steps and Start studying bar are written
  // for the contract's order. The order is read off the contract's example
  // objects, so if the contract is reordered this fails until the sample is.
  const contract = [
    ...(
      JSON.parse(buildGenerateRequest({ notes: "x", plan: "free", firstPack: true, language: "en", stream: true })) as {
        system: { text: string }[];
      }
    ).system[0].text.matchAll(/\{"t":"(\w+)"/g),
  ].map((m) => m[1]);
  assert.deepEqual(new Set(contract), new Set(["title", "step", "concept", "card"]), "the contract no longer names the four kinds");
  for (const locale of LOCALES) {
    const r = await generate({ notes: await sampleText(locale), stream: true, language: locale });
    const lines = r.text.split("\n");
    assert.equal(lines.pop(), "", `${locale}: the stream does not end its last line`);
    const kinds = lines.map((line) => (JSON.parse(line) as { t: string }).t);
    const runs = kinds.filter((t, i) => i === 0 || kinds[i - 1] !== t);
    assert.deepEqual(runs, contract, `${locale}: the sample's lines come in another order than the contract's`);
    const want = await demoPack(locale);
    assert.equal(kinds.filter((t) => t === "card").length, want.flashcards.length, `${locale}: not every card`);
    assert.equal(kinds.filter((t) => t === "concept").length, want.key_concepts.length, `${locale}: not every concept`);
  }
});

test("a topic that happens to be the sample's subject is still a topic pack", async () => {
  const r = await generate({ topic: "Photosynthesis", stream: true, language: "en" });
  assert.equal(r.res.status, 200);
  assert.equal(r.model, 1, "a topic was answered as the sample");
});

test("notes that are only spaces are refused as before, not matched to the sample", async () => {
  const empty = await generate({ notes: "   ", stream: true, language: "en" });
  assert.equal(empty.res.status, 400);
  assert.equal(JSON.parse(empty.text).code, "text_missing");
  assert.equal(empty.model, 0);
});
