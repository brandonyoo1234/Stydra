/**
 * A pack from a topic, for the student with no notes on them.
 *
 * /upload used to have one way in, and it was notes: a box with a
 * 200-character floor, a file picker, and a photo tab. A student who opened it
 * on a bus with nothing to paste — the first paid signup who studied did
 * exactly that, and left — had no way to build a pack of their own at all. So
 * /api/generate takes `{ topic }` in place of `{ notes }`, and /upload has a
 * line under the photo hint that opens a one-line topic entry.
 *
 * Four things here are easy to break without a type error:
 *
 *   - The grounding paragraph. A notes pack is told to add no outside facts,
 *     which is what keeps a student's own lecture the source of truth; a topic
 *     pack has no source to be true to, so the same sentence would tell the
 *     model to build nothing. Each needs its own paragraph and only that one
 *     differs, so the rest of the pedagogy can't drift between the two.
 *   - The request shape. A body carrying both is refused, not picked from, and
 *     before a pack is charged for it; a topic that names nothing is refused
 *     the same way.
 *   - The meter. A topic pack is a pack: it moves the free plan's monthly
 *     count and the fair-use ceiling exactly as a notes pack does, through
 *     the same requests in the same order. A branch that skipped one would be
 *     unmetered Sonnet behind a text field.
 *   - The way in. The line is for every account — owning the sample pack does
 *     not put notes in anybody's hand — and it posts a topic, not the empty
 *     notes box behind it.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { POST, buildGenerateRequest } from "../app/api/generate/route";
import { TOPIC_MAX_CHARS, TOPIC_MIN_CHARS, topicFits } from "../lib/notes-limits";
import { TOPIC_TEXTBOOK_FACTS, TOPIC_TRUE_AS_WORDED, TOPIC_TRUE_IN_STEPS } from "../lib/topic-grounding";
import { blockEnd, closeParen, guardsAt, src, tag } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

/** The sentence that keeps a notes pack to the student's own notes. */
const GROUNDING = "Add no outside facts";

type Sent = {
  model: string;
  max_tokens: number;
  stream: boolean;
  system: { type: string; text: string; cache_control?: { type: string } }[];
  messages: { role: string; content: string }[];
};

const build = (input: Parameters<typeof buildGenerateRequest>[0]) => JSON.parse(buildGenerateRequest(input)) as Sent;

/**
 * Every string in a request, whichever field it sits in: the system block, the
 * user turn, and anything a later change adds. Read from the parsed body, not
 * the JSON text, because a sentence with a quote in it is escaped there and a
 * search of the raw string would never find it.
 */
const everyString = (v: unknown): string[] =>
  typeof v === "string"
    ? [v]
    : Array.isArray(v)
      ? v.flatMap(everyString)
      : v !== null && typeof v === "object"
        ? Object.values(v).flatMap(everyString)
        : [];

const COMMON = { plan: "free", firstPack: true, language: "en", stream: true } as const;
const NOTES = "Photosynthesis turns light into sugar in the chloroplast.";
const TOPIC = "Photosynthesis light reactions";

// ── The prompt ──────────────────────────────────────────────────────────────

test("a topic pack is told what a topic pack is, and not to stay inside notes it doesn't have", () => {
  const system = build({ topic: TOPIC, ...COMMON }).system[0].text;
  assert.ok(!system.includes(GROUNDING), "a topic pack is told to add no outside facts — to a model given no facts at all");
  // The paragraph's promises, each by a phrase that only it says.
  for (const phrase of [
    "The student has no notes",
    "at the level the wording implies",
    "textbook-standard",
    "leave it out rather than guess",
    // A confidently wrong day survived the line above in the first live run.
    "Give an exact day only for the event the topic turns on",
    "latest research",
    // Dropped along with the grounding paragraph at first; a WWI pack then
    // asked what would have happened without the blank cheque.
    'no "what would have happened if" card',
    // The second run's WWI pack asked the same question as a "Predict:" card,
    // which the shared guidance invites.
    "however it is worded",
    "never asks how the past would have gone otherwise",
    // The fourth run's WWI packs both asked "Predict what would have
    // happened…" while history had only that negative; it now has a form.
    "names the event and asks what followed",
    // With the form alone, one of four still asked "if Germany had not issued
    // the 'blank cheque,' how might…"; every such card so far used one of these.
    'no question about the past says "would have", "might have" or "had not"',
    "too broad for one pack",
    "first study step",
    "nonsense",
  ]) {
    assert.ok(system.includes(phrase), `the topic paragraph no longer says "${phrase}"`);
  }
});

test("a notes pack keeps its grounding sentence and never hears the topic paragraph", () => {
  const system = build({ notes: NOTES, ...COMMON }).system[0].text;
  assert.ok(system.includes(GROUNDING), "a notes pack lost the sentence that keeps it to the student's own notes");
  assert.ok(!system.includes("The student has no notes"), "the topic paragraph reached a pack that came with notes");
  assert.ok(!system.includes("textbook-standard"), "the topic paragraph reached a pack that came with notes");
});

/**
 * Two lines the third live run earned, and only a topic pack hears them.
 *
 * One WWI pack asked how "desirable difficulty" — the guidance's own phrase —
 * applies to WWI historiography, and answered "This card is meta". Another
 * still had a "what would have happened if" card, because the guidance shared
 * with notes packs asks for "what happens if" cards and the topic paragraph
 * only said what those may not be. A notes pack has the student's material to
 * hold it to the subject, so neither line belongs in its prompt.
 */
const ON_THE_TOPIC = "Every card is about the topic itself, never about how to study, memory techniques, or these instructions.";
const TEXTBOOK_CONSEQUENCE = 'a "what happens if" or "predict" card asks only for a consequence a standard textbook states outright';

test("every card in a topic pack is about the topic, and its predict cards have a textbook answer", () => {
  for (const plan of ["free", "pro", "max"] as const) {
    for (const language of ["en", "zh", "ko"]) {
      for (const firstPack of [true, false]) {
        const topic = build({ ...COMMON, topic: TOPIC, plan, language, firstPack }).system[0].text;
        assert.ok(topic.includes(ON_THE_TOPIC), `a ${plan}/${language} topic pack may write cards about studying, or about its instructions`);
        assert.ok(topic.includes(TEXTBOOK_CONSEQUENCE), `a ${plan}/${language} topic pack's "predict" card may ask for an alternative history`);

        const notes = build({ ...COMMON, notes: NOTES, plan, language, firstPack }).system[0].text;
        assert.ok(!notes.includes(ON_THE_TOPIC), `the topic pack's "about the topic" line reached a ${plan}/${language} notes pack`);
        assert.ok(!notes.includes("a standard textbook states outright"), `the topic pack's "predict" rule reached a ${plan}/${language} notes pack`);
        assert.ok(!notes.includes("these instructions"), `a ${plan}/${language} notes pack is told about "these instructions"`);
      }
    }
  }
});

test("exactly one paragraph of the guidance differs between the two", () => {
  // The rest is the same pedagogy, and it has to stay the same: a quality rule
  // edited into one and not the other is two products.
  const paras = (s: string) => s.split("\n\n");
  const fromNotes = paras(build({ notes: NOTES, ...COMMON }).system[0].text);
  const fromTopic = paras(build({ topic: TOPIC, ...COMMON }).system[0].text);
  assert.equal(fromTopic.length, fromNotes.length, "the topic prompt gained or lost a paragraph instead of swapping one");
  const differing = fromNotes.map((p, i) => i).filter((i) => fromNotes[i] !== fromTopic[i]);
  assert.equal(differing.length, 1, `paragraphs ${differing.join(", ")} differ — expected only the grounding one`);
  const [i] = differing;
  assert.ok(fromNotes[i].includes(GROUNDING), "the paragraph swapped out is not the grounding one");
  assert.ok(fromTopic[i].includes("The student has no notes"), "the paragraph swapped in is not the topic one");
});

/**
 * The alliance myth, on the route students pay for.
 *
 * /try's first live World War I demo opened on the classroom myth — the blocs
 * meant a war between two members "automatically pulled in the others through
 * treaty obligations" — and the sentence that stopped it there is
 * TOPIC_TRUE_AS_WORDED. A topic pack from /upload or onboarding is built from
 * the same few words under the same textbook line, so it is told the same
 * thing in the same place: straight after that line, which it tightens. Its
 * pack also has a study guide, and on the rule alone the myth moved there, so
 * TOPIC_TRUE_IN_STEPS follows it and holds the steps to it. The docblocks
 * above the two sentences have the live runs on both routes.
 *
 * A notes pack is held to the student's own notes, which are its source of
 * truth; telling it to correct them against "standard accounts" would be a
 * second rule fighting the first.
 */
test("a topic pack is told a treaty does not act by itself, and a notes pack is not", () => {
  assert.ok(TOPIC_TRUE_AS_WORDED.includes("say who decided each step"), "the rule lost the sentence that stopped the alliance myth");
  for (const plan of ["free", "pro", "max", null] as const) {
    for (const language of ["en", "zh", "ko", "si", undefined]) {
      for (const firstPack of [true, false]) {
        for (const stream of [true, false]) {
          const input = { plan, language, firstPack, stream };
          const topic = build({ ...input, topic: "The causes of World War I" }).system[0].text;
          assert.ok(
            topic.includes(`${TOPIC_TEXTBOOK_FACTS} ${TOPIC_TRUE_AS_WORDED}`),
            `a ${plan}/${language}/${firstPack}/${stream} topic pack no longer hears the rule straight after the textbook line it tightens`,
          );
          assert.ok(
            topic.includes(`${TOPIC_TRUE_AS_WORDED} ${TOPIC_TRUE_IN_STEPS}`),
            `a ${plan}/${language}/${firstPack}/${stream} topic pack's study guide is no longer held to the rule, straight after it`,
          );
          assert.equal(topic.split(TOPIC_TRUE_AS_WORDED).length, 2, `a ${plan}/${language} topic pack hears the rule more than once`);
          assert.equal(topic.split(TOPIC_TRUE_IN_STEPS).length, 2, `a ${plan}/${language} topic pack hears the study-step line more than once`);

          // The whole notes request, not only its system block: the user turn
          // reaches the same model, so a rule leaked there is a rule told.
          const notes = everyString(build({ ...input, notes: NOTES }));
          assert.ok(notes.some((s) => s.endsWith(`SOURCE MATERIAL:\n${NOTES}`)), "the scan never reached the notes user turn");
          for (const [name, piece] of [
            ["treaty rule", TOPIC_TRUE_AS_WORDED],
            ["treaty rule's causal sentence", "say who decided each step"],
            ["study-step line", TOPIC_TRUE_IN_STEPS],
            ["study-step line's causal clause", "names who decided"],
          ] as const) {
            assert.ok(
              !notes.some((s) => s.includes(piece)),
              `the topic pack's ${name} reached a ${plan}/${language}/${firstPack}/${stream} notes request`,
            );
          }
        }
      }
    }
  }
});

/**
 * "Who decided" is a question about the past. A topic pack is as often a
 * science, where the standard account has nobody deciding and does make a
 * system the actor: Le Chatelier's principle is that a system at equilibrium,
 * once disturbed, shifts to oppose the change, and an AP Chemistry pack states
 * it in those words. So the causal half of each rule is scoped to the past, as
 * TOPIC_TRUE_AS_WORDED's always was, and only the half about being true as
 * worded holds for every subject.
 */
test("asking who decided is a rule about the past, not about every subject", () => {
  for (const [name, rule] of [["treaty rule", TOPIC_TRUE_AS_WORDED], ["study-step line", TOPIC_TRUE_IN_STEPS]] as const) {
    const causal = rule.split(/(?<=\.) (?=[A-Z])/).filter((sentence) => /who decided|a system/.test(sentence));
    assert.ok(causal.length > 0, `the ${name} no longer asks who decided, so this proves nothing`);
    for (const sentence of causal) {
      assert.ok(sentence.startsWith("About the past, "), `the ${name} asks every subject, a science too, who decided: "${sentence}"`);
    }
  }
});

test("the treaty rule is inside the one paragraph a topic pack swaps in, and nowhere else", () => {
  // The route's cut drops TEACHING_GUIDANCE's last paragraph and puts
  // TOPIC_GROUNDING in its place. The rule has to ride inside that paragraph:
  // a paragraph of its own would be a second difference the grounding swap
  // says nothing about, and a rule anywhere above the cut is in the notes
  // prompt too.
  for (const language of ["en", "ko"]) {
    for (const stream of [true, false]) {
      const fromNotes = build({ ...COMMON, notes: NOTES, language, stream }).system[0].text.split("\n\n");
      const fromTopic = build({ ...COMMON, topic: TOPIC, language, stream }).system[0].text.split("\n\n");
      assert.equal(fromTopic.length, fromNotes.length, `${language}/${stream}: the topic prompt gained or lost a paragraph instead of swapping one`);
      const differing = fromNotes.map((p, i) => i).filter((i) => fromNotes[i] !== fromTopic[i]);
      assert.equal(differing.length, 1, `${language}/${stream}: paragraphs ${differing.join(", ")} differ — expected only the grounding one`);
      const [i] = differing;
      assert.ok(fromNotes[i].includes(GROUNDING), `${language}/${stream}: the paragraph swapped out is not the grounding one`);
      for (const [name, rule] of [["treaty rule", TOPIC_TRUE_AS_WORDED], ["study-step line", TOPIC_TRUE_IN_STEPS]] as const) {
        assert.ok(fromTopic[i].includes(rule), `${language}/${stream}: the ${name} is not in the paragraph swapped in`);
        const holding = fromTopic.filter((p) => p.includes(rule));
        assert.equal(holding.length, 1, `${language}/${stream}: the ${name} is in ${holding.length} paragraphs`);
      }
    }
  }
});

test("the system block is one cache entry per kind of pack, not one per topic", () => {
  // The topic lives in the user turn. Put it in the cached block and every
  // student's phrase is a cache write nobody reads back.
  const a = build({ topic: TOPIC, ...COMMON });
  const b = build({ topic: "The causes of World War I", ...COMMON });
  assert.equal(a.system[0].text, b.system[0].text, "the topic reached the cached system block");
  assert.deepEqual(a.system[0].cache_control, { type: "ephemeral" });
  assert.ok(!a.system[0].text.includes(TOPIC), "the topic reached the cached system block");
});

test("the user turn names a topic as a topic, and notes as source material", () => {
  const topicTurn = build({ topic: TOPIC, ...COMMON }).messages;
  assert.equal(topicTurn.length, 1);
  assert.equal(topicTurn[0].role, "user");
  assert.ok(
    topicTurn[0].content.includes(`The student has no notes; they are studying this topic.\n\nTOPIC:\n${TOPIC}`),
    "the topic turn stopped saying the student has no notes, or stopped labelling the topic",
  );
  assert.ok(!topicTurn[0].content.includes("SOURCE MATERIAL:"), "a topic is handed to the model as if it were the student's notes");

  const notesTurn = build({ notes: NOTES, ...COMMON }).messages[0].content;
  assert.ok(notesTurn.endsWith(`SOURCE MATERIAL:\n${NOTES}`), "the notes turn changed shape");
  assert.ok(!notesTurn.includes("TOPIC:"), "a notes pack is told it is a topic");
});

test("everything but the prompt is the same request", () => {
  // Same model, same budget, same card count, same language — a topic pack
  // is a pack, not a cheaper one.
  for (const language of ["en", "ko"]) {
    for (const firstPack of [true, false]) {
      const n = build({ notes: NOTES, ...COMMON, language, firstPack });
      const t = build({ topic: TOPIC, ...COMMON, language, firstPack });
      assert.equal(t.model, n.model);
      assert.equal(t.max_tokens, n.max_tokens);
      assert.equal(t.stream, n.stream);
      const count = (s: string) => /FLASHCARD COUNT:[^\n]*/.exec(s)?.[0];
      assert.ok(count(n.messages[0].content), "the notes turn no longer carries the card count");
      assert.equal(count(t.messages[0].content), count(n.messages[0].content), "a topic pack is built to a different card count");
      // The contract and the language instruction follow the guidance, and
      // are the same for both.
      const afterGuidance = (s: string, marker: string) => {
        const paras = s.split("\n\n");
        return paras.slice(paras.findIndex((p) => p.includes(marker)) + 1).join("\n\n");
      };
      const endN = afterGuidance(n.system[0].text, GROUNDING);
      assert.ok(endN.length > 0, "nothing follows the notes guidance, so the comparison proves nothing");
      assert.equal(
        afterGuidance(t.system[0].text, "The student has no notes"),
        endN,
        "the contract or the language instruction differs between the two",
      );
    }
  }
});

test("a streamed topic pack arrives in the stream contract's order: title, steps, cards, concepts", () => {
  // The kinds of line the system block asks for, in the order it asks for
  // them — read off the example objects, not the sentences around them, so a
  // reworded contract still passes and a reordered one does not. /upload's
  // stream handler, the save at the end and the "building" steps on screen
  // all expect this order; the comparison above only proves the topic pack
  // and the notes pack share whatever order the contract has.
  //
  // PREMISE CHANGED (w33): the order was title, steps, concepts, cards. The
  // one-question rule shipped with cards ahead of concepts (w32's arm ER), so
  // the student's first card arrives before the 8-12 concepts are written
  // rather than after them. The sample follows the same contract
  // (tests/generate-sample-free.test.ts reads its order off it).
  const order = (system: string) => [...system.matchAll(/\{"t":"(\w+)"/g)].map((m) => m[1]);
  for (const language of ["en", "hi"]) {
    const topicOrder = order(build({ topic: TOPIC, ...COMMON, language }).system[0].text);
    assert.deepEqual(topicOrder, ["title", "step", "card", "concept"], "the topic pack is asked for its lines in another order");
    assert.deepEqual(order(build({ notes: NOTES, ...COMMON, language }).system[0].text), topicOrder);
  }
});

test("the streaming banner names the kind of line arriving now, in the contract's order", () => {
  // /upload and /notes say "Writing your flashcards…" or "Pulling out the key
  // concepts…" by asking which kinds have arrived, newest first. When the
  // contract put cards last, "any card yet" was the newest; with concepts
  // after the cards it says flashcards through the whole concept phase. So
  // the ternary has to test the kinds in the contract's order, reversed.
  const contract = [...build({ notes: NOTES, ...COMMON, language: "en" }).system[0].text.matchAll(/\{"t":"(\w+)"/g)]
    .map((m) => m[1])
    .filter((t) => t !== "title");
  const kind: Record<string, string> = { studyGuide: "step", keyConcepts: "concept", flashcards: "card" };
  for (const page of ["app/upload/page.tsx", "app/notes/page.tsx"]) {
    const text = withoutComments(src(page));
    const at = text.indexOf('t("upload.streamReading")');
    assert.ok(at > 0, `${page} has no streaming banner`);
    const banner = text.slice(Math.max(0, at - 600), at);
    const asked = [...banner.matchAll(/(studyGuide|keyConcepts|flashcards)\.length > 0\s*\?/g)].map((m) => kind[m[1]]);
    assert.deepEqual(asked, [...contract].reverse(), `${page}'s banner asks for the kinds in another order than the stream brings them`);
  }
});

/**
 * A whole school subject, in the languages where one is two characters long.
 * The floor was three and refused every one of these with `topic_length`.
 */
const TWO_CHARACTER_SUBJECTS = ["化学", "物理", "물리", "数学", "AI", "UK"];

test("the length rule is 2 to 200 characters of something, trimmed", () => {
  assert.equal(TOPIC_MIN_CHARS, 2);
  assert.equal(TOPIC_MAX_CHARS, 200);
  for (const subject of TWO_CHARACTER_SUBJECTS) {
    assert.equal(topicFits(subject), true, `"${subject}" is a subject, and was refused as too short`);
    assert.equal(topicFits(` ${subject}\n`), true, `"${subject}" was refused once the field's padding was trimmed`);
  }
  // One character is a stray key, in any script.
  for (const one of ["a", "化", "물", "字"]) {
    assert.equal(topicFits(one), false, `"${one}" alone was taken as a topic`);
  }
  assert.equal(topicFits("  a  "), false, "spaces counted towards the floor");
  assert.equal(topicFits("a".repeat(200)), true);
  assert.equal(topicFits("a".repeat(201)), false);
  assert.equal(topicFits(`  ${"a".repeat(200)}  `), true, "the ceiling measured the padding the route trims off");
});

// ── The route ───────────────────────────────────────────────────────────────

/**
 * The real handler against a stub PostgREST and a stub Anthropic. The stub
 * records every request the route makes of Supabase, so "moves the quota the
 * same way" is a comparison of two traces rather than a count someone decided
 * was the interesting one.
 */
const STUDENT = "77777777-7777-4777-8777-777777777777";

let used = 1;
let trace: string[] = [];
let upstream: Sent[] = [];
let server: Server;
const realFetch = globalThis.fetch;

const frame = (obj: unknown) => `event: x\ndata: ${JSON.stringify(obj)}\n\n`;
const delta = (text: string) => frame({ type: "content_block_delta", delta: { type: "text_delta", text } });
const ANSWER = [
  frame({ type: "message_start", message: { model: "claude-sonnet-4-6", usage: { input_tokens: 900 } } }),
  delta('{"t":"title","title":"Light reactions"}\n{"t":"card","question":"Q1","answer":"A1"}\n'),
  frame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 40 } }),
  frame({ type: "message_stop" }),
];

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    // Dates are "since the 1st" and "the last few minutes" — the same query
    // with a different clock reading, not a different request.
    trace.push(`${method} ${decodeURIComponent(url).replace(/\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})?/g, "<time>")}`);
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "Content-Type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    req.resume();

    if (url.startsWith("/auth/v1/user")) {
      return json(200, { id: STUDENT, email: "no-notes@school.test", aud: "authenticated" });
    }
    if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "free" }]);
    if (url.startsWith("/rest/v1/api_usage")) {
      if (method === "HEAD") return json(200, [], { "Content-Range": `0-0/${used}` });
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
    if (!url.startsWith("https://api.anthropic.com/")) return realFetch(input, init);
    upstream.push(JSON.parse(String(init?.body)) as Sent);
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const f of ANSWER) c.enqueue(encoder.encode(f));
        c.close();
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

/** One generation, read to its end. Returns the status, the JSON or streamed text, and what it touched. */
async function generate(body: unknown, { usedThisMonth = 1 } = {}) {
  used = usedThisMonth;
  trace = [];
  upstream = [];
  const quiet = { error: console.error, log: console.log };
  console.error = () => {};
  console.log = () => {};
  try {
    const res = await POST(
      new Request("https://stydra.test/api/generate", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    const text = await res.text();
    return { status: res.status, text, trace: [...trace], upstream: [...upstream] };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
  }
}

const meterTouched = (t: string[]) => t.filter((line) => line.includes("/rest/v1/api_usage"));

test("notes and a topic together are refused before the pack is charged", async () => {
  const r = await generate({ notes: NOTES, topic: TOPIC, stream: true, language: "en" });
  assert.equal(r.status, 400, "a request carrying both was built from one of them");
  assert.equal(JSON.parse(r.text).code, "bad_request");
  assert.deepEqual(meterTouched(r.trace), [], "a refused request moved, or even read, the student's meter");
  assert.equal(r.upstream.length, 0, "a refused request reached the model");
});

test("a topic too short to name anything is refused with its own code, before the meter", async () => {
  for (const topic of ["a", "  a  ", "化", "", " \n ", 42, null]) {
    const r = await generate({ topic, stream: true, language: "en" });
    assert.equal(r.status, 400, `topic ${JSON.stringify(topic)} was built into a pack`);
    const body = JSON.parse(r.text);
    assert.equal(body.code, "topic_length", `topic ${JSON.stringify(topic)} came back as ${body.code}`);
    assert.deepEqual(body.vars, { min: TOPIC_MIN_CHARS, max: TOPIC_MAX_CHARS }, "the sentence's numbers stopped being sent");
    assert.deepEqual(meterTouched(r.trace), [], "a refused topic moved the meter");
    assert.equal(r.upstream.length, 0, "a refused topic reached the model");
  }
});

test("a topic over the ceiling is refused, and one at it is built", async () => {
  const over = await generate({ topic: "a".repeat(TOPIC_MAX_CHARS + 1), stream: true, language: "en" });
  assert.equal(over.status, 400, "a 201-character topic was built into a pack");
  assert.equal(JSON.parse(over.text).code, "topic_length");
  assert.equal(over.upstream.length, 0);

  const at = await generate({ topic: "a".repeat(TOPIC_MAX_CHARS), stream: true, language: "en" });
  assert.equal(at.status, 200, "a topic at the ceiling was refused");
});

test("a two-character subject is built into a pack, not refused", async () => {
  for (const subject of TWO_CHARACTER_SUBJECTS) {
    const r = await generate({ topic: subject, stream: true, language: "zh" });
    assert.equal(r.status, 200, `"${subject}" was refused: ${r.text.slice(0, 120)}`);
    assert.equal(r.upstream.length, 1, `"${subject}" never reached the model`);
    assert.ok(r.upstream[0].messages[0].content.endsWith(`TOPIC:\n${subject}`), `"${subject}" reached the model as something else`);
  }
});

test("neither field is still the notes box's refusal", async () => {
  const r = await generate({ stream: true, language: "en" });
  assert.equal(r.status, 400);
  assert.equal(JSON.parse(r.text).code, "text_missing");
  assert.equal(r.upstream.length, 0);
});

test("a topic reaches the model as a topic, trimmed, under the topic prompt", async () => {
  const r = await generate({ topic: `  ${TOPIC}  `, stream: true, language: "en" });
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('"t":"card"'), "the pack's cards never reached the student");
  assert.equal(r.upstream.length, 1);
  const [sent] = r.upstream;
  assert.ok(sent.messages[0].content.endsWith(`TOPIC:\n${TOPIC}`), "the topic was sent untrimmed or unlabelled");
  assert.ok(!sent.messages[0].content.includes("SOURCE MATERIAL:"), "the topic was sent as source material");
  assert.ok(!sent.system[0].text.includes(GROUNDING), "a topic pack was built under the notes grounding");
  assert.equal(sent.stream, true);
});

test("a topic pack moves the meter exactly as a notes pack does", async () => {
  const fromNotes = await generate({ notes: NOTES, stream: true, language: "en" });
  const fromTopic = await generate({ topic: TOPIC, stream: true, language: "en" });
  assert.equal(fromNotes.status, 200, "the notes control was refused, so the comparison below is empty");
  assert.equal(fromTopic.status, 200);
  assert.ok(
    fromNotes.trace.some((line) => line.startsWith("POST /rest/v1/api_usage")),
    "the notes control never charged, so the comparison below proves nothing",
  );
  assert.deepEqual(
    fromTopic.trace,
    fromNotes.trace,
    "a topic pack reads or writes the plan, the first-pack count or the meter differently from a notes pack",
  );
});

test("a free account out of packs is refused a topic pack as it is a notes pack", async () => {
  const fromNotes = await generate({ notes: NOTES, stream: true, language: "en" }, { usedThisMonth: 3 });
  const fromTopic = await generate({ topic: TOPIC, stream: true, language: "en" }, { usedThisMonth: 3 });
  assert.equal(fromNotes.status, 403, "the control was not refused, so the stub isn't at the quota");
  assert.equal(JSON.parse(fromNotes.text).code, "quota_packs_free");
  assert.equal(fromTopic.status, 403, "a topic walked past the free plan's monthly quota");
  assert.equal(JSON.parse(fromTopic.text).code, "quota_packs_free");
  assert.equal(fromTopic.upstream.length, 0, "a topic over the quota reached the model");
  assert.deepEqual(fromTopic.trace, fromNotes.trace);
});

// ── The way in ──────────────────────────────────────────────────────────────

const UPLOAD = withoutComments(src("app/upload/page.tsx"));

test("the topic line sits under the photo hint, dressed the same, for every account", () => {
  const photo = UPLOAD.indexOf('{t("uploads.photoHint")}');
  const hint = UPLOAD.indexOf('{t("uploads.topicHint")}');
  assert.ok(photo > 0 && hint > 0, "the photo hint or the topic line is gone");
  assert.ok(photo < hint, "the topic line moved above the photo hint");
  // Directly under: one button opens between the two labels, the topic's own.
  const between = UPLOAD.slice(photo, hint);
  assert.equal(between.match(/<button\b/g)?.length, 1, "something now sits between the photo hint and the topic line");
  const photoTag = tag(UPLOAD, UPLOAD.lastIndexOf("<button", photo));
  const topicTag = tag(UPLOAD, UPLOAD.lastIndexOf("<button", hint));
  const look = (t: string) => ({
    tap: /\btap\b/.test(t),
    underline: /\bunderline\b/.test(t),
    primary: /color: S\.primary/.test(t),
    // A button centres its text, so a line that wraps on a phone came out
    // centred above one flush left.
    left: /\btext-left\b/.test(t),
  });
  assert.deepEqual(look(topicTag), look(photoTag), "the topic line stopped looking like the photo hint above it");
  assert.deepEqual(look(topicTag), { tap: true, underline: true, primary: true, left: true });

  // Not gated on owning a pack: the sample pack puts no notes in anybody's hand.
  const guards = guardsAt(UPLOAD, hint);
  assert.ok(guards.length > 0, "the guard scan found nothing around the topic line, so it proves nothing");
  for (const g of guards) {
    assert.ok(!/ownsPack/.test(g), `the topic line is shown only to some accounts: ${g.trim()}`);
  }
  // And the entry it opens isn't either.
  for (const g of guardsAt(UPLOAD, UPLOAD.indexOf('id="upload-topic"'))) {
    assert.ok(!/ownsPack/.test(g), `the topic entry is shown only to some accounts: ${g.trim()}`);
  }
});

/**
 * The two lines as a thumb meets them.
 *
 * `.tap` grew each to a 32px strip, and these two are the way past the notes
 * box for a student with nothing to paste. The fix grows the region, not the
 * box, so no class list says how tall either is; this adds it up from the
 * insets in the sheet and the margins on the page. Overlap would not count as
 * height: where the regions cross, the later line's is on top and takes the
 * tap. And the topic line has to stay where the fold can't hide it in
 * Instagram's browser, so it may sit at most 8px lower than w17 left it.
 */
test("both lines under the tabs answer a thumb, and neither takes the other's taps", () => {
  const css = withoutCssComments(src("app/globals.css"));
  const inset = (cls: string) => {
    const at = css.indexOf(`.${cls}::after`);
    assert.ok(at >= 0, `.${cls}::after is gone from app/globals.css`);
    const body = css.slice(at, blockEnd(css, css.indexOf("{", at)));
    const values = /inset:\s*([^;}]+)/.exec(body)?.[1].trim().split(/\s+/).map((v) => -parseFloat(v));
    assert.ok(values && values.every((v) => Number.isFinite(v)), `.${cls}::after sets no inset in px`);
    // The shorthand: top, then right, then bottom — which the one- and two-value forms take from top.
    return { top: values[0], bottom: values.length >= 3 ? values[2] : values[0] };
  };
  const classOf = (at: number) => /className="([^"]*)"/.exec(tag(UPLOAD, at))?.[1] ?? "";
  const tabs = classOf(UPLOAD.lastIndexOf("<div", UPLOAD.indexOf('t("upload.tabNotes")')));
  const photo = classOf(UPLOAD.lastIndexOf("<button", UPLOAD.indexOf('{t("uploads.photoHint")}')));
  const topic = classOf(UPLOAD.lastIndexOf("<button", UPLOAD.indexOf('{t("uploads.topicHint")}')));
  assert.match(tabs, /\bflex-wrap\b/, "the element read as the tabs row is not the tabs row");

  const margin = (cls: string, side: "t" | "b") => {
    const m = new RegExp(`(?<![\\w:-])(-?)m${side}-(\\d+)(?![\\w-])`).exec(cls);
    return m ? (m[1] ? -1 : 1) * Number(m[2]) * 4 : 0;
  };
  // Adjoining margins of opposite sign add up, whether they collapse or not.
  const gap = (above: string, below: string) => margin(above, "b") + margin(below, "t");
  const region = (cls: string) => {
    const tall = cls.split(/\s+/).find((c) => c.startsWith("tap-tall"));
    assert.ok(tall, `a line under the tabs lost its tall hit area: ${cls}`);
    assert.match(cls, /\btext-sm\b/);
    assert.doesNotMatch(cls, /\bleading-/, "the line height is no longer text-sm's 20px, so the sums below are wrong");
    return inset(tall);
  };
  const LINE = 20;
  const upper = region(photo);
  const lower = region(topic);

  assert.ok(LINE + upper.top + upper.bottom >= 44, `the photo line answers ${LINE + upper.top + upper.bottom}px, not 44`);
  assert.ok(LINE + lower.top + lower.bottom >= 44, `the topic line answers ${LINE + lower.top + lower.bottom}px, not 44`);
  assert.ok(upper.top <= gap(tabs, photo), "the photo line's region reaches up into the tabs");
  assert.ok(upper.bottom + lower.top <= gap(photo, topic), "the two regions overlap, so the topic line takes some of the photo line's taps");
  assert.ok(lower.bottom <= margin(topic, "b"), "the topic line's region reaches into what follows it");

  // Where w17 left them: 12px under the tabs, and 12px between the two.
  assert.equal(gap(tabs, photo), 12, "the photo line moved");
  assert.ok(gap(photo, topic) - 12 <= 8, `the topic line sits ${gap(photo, topic) - 12}px lower than it did, more than 8`);
});

test("the topic is never where /upload starts", () => {
  // Closed on every arrival but one (w44): a subject a stranger typed on /try
  // and signed up to keep, which `tryTopicOnArrival` hands over only at
  // `?draft=try` and only when no notes came with it. Anything else here — a
  // bare `true`, a guess from the URL — is the topic opening by default.
  assert.match(UPLOAD, /const \[topicOpen, setTopicOpen\] = useState\(tryTopicCarried !== null\)/, "the topic entry opens by default");
  assert.match(
    UPLOAD,
    /const \[tryTopicCarried\] = useState\(\(\) => tryTopicOnArrival\(\{\s*draftMark: searchParams\.get\("draft"\),\s*notesCarried: draftCarried,/,
    "the carried subject is read on something other than the ?draft=try mark with no notes",
  );
  // One arrival opens it afterwards (w23): back from a checkout pressed on this
  // page with the topic box open, where the student left it. That is the
  // draft's own record of its box, read under the account that wrote it —
  // never a guess from the text, and never /try's notes hand-over.
  assert.match(
    UPLOAD,
    /if \(draft\.box === "topic" && draft\.text\) \{\s*setTopic\(\(typed\) => typed \|\| draft\.text\);\s*setTopicOpen\(true\);/,
    "a checkout draft opens the topic entry on something other than its own box",
  );
  assert.doesNotMatch(UPLOAD, /draftIsTopic|checkoutDraftBox/, "the box is guessed again");
});

test("the topic entry is a labelled one-line field with the same limits as the route", () => {
  const at = UPLOAD.indexOf('id="upload-topic"');
  const input = tag(UPLOAD, UPLOAD.lastIndexOf("<input", at));
  assert.match(input, /type="text"/, "the topic field is not a single line");
  assert.match(input, /maxLength=\{TOPIC_MAX_CHARS\}/, "the field's ceiling isn't the route's");
  assert.match(input, /placeholder=\{t\("uploads\.topicPlaceholder"\)\}/);
  assert.match(UPLOAD, /<label htmlFor="upload-topic"/, "the topic field has no label");
});

test("the topic entry's Generate takes the same stream path, and waits for a real topic", () => {
  const entry = UPLOAD.indexOf('id="upload-topic"');
  const generate = UPLOAD.indexOf('{t("upload.generateBtn")}', entry);
  assert.ok(generate > entry, "the topic entry has no Generate button");
  const button = tag(UPLOAD, UPLOAD.lastIndexOf("<button", generate));
  assert.match(button, /onClick=\{handleGenerate\}/, "the topic's Generate is not the notes box's generate");
  assert.match(button, /disabled=\{[^}]*!topicFits\(topic\)/, "Generate is live below the route's floor");
});

test("a run from the topic entry posts the topic, and a run from the notes box posts the notes", () => {
  // Read off the page and run, rather than matched as text: what matters is
  // which field is in the body for each state of the form.
  assert.match(UPLOAD, /const fromTopic = topicOpen;/, "which box a run sends from stopped being the open one");
  const call = UPLOAD.indexOf('fetchWithDeadline("/api/generate"');
  assert.ok(call > 0, "/upload stopped calling /api/generate");
  const at = UPLOAD.indexOf("JSON.stringify(", call);
  const expr = UPLOAD.slice(at, closeParen(UPLOAD, at + "JSON.stringify".length));
  const body = new Function("fromTopic", "topic", "notes", "locale", `return ${expr};`) as (
    fromTopic: boolean,
    topic: string,
    notes: string,
    locale: string,
  ) => string;

  const fromTopic = JSON.parse(body(true, `  ${TOPIC} `, "left in the box", "ko"));
  assert.deepEqual(fromTopic, { topic: TOPIC, stream: true, language: "ko" }, "a topic run posts something other than the trimmed topic");
  const fromNotes = JSON.parse(body(false, "half-typed topic", NOTES, "en"));
  assert.deepEqual(fromNotes, { notes: NOTES, stream: true, language: "en" }, "a notes run posts something other than the notes");
});

test("a topic run's first line is choosing what to cover, not reading material there isn't", () => {
  // A topic pack opened on "Reading your material…" for the seconds before
  // its first step arrived, with no material anywhere. /try already has the
  // topic's own line; /upload says the same one.
  const banner = UPLOAD.indexOf('t("upload.streamReading")');
  assert.ok(banner > 0, "the streaming banner lost its reading line");
  const fallback = UPLOAD.slice(UPLOAD.lastIndexOf('t("upload.streamGuide")', banner), banner + 30);
  assert.match(
    fallback,
    /: runIsTopic\s*\? t\("growth\.try\.stepTopic"\)\s*: t\("upload\.streamReading"\)/,
    "a topic run still opens on reading material"
  );
  // Fixed when the run starts, beside the ref the save reads, so a box opened
  // or closed mid-stream doesn't change what the running pack says it is.
  assert.match(
    UPLOAD,
    /builtFromTopic\.current = fromTopic;\s*setRunIsTopic\(fromTopic\);/,
    "the line follows the box, not the run"
  );
  // The one other writer is a pack put back after a reload, which is never
  // streaming, and sets it beside the same ref from the pack it restores — so
  // the saved-pack offer (lib/upload-offer-truth.ts, w40) reads that pack's
  // answer and not the last run's.
  assert.match(UPLOAD, /builtFromTopic\.current = pack\.fromTopic;\s*setRunIsTopic\(pack\.fromTopic\);/, "a restored pack sets it from something else");
  assert.equal((UPLOAD.match(/setRunIsTopic\(/g) ?? []).length, 2, "something else decides which line a run opens on");
});
