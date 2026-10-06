/**
 * The Podcast Recap script, as a student reads it under the player.
 *
 * It is read twice: aloud, by the browser's voice, and on screen, where it is
 * also the whole product on a phone with no voice for the language.
 * lib/speech.ts strips the markdown characters before it speaks, so the ear
 * was protected. The eye was not. The route returned the model's text as it
 * came, the page printed it in one `<p>`, and the store kept it, so a recap a
 * student spent one of seven on read
 *
 *     **[INTRO]** ## Part one Today we cover *photosynthesis*. Second paragraph.
 *
 * as one unbroken block, on every return. And the prompt that produced it
 * asked for a "podcast host" who was "fun, engaging" and "energetic", which
 * is where the stage directions and the hype came from.
 *
 * Three guards: the route cleans what it sends (driven end to end, its own
 * POST against a provider stub), the screen cleans what it shows and what it
 * speaks with the same function (so a recap kept before the fix is plain
 * too), and the prompt asks for plain sentences in the first place.
 *
 * What none of this proves is that the model now writes well. That takes a
 * model call, and this suite makes none.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { recapParagraphs, recapScript } from "../lib/recap-script";
import { splitForSpeech } from "../lib/speech";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const STUDENT = "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c";

/** The brief's script: every decoration a model asked for a podcast writes. */
const DECORATED = "**[INTRO]**\n\n## Part one\nToday we cover *photosynthesis*.\n\nSecond paragraph.";

/* ---------------------------------------------------------------- the route */

let reply: { text: string; stop: string } = { text: DECORATED, stop: "end_turn" };
/** The prompt the route sent the provider, as the provider received it. */
let asked = "";
let writes: { method: string; body: string }[] = [];
let server: Server;
const realFetch = globalThis.fetch;

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(JSON.stringify(body));
      };
      if (url.startsWith("/auth/v1/user")) {
        return json(200, { id: STUDENT, email: "recap@school.test", aud: "authenticated" });
      }
      if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "max" }]);
      if (url.startsWith("/rest/v1/api_usage")) {
        if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
        if (method === "POST") return json(201, []);
        if (method === "PATCH" || method === "DELETE") {
          writes.push({ method, body: raw });
          return json(204, []);
        }
        return json(200, [{ id: 42 }]);
      }
      return json(200, []);
    });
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
      const sent = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
      asked = sent.messages[0].content;
      return Response.json({
        model: "claude-haiku-4-5-20251001",
        stop_reason: reply.stop,
        usage: { input_tokens: 100, output_tokens: 50 },
        content: reply.text ? [{ type: "text", text: reply.text }] : [],
      });
    }
    throw new Error(`test: blocked request to ${url}`);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

type Answer = { status: number; script?: string; truncated?: boolean; code?: string; keys: string[] };

/** One recap request, answered by the provider with `text`. */
async function recap(text: string, stop = "end_turn", extra: Record<string, unknown> = {}) {
  const { POST } = (await import("../app/api/podcast/route")) as { POST: (req: Request) => Promise<Response> };
  reply = { text, stop };
  asked = "";
  writes = [];
  const quiet = { error: console.error, log: console.log, warn: console.warn };
  console.error = () => {};
  console.log = () => {};
  console.warn = () => {};
  try {
    const res = await POST(
      new Request("https://stydra.test/api/podcast", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: JSON.stringify({ notes: "Light reactions happen in the thylakoid membranes.", title: "Photosynthesis", ...extra }),
      }),
    );
    const payload = ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const answer: Answer = {
      status: res.status,
      script: typeof payload.script === "string" ? payload.script : undefined,
      truncated: typeof payload.truncated === "boolean" ? payload.truncated : undefined,
      code: typeof payload.code === "string" ? payload.code : undefined,
      keys: Object.keys(payload).sort(),
    };
    return answer;
  } finally {
    Object.assign(console, quiet);
  }
}

test("a decorated script leaves the route as two plain paragraphs", async () => {
  const got = await recap(DECORATED);
  assert.equal(got.status, 200);
  assert.deepEqual(got.keys, ["script", "truncated"], "the response shape is unchanged");
  assert.equal(got.truncated, false);
  const script = got.script ?? "";
  assert.doesNotMatch(script, /\*\*/, "no bold markers");
  assert.doesNotMatch(script, /\*/, "no emphasis markers");
  assert.doesNotMatch(script, /^\s*#/m, "no heading marker at the start of a line");
  assert.doesNotMatch(script, /\[INTRO\]/, "no stage direction");
  assert.equal(script, "Part one\nToday we cover photosynthesis.\n\nSecond paragraph.");
  // Nothing went back on the meter: this is the ordinary good ending.
  assert.deepEqual(writes, []);
});

test("a dash between two words leaves the route as a comma, and a speaker label is not sent", async () => {
  const got = await recap("**Host:** Welcome back to Stydra!\n\nThe light reactions come first — the Calvin cycle follows.");
  assert.equal(got.script, "Welcome back to Stydra!\n\nThe light reactions come first, the Calvin cycle follows.");
});

test("a script cut off at the ceiling is still cleaned, and still says it was cut", async () => {
  const got = await recap("## Part one\nToday we cover **photosynthesis** and the", "max_tokens");
  assert.equal(got.status, 200);
  assert.equal(got.truncated, true);
  assert.equal(got.script, "Part one\nToday we cover photosynthesis and the");
});

test("a reply that was only stage furniture is the empty answer, voided and not refunded", async () => {
  const got = await recap("**[INTRO]**\n\n[Upbeat music]");
  assert.equal(got.status, 502);
  assert.equal(got.code, "ai_empty");
  assert.equal(got.script, undefined);
  assert.equal(writes.filter((w) => w.method === "PATCH" && w.body.includes('"podcast:void"')).length, 1);
  assert.equal(writes.filter((w) => w.method === "DELETE").length, 0);
});

test("the prompt asks for plain spoken sentences and no longer for a hyped host", async () => {
  await recap(DECORATED);
  assert.notEqual(asked, "", "the provider was asked");
  // What it used to ask for.
  for (const gone of [/energetic/i, /fun, engaging/i, /podcast host/i, /encouraging/i]) {
    assert.doesNotMatch(asked, gone);
  }
  // The prompt does not itself use the punctuation it forbids.
  assert.doesNotMatch(asked, /[—–]/, "no dash in the prompt text");
  // What it asks for now: plain text, by name, and each decoration ruled out.
  assert.match(asked, /plain text/i);
  assert.match(asked, /plain spoken sentences/i);
  for (const banned of [/asterisks/i, /headings/i, /emoji/i, /stage directions/i, /speaker labels/i, /no dashes/i]) {
    assert.match(asked, banned);
  }
  assert.match(asked, /the night before the exam/i);
  // What it kept: the open, the close, the length, the title and the notes.
  assert.match(asked, /welcoming the listener back to Stydra/);
  assert.match(asked, /wishing them luck on the exam/);
  assert.match(asked, /under 400 words/);
  assert.match(asked, /"Photosynthesis"/);
  assert.match(asked, /Light reactions happen in the thylakoid membranes\./);
});

test("the language line is still the last thing the prompt says", async () => {
  await recap(DECORATED);
  const english = asked;
  await recap(DECORATED, "end_turn", { language: "ko" });
  assert.ok(asked.startsWith(english), "the Korean prompt is the English one with a line added");
  assert.match(asked.slice(english.length), /Korean/);
});

/* --------------------------------------------------------------- the cleaner */

test("what a model asked for a podcast writes comes off, in every script", () => {
  assert.equal(recapScript(DECORATED), "Part one\nToday we cover photosynthesis.\n\nSecond paragraph.");
  assert.equal(recapScript("[Upbeat music]\n\nWelcome back.\n\n(pause)\n\nThat is the recap."), "Welcome back.\n\nThat is the recap.");
  assert.equal(recapScript("Narrator: Welcome back.\nSpeaker 1: Good luck."), "Welcome back.\nGood luck.");
  assert.equal(recapScript("**[인트로]**\n\n## 1부\n오늘은 *광합성*을 다룹니다.\n\n**명반응**은 틸라코이드 막에서 일어나요."),
    "1부\n오늘은 광합성을 다룹니다.\n\n명반응은 틸라코이드 막에서 일어나요.");
  assert.equal(recapScript("*電子伝達系*が正解です。"), "電子伝達系が正解です。");
});

test("what is content stays: a bracket in a sentence, a concentration, the working", () => {
  for (const kept of [
    "The pH falls as [H+] rises.",
    "[H+]",
    "(a + b)",
    "[1]",
    "Area = 1/2 * b * h, so 3 * 4 = 12.",
    "A host: the organism a parasite lives on.",
    "2 *x*y and 4*3",    "Welcome back to Stydra. Today, photosynthesis.",
    "1948 පෙබරවාරි 4 වන දින ශ්‍රී ලංකාව නිදහස ලැබුවා.",
  ]) {
    assert.equal(recapScript(kept), kept);
  }
});

test("cleaning twice changes nothing, so the route, the screen and the voice agree", () => {
  for (const raw of [
    DECORATED,
    "**Host:** Welcome back!\n\n## Part one\nToday we cover *photosynthesis* — the **light reactions** first.\n\n- Second paragraph.",
    "[INTRO]\n\n\n\nOne.\n\n(pause)\n\n\nTwo.",
    "Host: Host: twice",
  ]) {
    const once = recapScript(raw);
    assert.equal(recapScript(once), once, JSON.stringify(raw));
  }
});

test("the paragraphs are the ones separated by a blank line", () => {
  assert.deepEqual(recapParagraphs(DECORATED), ["Part one\nToday we cover photosynthesis.", "Second paragraph."]);
  assert.deepEqual(recapParagraphs("One.\n\n\n\nTwo.\n \nThree."), ["One.", "Two.", "Three."]);
  assert.deepEqual(recapParagraphs("One line only."), ["One line only."]);
  assert.deepEqual(recapParagraphs("[INTRO]"), []);
});

test("the voice is handed the same words the screen shows", () => {
  // The screen draws recapParagraphs; the voice gets recapScript through
  // splitForSpeech. Word for word they are one text.
  const words = (s: string) => s.split(/\s+/).filter(Boolean);
  const raw = "**Host:** Welcome back!\n\n## Part one\nToday we cover *photosynthesis* — the **light reactions** first.";
  assert.deepEqual(words(splitForSpeech(recapScript(raw)).join(" ")), words(recapParagraphs(raw).join(" ")));
});

/* ---------------------------------------------------------------- the screen */

const PAGE = withoutComments(src("app/podcast/page.tsx"));

test("the screen draws the script as paragraphs, not as one block", () => {
  assert.doesNotMatch(PAGE, /<p\b[^>]*>\s*\{script\}\s*<\/p>/, "the script is not printed whole inside a single <p>");
  assert.doesNotMatch(PAGE, />\s*\{script\}\s*</, "nor whole inside anything else");
  const at = PAGE.indexOf("recapParagraphs(script).map(");
  assert.notEqual(at, -1, "the script is drawn from recapParagraphs(script)");
  assert.equal(PAGE.split("recapParagraphs(").length - 1, 1, "in one place");
  const drawn = PAGE.slice(at, PAGE.indexOf("</p>", at));
  assert.match(drawn, /<p\b[^>]*>\s*\{\w+\}\s*$/, "one <p> per paragraph");
  // It sits under the script label, in the panel it always did.
  const label = PAGE.lastIndexOf('t("podcast.scriptLabel")', at);
  assert.ok(label !== -1 && at - label < 600, "under the script label");
});

test("every script that reaches the screen or the voice goes through the cleaner", () => {
  // The state is only ever written by a setter that cleans, which is what
  // covers a recap kept before the route cleaned them: Listen again hands the
  // kept script to setScript and to speak, and both run recapScript.
  assert.match(PAGE, /const \[script, setScriptState\] = useState<string \| null>\(null\);/);
  assert.match(PAGE, /const setScript = \(next: string \| null\) => setScriptState\(next === null \? null : recapScript\(next\)\);/);
  assert.equal(PAGE.split("setScriptState(").length - 1, 1, "nothing sets the state around the cleaner");
  // And the one call into the speech engine is handed the cleaned text.
  assert.deepEqual(PAGE.match(/speakText\([^,]*,/g), ["speakText(recapScript(text),"]);
});

test("the route cleans the script before it decides the answer was empty", () => {
  const route = withoutComments(src("app/api/podcast/route.ts"));
  const cleaned = route.indexOf("const script = recapScript(prose.text);");
  const empty = route.indexOf("if (!script)");
  assert.notEqual(cleaned, -1);
  assert.ok(empty > cleaned, "cleaned first, then the empty check");
  assert.match(route, /NextResponse\.json\(\{ script, truncated \}\)/);
});

test("the cleaner can be loaded by the page: nothing in it is server-only", () => {
  for (const file of ["lib/recap-script.ts", "lib/model-json.ts", "lib/markdown-inline.ts"]) {
    const imports = [...withoutComments(src(file)).matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
    for (const from of imports) {
      assert.match(from, /^\.\/(model-json|markdown-inline)$/, `${file} imports ${from}`);
    }
  }
});
