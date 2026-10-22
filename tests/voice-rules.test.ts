/**
 * The tutor, the photo solver and the deep dive are asked for the plain voice
 * the quiz explanation already has, and a voice reply is cleaned before it is
 * shown.
 *
 * lib/explain-prompt.ts records what a prompt asking for a "warm, specific
 * tutor" gets back: "Your cards show that… **consistent use**—just like…". It
 * fixed that for one screen by naming the habits. The three longest things the
 * model writes for a student were still asked for the old way: the tutor to be
 * "warm" and "encouraging" and to "praise", in a prompt written with dashes
 * down to the example questions it shows the model; the solver to "be thorough"
 * with no word about headings or rules; the deep dive to be a "brilliant
 * teacher" who opens on a "hook" and closes on something "punchy".
 *
 * Read off the prompts that actually go out, from the real handlers against a
 * stub Supabase and a stub provider, rather than off the routes' source: what
 * counts is the text the model receives after every interpolation. No model is
 * asked anything here, so this file proves the request and not the reply.
 *
 * One thing it cannot hold. `languageInstruction` (lib/i18n/content-language.ts)
 * is appended to every prompt in nine of the ten languages and is itself
 * written with two dashes; the frozen card prompts are hashed with it in, so it
 * is not this file's to change. The dash check below is on each route's own
 * words, with that note taken out, and says so where it does it.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { explainSystemPrompt, EXPLAIN_ASK } from "../lib/explain-prompt";
import { languageInstruction } from "../lib/i18n/content-language";
import {
  EVERYDAY_WORDS,
  MATH_FORMAT,
  NO_CLOSING_ENCOURAGEMENT,
  NO_DASHES,
  NO_OPENERS,
  PLAIN_TEXT,
  plainTextRule,
} from "../lib/voice-rules";

const USER = "66666666-6666-4666-8666-666666666666";

/** What the stub provider says back to everything but a hint. */
let reply = "";
/** The prompt of every provider call one request made, in the order they left. */
let sent: string[] = [];

let server: Server;
const realFetch = globalThis.fetch;

/** The text a Messages request hands the model: `system` when there is one, else the user turn's text. */
function promptOf(body: unknown): string {
  const parsed = JSON.parse(String(body)) as {
    system?: string | { type: string; text: string }[];
    messages: { content: string | { type: string; text?: string }[] }[];
  };
  if (typeof parsed.system === "string") return parsed.system;
  // The tutor sends its system prompt as blocks, the fixed rules cached (w71).
  if (Array.isArray(parsed.system)) return parsed.system.map((b) => b.text).join("\n\n");
  const content = parsed.messages[0].content;
  const text = typeof content === "string" ? content : content.find((b) => b.type === "text")?.text;
  assert.ok(typeof text === "string", "a call went out with no text in it: this test reads the wrong field");
  return text;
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
      return json(200, { id: USER, email: "voice@school.test", aud: "authenticated" });
    }
    // Max, so the deep dive's plan gate and every quota are out of the way.
    if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "max" }]);
    if (url.startsWith("/rest/v1/api_usage")) {
      if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
      if (method === "POST") return json(201, []);
      if (method === "PATCH" || method === "DELETE") return json(204, []);
      return json(200, [{ id: 7 }]);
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
    if (!url.startsWith("https://api.anthropic.com/")) throw new Error(`test: blocked request to ${url}`);
    const prompt = promptOf(init?.body);
    sent.push(prompt);
    // The hint's prompt is the one that asks for a labelled "HINT:" line back.
    const text = prompt.includes("HINT:")
      ? "SUBJECT: Algebra\nPROBLEM: Solve x² = 4\nHINT: Which two numbers square to 4?"
      : reply;
    return Response.json({
      model: "claude-haiku-4-5-20251001",
      content: [{ type: "text", text }],
      stop_reason: "end_turn",
      usage: { input_tokens: 100, output_tokens: 40 },
    });
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

type Post = (req: Request) => Promise<Response>;

/** One request to `route` with the stub provider answering `says`. */
async function ask(route: "chat" | "solve" | "deepdive", body: Record<string, unknown>, says: string) {
  const { POST } = (await import(`../app/api/${route}/route`)) as { POST: Post };
  reply = says;
  sent = [];
  const quiet = { error: console.error, log: console.log };
  console.error = () => {};
  console.log = () => {};
  try {
    const res = await POST(
      new Request(`https://stydra.test/api/${route}`, {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    const text = await res.text();
    assert.equal(res.status, 200, `the stub ${route} request failed, so nothing was read: ${text}`);
    return { json: JSON.parse(text) as Record<string, unknown>, sent: [...sent] };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
  }
}

/** A pack and a question with no dash in them, so a dash in the prompt is the route's. */
const PACKS = [
  { title: "Osmosis", flashcards: [{ question: "What is osmosis?", answer: "Water moving across a membrane." }] },
];
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const SOLUTION = "1. Take √ of both sides: x = ±2\n2. Final answer: x = 2 or x = −2";
const ARTICLE = JSON.stringify({ title: "Osmosis", content: "Water moves.\n\nIt keeps moving." });

/** Every prompt the three routes send, by name, for a student writing in `language`. */
async function everyPrompt(language: string): Promise<Record<string, string>> {
  const turn = { message: "What is osmosis?", packs: PACKS, history: [], language };
  const typed = await ask("chat", turn, "Water moves.");
  const voice = await ask("chat", { ...turn, voiceMode: true }, "Water moves.");
  const lecture = await ask("chat", { ...turn, voiceMode: true, lectureMode: true }, "Water moves.");
  const solve = await ask("solve", { imageBase64: PNG, mimeType: "image/png", language }, SOLUTION);
  const deepdive = await ask("deepdive", { topics: "Osmosis, diffusion", title: "Osmosis", language }, ARTICLE);
  const hint = solve.sent.find((p) => p.includes("HINT:"));
  const solution = solve.sent.find((p) => !p.includes("HINT:"));
  assert.ok(hint && solution, "a solve sent fewer than two prompts: this test lost one of the calls");
  assert.equal(typed.sent.length, 1);
  assert.equal(deepdive.sent.length, 1);
  return {
    "chat (typed)": typed.sent[0],
    "chat (voice)": voice.sent[0],
    "chat (lecture)": lecture.sent[0],
    "solve (hint)": hint,
    "solve (solution)": solution,
    deepdive: deepdive.sent[0],
  };
}

/** The words the old prompts asked for the old voice in. */
const OLD_VOICE = ["Warm, encouraging", "praise", "hook", "punchy", "brilliant teacher", "be encouraging", "Be thorough"];

/** A dash doing a comma's job: an em or en dash anywhere, or a spaced hyphen that is not a list bullet. */
function dashesIn(prompt: string): string[] {
  const found: string[] = [];
  for (const line of prompt.split("\n")) {
    const text = line.replace(/^\s*-\s+/, "");
    if (/[—–]/.test(text) || /\s-{1,2}\s/.test(text)) found.push(line.trim());
  }
  return found;
}

test("the shared sentences do not use the marks they ban", () => {
  for (const rule of [PLAIN_TEXT, NO_DASHES, NO_OPENERS, NO_CLOSING_ENCOURAGEMENT, EVERYDAY_WORDS, MATH_FORMAT, plainTextRule(", no lists")]) {
    assert.deepEqual(dashesIn(rule), [], `a rule is written with a dash: ${rule}`);
    assert.doesNotMatch(rule, /\*\*|^#|`/, `a rule is written in markdown: ${rule}`);
  }
  assert.match(PLAIN_TEXT, /^Plain text only\./);
  for (const banned of ["markdown", "asterisks", "bold", "headings"]) assert.ok(PLAIN_TEXT.includes(banned), `PLAIN_TEXT lost ${banned}`);
  assert.match(NO_DASHES, /no dashes used as punctuation/);
  assert.match(NO_DASHES, /comma or a full stop/, "a ban with nothing to write instead gets a semicolon");
  for (const opener of ['"Your cards show"', '"According to"', '"Great question"', '"Good try"', '"Actually"', '"I"']) {
    assert.ok(NO_OPENERS.includes(opener), `NO_OPENERS lost ${opener}`);
  }
  assert.equal(plainTextRule(), `${PLAIN_TEXT}, and ${NO_DASHES}`);
  assert.equal(plainTextRule(", no lists"), `${PLAIN_TEXT}, no lists, and ${NO_DASHES}`);
});

test("the quiz explanation is built from the shared sentences and did not change by a byte", () => {
  // The hashes are of what main sent before the sentences moved to
  // lib/voice-rules.ts. That wording was tuned against live replies
  // (lib/explain-prompt.ts), so moving it must not reword it.
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  assert.equal(sha(explainSystemPrompt("")), "62706781b4edbce8e96ecfee8519e9a72fce6a5102d95042c012f5a7f497dac8");
  assert.equal(
    sha(explainSystemPrompt(languageInstruction("ko"))),
    "5233367397d52443a06d4400952833617195585b808bbfffbb2d20ffbe066ce2",
  );
  assert.equal(sha(EXPLAIN_ASK), "da0ff2d8d63a8b3ba96e38598546fb2b470a556bcd5e2849200c5179051bf94e");
  const prompt = explainSystemPrompt("");
  for (const rule of [plainTextRule(", no lists"), NO_OPENERS, EVERYDAY_WORDS, NO_CLOSING_ENCOURAGEMENT]) {
    assert.ok(prompt.includes(rule), `the explanation no longer says: ${rule}`);
  }
});

test("nothing sent to the model in English holds a dash or asks for the old voice", async () => {
  const prompts = await everyPrompt("en");
  assert.equal(Object.keys(prompts).length, 6);
  for (const [name, prompt] of Object.entries(prompts)) {
    assert.deepEqual(dashesIn(prompt), [], `${name} is written with a dash, which is how a model learns to write one`);
    for (const word of OLD_VOICE) {
      assert.ok(!prompt.toLowerCase().includes(word.toLowerCase()), `${name} still asks for "${word}"`);
    }
    assert.doesNotMatch(prompt, /\*\*|^#{1,6} /m, `${name} is written in the markdown it bans`);
  }
});

test("every prompt carries the plain-text and no-dash rules in the shared words", async () => {
  const prompts = await everyPrompt("en");
  for (const [name, prompt] of Object.entries(prompts)) {
    assert.ok(prompt.includes(PLAIN_TEXT), `${name} does not ask for plain text`);
    assert.ok(prompt.includes(NO_DASHES), `${name} does not rule out dashes`);
    assert.ok(prompt.includes(EVERYDAY_WORDS), `${name} does not ask for everyday words`);
    assert.ok(prompt.indexOf(PLAIN_TEXT) < prompt.indexOf(NO_DASHES), `${name} has the two halves of the line out of order`);
  }
});

test("the tutor, both solver calls and the deep dive are told how to write math", async () => {
  const prompts = await everyPrompt("en");
  for (const [name, prompt] of Object.entries(prompts)) {
    assert.ok(prompt.includes(MATH_FORMAT), `${name} says nothing about how to write a formula`);
  }
});

test("the tutor keeps its loop, its modes and the answer-first rule, in the desk voice", async () => {
  const prompts = await everyPrompt("en");
  const typed = prompts["chat (typed)"];
  assert.match(typed, /friend who knows the subject would across a desk/);
  assert.match(typed, /FEYNMAN TECHNIQUE/);
  assert.match(typed, /^2\. ALWAYS end with a question\b/m);
  assert.match(typed, /\nQUIZ MODE:\n/);
  assert.match(typed, /give the answer itself, clearly and up front/);
  assert.ok(typed.includes(NO_OPENERS), "the tutor may still open with a warm-up");
  assert.ok(typed.includes(NO_CLOSING_ENCOURAGEMENT), "the tutor may still close on encouragement");
  // Steps are the one list a typed reply may hold.
  assert.match(typed, /Number lines 1\., 2\., 3\. only when you are listing steps/);
  // The example questions are what a model copies; each is whole sentences.
  const examples = typed.split("\n").filter((line) => /^\s+- "/.test(line));
  assert.equal(examples.length, 3, "the loop's example questions moved");
  for (const example of examples) assert.deepEqual(dashesIn(example), [], `an example question holds a dash: ${example}`);
  // The spoken and lecture blocks are still appended, and only when asked for.
  assert.doesNotMatch(typed, /SPOKEN ANSWER|LECTURE MODE/);
  assert.match(prompts["chat (voice)"], /\n\nSPOKEN ANSWER: /);
  assert.doesNotMatch(prompts["chat (voice)"], /LECTURE MODE/);
  assert.match(prompts["chat (lecture)"], /\n\nSPOKEN ANSWER: [^\n]+\n\nLECTURE MODE: /);
});

test("the solver numbers its steps, bans headings, bold and rules, and ends on the answer", async () => {
  const { "solve (solution)": solution, "solve (hint)": hint } = await everyPrompt("en");
  assert.match(solution, /Number the steps 1\., 2\., 3\./);
  assert.match(solution, /no headings/);
  assert.match(solution, /no asterisks or bold/);
  assert.match(solution, /no horizontal rules/);
  assert.match(solution, /The last line is the final answer on its own/);
  assert.match(solution, /Start at step 1 with no introduction/);
  // The hint still answers in the three labels lib/solve-hint.ts parses.
  assert.match(hint, /\nSUBJECT: \[[^\]]+\]\nPROBLEM: \[[^\]]+\]\nHINT: \[[^\]]+\]$/);
});

test("the deep dive is explained to a friend, as paragraphs, in the same envelope", async () => {
  const { deepdive } = await everyPrompt("en");
  assert.match(deepdive, /the way you would to a friend who missed the lecture/);
  assert.doesNotMatch(deepdive, /^You are /, "the persona is back");
  assert.match(deepdive, /paragraphs separated by blank lines/);
  assert.match(deepdive, /How "content" should read:/);
  assert.ok(deepdive.includes(`- ${plainTextRule(", no lists")} Paragraphs only.`));
  assert.match(deepdive, /Return ONLY the article in this exact JSON format, nothing else:\n\{\n {2}"title": "[^"]+",\n {2}"content": "[^"]+"\n\}$/);
  assert.match(deepdive, /"content": "The full article text with paragraphs separated by \\n\\n"/);
});

test("in another language the routes' own words are still dash-free and the language note still comes last", async () => {
  const note = languageInstruction("ko");
  assert.ok(note, "Korean gets no language instruction, so this test checks nothing");
  const prompts = await everyPrompt("ko");
  for (const [name, prompt] of Object.entries(prompts)) {
    const at = prompt.indexOf(note);
    assert.ok(at > 0, `${name} lost its language instruction`);
    assert.equal(prompt.indexOf(note, at + 1), -1, `${name} says the language note twice`);
    // The note is lib/i18n/content-language.ts's and holds dashes of its own
    // (see the header). What is checked is everything the route wrote.
    const own = prompt.slice(0, at) + prompt.slice(at + note.length);
    assert.deepEqual(dashesIn(own), [], `${name} is written with a dash outside the language note`);
    for (const rule of [PLAIN_TEXT, NO_DASHES, MATH_FORMAT]) {
      assert.ok(prompt.indexOf(rule) >= 0 && prompt.indexOf(rule) < at, `${name}: a rule comes after the language note or is gone`);
    }
    // Only the hint says anything after the note: which labels stay English.
    if (name !== "solve (hint)") assert.ok(prompt.endsWith(note), `${name} no longer ends on the language note`);
  }
});

test("a voice reply is cleaned before it is sent, and a typed one is sent as the model wrote it", async () => {
  const MARKED = "**Right**, the *rate* rises.";
  const turn = { message: "Does the rate rise?", packs: PACKS, history: [] };

  const voice = await ask("chat", { ...turn, voiceMode: true }, MARKED);
  assert.equal(voice.json.reply, "Right, the rate rises.");
  assert.equal(voice.json.truncated, false);

  // What /voice-tutor prints under the orb and reads out: no heading marker,
  // no bullet, no dash standing in for a comma.
  const shaped = await ask("chat", { ...turn, voiceMode: true }, "## Osmosis\n- Water moves — slowly.\n- It needs a `membrane`.");
  assert.equal(shaped.json.reply, "Osmosis\nWater moves, slowly.\nIt needs a membrane.");

  // The typed tutor draws its own markers; its reply is not this change's to touch.
  const typed = await ask("chat", turn, MARKED);
  assert.equal(typed.json.reply, MARKED);
  const typedShaped = await ask("chat", turn, "## Osmosis\n- Water moves — slowly.");
  assert.equal(typedShaped.json.reply, "## Osmosis\n- Water moves — slowly.");

  // `=== true`: "yes" and 1 are values a request body can hold and neither is the voice screen.
  for (const notTheVoiceScreen of ["yes", 1, "true"]) {
    const res = await ask("chat", { ...turn, voiceMode: notTheVoiceScreen }, MARKED);
    assert.equal(res.json.reply, MARKED, `voiceMode: ${JSON.stringify(notTheVoiceScreen)} was taken for the voice screen`);
  }

  // Maths said out loud keeps its operators, and a reply that is nothing but
  // a marker is still a reply rather than a blank.
  const maths = await ask("chat", { ...turn, voiceMode: true }, "Area = 1/2 * b * h, so 3 * 4 = 12.");
  assert.equal(maths.json.reply, "Area = 1/2 * b * h, so 3 * 4 = 12.");
  const onlyADash = await ask("chat", { ...turn, voiceMode: true }, "—");
  assert.equal(onlyADash.json.reply, "—");
});
