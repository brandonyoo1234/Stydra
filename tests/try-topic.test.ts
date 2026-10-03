/**
 * The demo from a topic, for the stranger with no notes in their pocket.
 *
 * Every paid click lands on /try, and the one ask it made was notes: a box
 * with a floor, a sample to press, and a photo tab. /upload has taken a topic
 * since w17, and the first paid signup who studied left it without trying
 * their own notes. So /api/try takes `{ topic }` in place of `{ notes }`, and
 * /try has a line under its button that turns the box into a one-line topic.
 *
 * Five things here break without a type error:
 *
 *   - The grounding line. A notes demo is told to add no outside facts, which
 *     keeps a stranger's own lecture the source of truth; a topic demo has no
 *     source, so the same line would tell the model to build six cards out of
 *     three words. A topic press swaps exactly three lines, and a notes press
 *     is the request it was before the topic path existed, byte for byte.
 *   - The request shape. A body carrying both is refused, not picked from,
 *     and before a cap moves; so is a topic that names nothing.
 *   - The caps. A topic demo is a demo: the same row, the same counts, the
 *     same refusals, through the same requests. A branch that skipped them
 *     would be unmetered Sonnet behind a public text field.
 *   - The handoff. A topic is not notes. It is never written to the notes
 *     draft that rides through signup to /upload's paste box, and a refused
 *     topic press's signup link promises no draft.
 *   - The privacy of what was typed. It goes in the POST body and nowhere
 *     else: no URL, no event.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { POST, buildTryRequest, type TryInput } from "../app/api/try/route";
import { TOPIC_MAX_CHARS, TOPIC_MIN_CHARS } from "../lib/notes-limits";
import {
  TOPIC_IS_THE_MATERIAL,
  TOPIC_LEVEL,
  TOPIC_NO_COUNTERFACTUALS,
  TOPIC_ON_THE_TOPIC,
  TOPIC_TEXTBOOK_FACTS,
  TOPIC_TRUE_AS_WORDED,
  TOPIC_TRUE_IN_STEPS,
  TOPIC_UNCLEAR,
  TOPIC_WHY_AND_HOW,
} from "../lib/topic-grounding";
import { closeParen, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The sentence that keeps a notes demo to the stranger's own notes. */
const GROUNDING = "Add no outside facts";
/** The other two notes-only lines, by a phrase only each one says. */
const EXCERPT = "A long document arrives as an excerpt";
const THIN = "If the material is short, thin or off-topic";

type Sent = {
  model: string;
  max_tokens: number;
  stream: boolean;
  system: { type: string; text: string; cache_control?: { type: string } }[];
  messages: { role: string; content: string }[];
};

const build = (input: TryInput) => JSON.parse(buildTryRequest(input)) as Sent;

const LECTURE =
  "Photosynthesis turns light into sugar in the chloroplast. The light reactions happen in the thylakoid membranes and make ATP and NADPH; the Calvin cycle in the stroma fixes CO2 into three-carbon sugars using that ATP and NADPH.";
const TOPIC = "Photosynthesis";

const TOPIC_RULES = [
  TOPIC_IS_THE_MATERIAL,
  TOPIC_LEVEL,
  TOPIC_TEXTBOOK_FACTS,
  TOPIC_TRUE_AS_WORDED,
  TOPIC_ON_THE_TOPIC,
  TOPIC_NO_COUNTERFACTUALS,
  TOPIC_WHY_AND_HOW,
  TOPIC_UNCLEAR,
];

// ── The prompt ──────────────────────────────────────────────────────────────

test("a topic demo hears the topic rules, and not the notes-only lines", () => {
  for (const language of ["en", "ko", "zh", "si", undefined]) {
    const system = build({ topic: TOPIC, language }).system[0].text;
    assert.ok(!system.includes(GROUNDING), `a ${language} topic demo is told to add no outside facts — to a model given no facts`);
    assert.ok(!system.includes(EXCERPT), `a ${language} topic demo is told its material may be an excerpt`);
    assert.ok(!system.includes(THIN), `a ${language} topic demo is told what to do with thin notes`);
    for (const rule of TOPIC_RULES) {
      assert.ok(system.includes(rule), `a ${language} topic demo no longer says: ${rule.slice(0, 60)}…`);
    }
  }
});

test("a notes demo keeps its grounding and never hears a topic rule", () => {
  for (const language of ["en", "ko", "zh", "si", undefined]) {
    const system = build({ notes: LECTURE, language }).system[0].text;
    assert.ok(system.includes(GROUNDING), `a ${language} notes demo lost the sentence that keeps it to the stranger's own notes`);
    assert.ok(system.includes(EXCERPT), `a ${language} notes demo lost the excerpt line`);
    assert.ok(system.includes(THIN), `a ${language} notes demo lost the thin-material line`);
    for (const rule of TOPIC_RULES) {
      assert.ok(!system.includes(rule), `a topic rule reached a ${language} notes demo: ${rule.slice(0, 60)}…`);
    }
    assert.ok(!system.includes("The student has no notes"), `a ${language} notes demo is told the student has no notes`);
  }
});

test("exactly the three notes-only lines differ, swapped for the topic rules in place", () => {
  // The card quality bar, the language pin and the stream contract are the
  // same demo either way. A rule edited into one and not the other is two
  // products on the page every advert pays for.
  for (const language of ["en", "ko", undefined]) {
    const notes = build({ notes: LECTURE, language }).system[0].text.split("\n");
    const topic = build({ topic: TOPIC, language }).system[0].text.split("\n");
    const at = notes.findIndex((line) => line.includes(EXCERPT));
    assert.ok(at > 0, "the excerpt line is gone, so nothing below compares anything");
    assert.deepEqual(topic.slice(0, at), notes.slice(0, at), "a line before the swap differs");
    const removed = notes.slice(at, at + 3);
    assert.ok(removed[0].includes(EXCERPT) && removed[1].includes(GROUNDING) && removed[2].includes(THIN), "the three notes-only lines are no longer together");
    const added = topic.slice(at, topic.length - (notes.length - at - 3));
    assert.equal(added.length, 5, `the topic prompt swapped in ${added.length} lines, not the five topic bullets`);
    for (const line of added) assert.ok(line.startsWith("- "), `"${line.slice(0, 40)}" is not a bullet of the quality bar`);
    assert.deepEqual(topic.slice(at + added.length), notes.slice(at + 3), "a line after the swap differs");
    // Every topic rule sits inside those five, and nowhere else.
    for (const rule of TOPIC_RULES) {
      assert.ok(added.some((line) => line.includes(rule)), `"${rule.slice(0, 50)}…" is outside the swapped lines`);
    }
  }
});

test("a topic demo is told a treaty does not act by itself", () => {
  // The first live World War I demo opened on the alliance myth. The old
  // prompt and two versions of a ban on sweeping words carried it in 18 of
  // 18 packs. This sentence is the one that moved it, to 0 of 6, and the
  // docblock above TOPIC_TRUE_AS_WORDED has the runs. A prompt's words are
  // checked live, not here; this keeps the sentence from being tidied away as
  // a repeat of the textbook line it sits beside.
  assert.ok(TOPIC_TRUE_AS_WORDED.includes("say who decided each step"), "the rule lost the sentence that stopped the alliance myth");
  const system = build({ topic: "The causes of World War I", language: "en" }).system[0].text;
  const bullet = system.split("\n").find((line) => line.includes(TOPIC_TEXTBOOK_FACTS));
  assert.ok(bullet?.includes(TOPIC_TRUE_AS_WORDED), "the rule no longer follows the textbook-facts line it tightens");
  // /api/generate follows it with a line holding its study guide to the rule.
  // A demo is six cards and no study guide, and its request is still the one
  // its own live check ran on.
  for (const language of ["en", "ko", "zh", "si", undefined]) {
    for (const input of [{ topic: "The causes of World War I", language }, { notes: LECTURE, language }]) {
      const text = build(input).system[0].text;
      assert.ok(!text.includes(TOPIC_TRUE_IN_STEPS), `a ${language} demo is told about study steps it does not have`);
    }
  }
});

test("the topic reaches the model in the user turn, labelled, and never in the system block", () => {
  const a = build({ topic: TOPIC, language: "en" });
  const b = build({ topic: "The causes of World War I", language: "en" });
  assert.equal(a.system[0].text, b.system[0].text, "the topic reached the system block");
  assert.equal(a.messages.length, 1);
  assert.equal(a.messages[0].role, "user");
  assert.ok(
    a.messages[0].content.endsWith(`The student has no notes; they are studying this topic.\n\nTOPIC:\n${TOPIC}`),
    "the topic turn stopped saying the student has no notes, or stopped labelling the topic",
  );
  assert.ok(!a.messages[0].content.includes("SOURCE MATERIAL:"), "a topic is handed to the model as if it were notes");
  const notes = build({ notes: LECTURE, language: "en" }).messages[0].content;
  assert.ok(notes.endsWith(`SOURCE MATERIAL:\n${LECTURE}`), "the notes turn changed shape");
  assert.ok(!notes.includes("TOPIC:"), "a notes demo is told it is a topic");
});

test("everything but the prompt is the same request", () => {
  // Same model, budget, stream and language instruction: a topic demo is the
  // demo, not a cheaper one and not a dearer one.
  for (const language of ["en", "ko", "zh", "si", "hi", "xx", undefined]) {
    const n = build({ notes: LECTURE, language });
    const t = build({ topic: TOPIC, language });
    assert.equal(t.model, n.model);
    assert.equal(t.max_tokens, n.max_tokens, `a ${language} topic demo has a different output budget`);
    assert.equal(t.stream, n.stream);
    assert.deepEqual(t.system[0].cache_control, n.system[0].cache_control);
    const tail = (s: string) => s.slice(s.indexOf("\n\nLanguage:"));
    assert.equal(tail(t.system[0].text), tail(n.system[0].text), `the language pin or the contract differs for ${language}`);
  }
});

// ── The route ───────────────────────────────────────────────────────────────

/**
 * The real handler against a stub PostgREST and a stub Anthropic. The stub
 * records every request the route makes of Supabase, bodies included, so
 * "moves the caps the same way" is a comparison of two traces rather than a
 * count someone decided was the interesting one.
 */
let own = 1;
let trace: string[] = [];
let upstream: string[] = [];
let server: Server;
const realFetch = globalThis.fetch;
const hadCookieSecret = process.env.ANON_COOKIE_SECRET;

const frame = (obj: unknown) => `event: x\ndata: ${JSON.stringify(obj)}\n\n`;
const ANSWER = [
  frame({ type: "message_start", message: { model: "claude-sonnet-4-6", usage: { input_tokens: 700 } } }),
  frame({
    type: "content_block_delta",
    delta: { type: "text_delta", text: '{"t":"title","title":"Photosynthesis"}\n{"t":"card","question":"Q1","answer":"A1"}\n' },
  }),
  frame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 40 } }),
  frame({ type: "message_stop" }),
];

/** Times and minted ids are the same request with a different clock, not a different request. */
const normalise = (s: string) =>
  s
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})?/g, "<time>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>")
    // The refusal log's handle on a minted cap id, which is as fresh as the id.
    .replace(/"cap:[0-9a-f]+"/g, '"cap:<hash>"');

before(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const url = decodeURIComponent(req.url ?? "");
      const method = req.method ?? "GET";
      const body = Buffer.concat(chunks).toString("utf8");
      trace.push(normalise(`${method} ${url}${body ? ` ${body}` : ""}`));
      const json = (status: number, payload: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(JSON.stringify(payload));
      };
      if (url.startsWith("/rest/v1/anon_try_usage")) {
        if (method === "POST") return json(201, [{ id: 7 }]);
        // The lifetime count is the one a test turns; the windowed ones
        // (global day, and the address's hour and day) stay under their caps.
        if (method === "HEAD") return json(200, [], { "Content-Range": `0-0/${url.includes("created_at") ? 1 : own}` });
        return json(204, []);
      }
      return json(201, []);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";
  delete process.env.ANON_COOKIE_SECRET;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith("https://api.anthropic.com/")) return realFetch(input, init);
    upstream.push(String(init?.body));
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
  if (hadCookieSecret === undefined) delete process.env.ANON_COOKIE_SECRET;
  else process.env.ANON_COOKIE_SECRET = hadCookieSecret;
  server.closeAllConnections();
  server.close();
});

/** One press, read to its end: the status, the JSON or streamed text, and what it touched. */
async function press(body: unknown, { lifetime = 1, cookieSecret }: { lifetime?: number; cookieSecret?: string } = {}) {
  own = lifetime;
  trace = [];
  upstream = [];
  if (cookieSecret) process.env.ANON_COOKIE_SECRET = cookieSecret;
  const quiet = { error: console.error, log: console.log, warn: console.warn };
  console.error = () => {};
  console.log = () => {};
  console.warn = () => {};
  try {
    const res = await POST(
      new Request("https://stydra.test/api/try", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" },
        body: JSON.stringify(body),
      }),
    );
    const text = await res.text();
    // The two parallel counts can land in either order; the set of requests
    // and what each carried is the thing being compared.
    return { status: res.status, text, trace: [...trace].sort(), upstream: [...upstream], cookie: res.headers.get("set-cookie") };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
    console.warn = quiet.warn;
    delete process.env.ANON_COOKIE_SECRET;
  }
}

const caps = (t: string[]) => t.filter((line) => line.includes("/rest/v1/"));

/**
 * The exact request a notes press sent upstream on main (a3555a9), before
 * the topic path existed, as SHA-256 of the body string. The notes demo is
 * the product every paid visitor has been shown; this change was not allowed
 * to move one byte of it.
 *
 * An intended change to the notes demo's prompt, model or budget changes
 * these too. Regenerate them from the new request on purpose, never to make
 * this file pass.
 */
const LONG = Array.from({ length: 120 }, (_, i) => `Paragraph ${i}: ${LECTURE}`).join("\n\n");
const GOLDEN: [string, { notes: string; language?: string }, string][] = [
  ["en-short", { notes: LECTURE, language: "en" }, "a4187c00a185a28772ede654c6ff37a265af8941a8734e23723300ccd3781e7a"],
  ["ko-short", { notes: LECTURE, language: "ko" }, "6a96f00f6b18007d8de07e382d1a062583f6e75f8b24b9e4246e6d541d2bfb96"],
  ["si-short", { notes: LECTURE, language: "si" }, "8b616b091b3061505dcb8dd5cb433d054ff7b728cea933138ace805f1631e5eb"],
  ["zh-short", { notes: LECTURE, language: "zh" }, "943747ceddfb08149668f02e54d2bff23577b0a5d4edd3879e82734e356b1334"],
  ["none-short", { notes: LECTURE }, "a4187c00a185a28772ede654c6ff37a265af8941a8734e23723300ccd3781e7a"],
  ["en-long-excerpt", { notes: LONG, language: "en" }, "2e0a848f809844c7eb36735472d6f486e8a1e2628234d3a8ea98d2cc846b94c6"],
  ["hi-long-excerpt", { notes: LONG, language: "hi" }, "3efc7c76abcf8057295f4a27243d8983af237894cd7796814d4c54803d983024"],
  [
    "quotes-and-newlines",
    { notes: `  He said "stop" \\ then\n\n\tleft. ${LECTURE}  `, language: "es" },
    "f1c0fb36f84ccf9de1c49da2f95df6a8ca703f1a074ee746e5b46c41576a0491",
  ],
];

test("a notes press sends the model exactly what it sent before the topic path", async () => {
  for (const [name, body, sha] of GOLDEN) {
    const r = await press(body);
    assert.equal(r.status, 200, `${name} was refused: ${r.text.slice(0, 120)}`);
    assert.equal(r.upstream.length, 1, `${name} did not reach the model once`);
    const got = createHash("sha256").update(r.upstream[0]).digest("hex");
    assert.equal(got, sha, `the notes demo's request changed for ${name}`);
  }
});

test("a topic press reaches the model as a topic, trimmed, under the topic rules", async () => {
  const r = await press({ topic: `  ${TOPIC}\n`, language: "en" });
  assert.equal(r.status, 200, r.text.slice(0, 120));
  assert.ok(r.text.includes('"t":"card"'), "the demo's cards never reached the visitor");
  assert.equal(r.upstream.length, 1);
  assert.equal(r.upstream[0], buildTryRequest({ topic: TOPIC, language: "en" }), "the route sent something other than buildTryRequest's body");
  const sent = JSON.parse(r.upstream[0]) as Sent;
  assert.ok(sent.messages[0].content.endsWith(`TOPIC:\n${TOPIC}`), "the topic was sent untrimmed or unlabelled");
  assert.ok(!sent.system[0].text.includes(GROUNDING), "a topic demo was built under the notes grounding");
  for (const rule of TOPIC_RULES) assert.ok(sent.system[0].text.includes(rule));
});

test("a two-character subject is a topic, in the scripts where one is two characters", async () => {
  for (const subject of ["化学", "물리", "AI"]) {
    const r = await press({ topic: subject, language: "zh" });
    assert.equal(r.status, 200, `"${subject}" was refused: ${r.text.slice(0, 120)}`);
    assert.ok((JSON.parse(r.upstream[0]) as Sent).messages[0].content.endsWith(`TOPIC:\n${subject}`));
  }
});

test("notes and a topic together are refused before any cap moves", async () => {
  for (const body of [
    { notes: LECTURE, topic: TOPIC, language: "en" },
    { notes: LECTURE, topic: "", language: "en" },
    { notes: "", topic: TOPIC, language: "en" },
    { notes: LECTURE, topic: null, language: "en" },
  ]) {
    const r = await press(body);
    assert.equal(r.status, 400, `${JSON.stringify(body).slice(0, 60)} was built from one of its fields`);
    assert.equal(JSON.parse(r.text).code, "bad_request");
    assert.deepEqual(caps(r.trace), [], "a refused body wrote, or even read, the demo caps");
    assert.equal(r.upstream.length, 0, "a refused body reached the model");
  }
});

test("a topic too short or too long is refused with topic_length, before any cap moves", async () => {
  for (const topic of ["a", "化", "  a  ", "", " \n ", "a".repeat(TOPIC_MAX_CHARS + 1), ` ${"b".repeat(TOPIC_MAX_CHARS + 1)} `, 42, null, ["Photosynthesis"]]) {
    const r = await press({ topic, language: "en" });
    const label = JSON.stringify(topic).slice(0, 30);
    assert.equal(r.status, 400, `topic ${label} was built into a demo`);
    const body = JSON.parse(r.text);
    assert.equal(body.code, "topic_length", `topic ${label} came back as ${body.code}`);
    assert.deepEqual(body.vars, { min: TOPIC_MIN_CHARS, max: TOPIC_MAX_CHARS }, "the sentence's numbers stopped being sent");
    assert.deepEqual(caps(r.trace), [], `topic ${label} moved the demo caps`);
    assert.equal(r.upstream.length, 0, `topic ${label} reached the model`);
  }
  const at = await press({ topic: "a".repeat(TOPIC_MAX_CHARS), language: "en" });
  assert.equal(at.status, 200, "a topic at the ceiling was refused");
});

test("neither field is still the notes box's refusal", async () => {
  const r = await press({ language: "en" });
  assert.equal(r.status, 400);
  assert.equal(JSON.parse(r.text).code, "demo_empty");
  assert.deepEqual(caps(r.trace), []);
  assert.equal(r.upstream.length, 0);
});

test("a topic press moves the caps exactly as a notes press does", async () => {
  for (const cookieSecret of [undefined, "test-anon-cookie-secret-0123456789abcdef"]) {
    const which = cookieSecret ? "with the cap cookie" : "by address";
    const fromNotes = await press({ notes: LECTURE, language: "en" }, { cookieSecret });
    const fromTopic = await press({ topic: TOPIC, language: "en" }, { cookieSecret });
    assert.equal(fromNotes.status, 200, `the notes control was refused ${which}, so the comparison below is empty`);
    assert.equal(fromTopic.status, 200);
    assert.ok(
      fromNotes.trace.some((line) => line.startsWith("POST /rest/v1/anon_try_usage")),
      `the notes control never claimed a demo ${which}, so the comparison proves nothing`,
    );
    assert.deepEqual(fromTopic.trace, fromNotes.trace, `a topic press claims, counts or releases the demo differently ${which}`);
    assert.equal(Boolean(fromTopic.cookie), Boolean(fromNotes.cookie), `a topic press mints the cap cookie differently ${which}`);
  }
});

test("a stranger whose demo is spent is refused a topic as they are refused notes", async () => {
  for (const cookieSecret of [undefined, "test-anon-cookie-secret-0123456789abcdef"]) {
    const fromNotes = await press({ notes: LECTURE, language: "en" }, { lifetime: 2, cookieSecret });
    const fromTopic = await press({ topic: TOPIC, language: "en" }, { lifetime: 2, cookieSecret });
    assert.equal(fromNotes.status, 429, "the control was not refused, so the stub isn't past the cap");
    assert.equal(JSON.parse(fromNotes.text).code, "demo_ip_used");
    assert.equal(fromTopic.status, 429, "a topic walked past the one-demo cap");
    assert.equal(JSON.parse(fromTopic.text).code, "demo_ip_used");
    assert.equal(fromTopic.upstream.length, 0, "a topic past the cap reached the model");
    assert.ok(fromNotes.trace.some((line) => line.startsWith("DELETE /rest/v1/anon_try_usage")), "the refusal no longer refunds its row");
    assert.deepEqual(fromTopic.trace, fromNotes.trace, "a refused topic press touched the caps differently from a refused notes press");
  }
});

// ── The page ────────────────────────────────────────────────────────────────

const PAGE = withoutComments(src("app/try/page.tsx"));

/** Every call of `name(` in the page, as the text between its parens. */
function calls(name: string): string[] {
  const out: string[] = [];
  const re = new RegExp(String.raw`(?<![\w.])${name}\(`, "g");
  for (let m = re.exec(PAGE); m; m = re.exec(PAGE)) {
    const open = m.index + m[0].length - 1;
    out.push(PAGE.slice(open + 1, closeParen(PAGE, open) - 1));
  }
  return out;
}

test("the topic box posts a topic, and the notes box notes", () => {
  const fetchAt = PAGE.indexOf('fetchWithDeadline("/api/try"');
  assert.ok(fetchAt > 0, "the demo's request is gone");
  const request = PAGE.slice(fetchAt, closeParen(PAGE, PAGE.indexOf("(", fetchAt)));
  const body = /\bbody:\s*([^\n]+)/.exec(request)?.[1] ?? "";
  const stringified = [...body.matchAll(/JSON\.stringify\(\{([^}]*)\}\)/g)].map((m) => m[1]);
  assert.equal(stringified.length, 2, `the body is not one of two shapes: ${body}`);
  const topicBody = stringified.find((s) => /\btopic:/.test(s));
  const notesBody = stringified.find((s) => /\bnotes:/.test(s));
  assert.ok(topicBody, "a topic press no longer posts `topic`");
  assert.ok(notesBody, "a notes press no longer posts `notes`");
  assert.ok(!/\bnotes\b/.test(topicBody), "a topic press posts the notes too — the route refuses both");
  assert.ok(!/\btopic\b|\basked\b/.test(notesBody), "a notes press posts the topic too — the route refuses both");
  // Which one is decided by the mode, trimmed, not by what happens to be typed.
  assert.match(PAGE, /const asked = topicOpen \? topic\.trim\(\) : null;/, "the press stopped reading the mode, or stopped trimming");
  assert.match(topicBody, /\btopic:\s*asked\b/, "the topic body is not the press's own trimmed topic");
});

test("a topic is never written to the notes draft that rides through signup", () => {
  const saves = calls("savePendingNotes");
  assert.equal(saves.length, 1, `savePendingNotes is called from ${saves.length} places, not the one draft effect`);
  assert.equal(saves[0].trim(), "notes", `the draft is saved from \`${saves[0]}\`, not the notes box`);
  // Nor any other storage, by any other door.
  for (const store of [String.raw`(?:localStorage|sessionStorage)\.setItem`, "savePendingPack", "savePendingTopic"]) {
    for (const args of calls(store)) {
      assert.ok(!/\btopic\b|\basked\b/.test(args), `the topic reaches storage: ${args.slice(0, 80)}`);
    }
  }
  const input = tag(PAGE, PAGE.lastIndexOf("<input", PAGE.indexOf('id="try-topic"')));
  assert.ok(input.includes('id="try-topic"'), "the topic box is not an input");
  assert.ok(!/savePending|Storage/.test(input), "the topic box writes to storage as it is typed in");
});

test("the notes box is written only from the notes box, the draft, a photo and our sample", () => {
  // The draft above saves `notes`, so it is only as clean as what writes
  // `notes`. In review, `if (asked !== null) setNotes(asked);` passed every
  // test: savePendingNotes still read `notes`, and the topic went through the
  // box into the draft that /upload pastes back. So every write of the box is
  // listed here with where its value comes from, and a write the list does
  // not know fails, whatever it is called with.
  const declared = /const \[notes, setNotes\] = useState\(""\);/g;
  assert.equal([...PAGE.matchAll(declared)].length, 1, "the notes state is not one useState that starts empty");
  const writes = calls("setNotes");
  assert.equal(
    [...PAGE.matchAll(/\bsetNotes\b/g)].length,
    writes.length + 1,
    "setNotes is handed on as a value (a prop, a callback, an alias), so its calls are not all here",
  );
  // What each write may be passed. The two "" are the clears that go with a
  // pack; the three words are the local reads checked below.
  const KNOWN = ['""', '""', "(current) => current || draft", "(current) => current || early", "e.target.value", "pastedSample.current", "text", "typed"];
  assert.deepEqual(writes.map((a) => a.trim()).sort(), [...KNOWN].sort(), "a write of the notes box that this list does not know about");
  for (const args of writes) {
    assert.ok(!/\btopic\b|\basked\b/.test(args), `the notes box is written from the topic: setNotes(${args.trim()})`);
  }

  // Where the named reads come from: the nearest `const` of that name before
  // the write, which is the one the write sees.
  const SOURCES: Record<string, string> = {
    draft: "readPendingNotes()",
    early: "notesRef.current?.value",
    text: 'typeof answer.data.text === "string" ? answer.data.text : ""',
    typed: 'notes || notesRef.current?.value || ""',
  };
  for (const m of PAGE.matchAll(/(?<![\w.])setNotes\(/g)) {
    const open = m.index + m[0].length - 1;
    const name = /(\w+)\s*$/.exec(PAGE.slice(open + 1, closeParen(PAGE, open) - 1))?.[1] ?? "";
    if (!(name in SOURCES)) continue;
    const decls = [...PAGE.slice(0, m.index).matchAll(new RegExp(String.raw`\bconst ${name} = ([^;]+);`, "g"))];
    assert.ok(decls.length > 0, `setNotes reads \`${name}\`, and nothing declares it above`);
    assert.equal(decls[decls.length - 1][1], SOURCES[name], `\`${name}\`, which setNotes writes into the box, is no longer read from ${SOURCES[name]}`);
  }

  // notesRef is the notes box and nothing else, so `.value` on it is notes.
  const refs = [...PAGE.matchAll(/ref=\{notesRef\}/g)];
  assert.equal(refs.length, 1, `notesRef is attached to ${refs.length} elements`);
  const textarea = tag(PAGE, PAGE.lastIndexOf("<textarea", refs[0].index));
  assert.ok(textarea.includes('id="try-notes"') && textarea.includes("ref={notesRef}"), "notesRef is on something other than the notes box");
  assert.ok(!/notesRef\.current\s*=(?!=)/.test(PAGE), "notesRef is pointed at an element by hand");
  assert.ok(textarea.includes("setNotes(e.target.value)"), "the notes box's own typing is not what writes e.target.value");
  const topicBox = tag(PAGE, PAGE.lastIndexOf("<input", PAGE.indexOf('id="try-topic"')));
  assert.ok(!/setNotes|notesRef/.test(topicBox), "the topic box writes to, or is read as, the notes box");

  // And the sample is ours: the locale's paragraph or the English one.
  assert.equal([...PAGE.matchAll(/const pastedSample = useRef\(SAMPLE\);/g)].length, 1, "the sample ref no longer starts as our paragraph");
  const samples = [...PAGE.matchAll(/pastedSample\.current\s*=(?!=)\s*([^;]+);/g)].map((x) => x[1]);
  assert.deepEqual(samples, ["(await sampleNotes(lang)) ?? SAMPLE"], "pastedSample, which setNotes writes into the box, is set from something other than our sample");
});

test("nothing typed in the topic box reaches a URL or an event", () => {
  for (const fn of ["track", "useFunnelOnce", "logFunnel", "funnelEvent", "router\\.push", "router\\.replace", "carry"]) {
    for (const args of calls(fn)) {
      assert.ok(!/\btopic\b|\basked\b/.test(args), `${fn.replace("\\", "")}(…) carries the topic: ${args.slice(0, 80)}`);
    }
  }
  assert.ok(!/[?&]topic=/.test(PAGE), "a URL on /try carries a topic parameter");
});

test("a refused topic press's signup link promises no draft", () => {
  // Every DRAFT_SIGNUP on the live-refusal path is behind `!topicOpen`; the one
  // in SpentCta is drawn only on mount, before a topic can have been asked for.
  const draftLinks = [...PAGE.matchAll(/href=\{[^\n]*DRAFT_SIGNUP[^\n]*\}/g)].map((m) => m[0]);
  const unguarded = draftLinks.filter((h) => !h.includes("!topicOpen &&") && !h.includes("carry(draftStashed ? DRAFT_SIGNUP"));
  assert.deepEqual(unguarded, [], "a signup link carries the notes draft after a topic press");
  assert.ok(draftLinks.some((h) => h.includes("!topicOpen && draftStashed ? DRAFT_SIGNUP")), "the alert's link no longer asks whether the press was a topic");
  assert.match(PAGE, /const spentSlot = spent === "mount"/, "SpentCta can now be drawn after a press, where a topic may have been asked");
});

test("the topic box is labelled, capped at the route's ceiling, and gates the button by the route's rule", () => {
  assert.match(PAGE, /<label\s+htmlFor="try-topic"/, "the topic box lost its label");
  const at = PAGE.indexOf('id="try-topic"');
  const open = PAGE.lastIndexOf("<input", at);
  const input = tag(PAGE, open);
  assert.ok(input.includes("maxLength={TOPIC_MAX_CHARS}"), "the topic box takes more than the route will");
  assert.ok(input.includes('placeholder={t("uploads.topicPlaceholder")}'));
  // Since w41 (try-empty-press) an empty notes box no longer disables it;
  // only a topic that does not fit does.
  assert.match(PAGE, /disabled=\{[^\n]*mounted && topicOpen && !topicFits\(topic\)\)\}/, "the button stopped holding a topic to topicFits");
  for (const key of ["uploads.topicHint", "uploads.topicBack", "uploads.topicCaveat", "uploads.topicLabel"]) {
    assert.ok(PAGE.includes(`t("${key}")`), `${key} is no longer said on /try`);
  }
});
