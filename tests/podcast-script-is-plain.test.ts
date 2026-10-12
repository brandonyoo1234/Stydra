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

/* ------------------------------------------- a label is a label, or it stays */

/**
 * Every script the tests below clean, so the last of them can clean each one
 * twice. A case added to a test is a case added here.
 */
const CLEANED: string[] = [];
function clean(raw: string): string {
  CLEANED.push(raw);
  return recapScript(raw);
}

test("a sentence that defines Host or Narrator keeps the word it defines", () => {
  // One unnumbered label, further down than the opening line: a definition.
  assert.equal(
    clean("Welcome back to Stydra.\n\nHost: the organism a parasite lives in.\n\nGood luck."),
    "Welcome back to Stydra.\n\nHost: the organism a parasite lives in.\n\nGood luck.",
  );
  assert.equal(
    clean("Welcome back to Stydra.\n\nNarrator: in The Great Gatsby, Nick tells the story."),
    "Welcome back to Stydra.\n\nNarrator: in The Great Gatsby, Nick tells the story.",
  );
  // In the other languages too, and never a phrase that only starts like one.
  assert.equal(clean("Bienvenido.\n\nNarrador: quien cuenta la historia."), "Bienvenido.\n\nNarrador: quien cuenta la historia.");
  assert.equal(clean("Speaker of the House: the presiding officer"), "Speaker of the House: the presiding officer");
  assert.equal(clean("Welcome.\nSpeaker of the House: the presiding officer"), "Welcome.\nSpeaker of the House: the presiding officer");
  assert.equal(clean("Welcome.\nHost:8080 is the port."), "Welcome.\nHost:8080 is the port.");
});

test("a numbered label comes off wherever it is", () => {
  assert.equal(clean("Welcome back to Stydra.\nHost 1: welcome back."), "Welcome back to Stydra.\nwelcome back.");
  assert.equal(clean("Welcome.\n\nSpeaker 2: Good luck."), "Welcome.\n\nGood luck.");
  assert.equal(clean("환영합니다.\n진행자 1: 오늘은 광합성입니다."), "환영합니다.\n오늘은 광합성입니다.");
});

test("a label that opens the script comes off, in the app's other languages as well", () => {
  assert.equal(clean("진행자: 오늘은 광합성입니다."), "오늘은 광합성입니다.");
  assert.equal(clean("[인트로]\n\n진행자: 오늘은 광합성입니다."), "오늘은 광합성입니다.");
  assert.equal(clean("ホスト：今日は光合成です。"), "今日は光合成です。");
  assert.equal(clean("主持人：今天讲光合作用。"), "今天讲光合作用。");
  assert.equal(clean("Presentadora: Bienvenidos a Stydra."), "Bienvenidos a Stydra.");
  assert.equal(clean("Animatrice : Bon retour sur Stydra."), "Bon retour sur Stydra.");
  assert.equal(clean("Moderatorin: Willkommen zurück."), "Willkommen zurück.");
  assert.equal(clean("Apresentador: Bem-vindo de volta."), "Bem-vindo de volta.");
  assert.equal(clean("होस्ट: स्टाइड्रा में वापस स्वागत है।"), "स्टाइड्रा में वापस स्वागत है।");
  assert.equal(clean("නිවේදක: Stydra වෙත නැවත සාදරයෙන් පිළිගනිමු."), "Stydra වෙත නැවත සාදරයෙන් පිළිගනිමු.");
});

test("a script written as turns loses every label, and one stray label does not make it turns", () => {
  const dialogue = [
    "Host: Welcome back to Stydra.",
    "Narrator: Today, photosynthesis.",
    "Host: Where do the light reactions happen?",
    "Narrator: In the thylakoid membranes.",
    "Host: And the Calvin cycle?",
    "Narrator: In the stroma. Good luck.",
  ].join("\n\n");
  assert.equal(
    clean(dialogue),
    "Welcome back to Stydra.\n\nToday, photosynthesis.\n\nWhere do the light reactions happen?\n\nIn the thylakoid membranes.\n\nAnd the Calvin cycle?\n\nIn the stroma. Good luck.",
  );
  // Two labelled lines further down are turns; one is a definition.
  assert.equal(clean("Intro.\n사회자: 안녕하세요.\n내레이터: 행운을 빌어요."), "Intro.\n안녕하세요.\n행운을 빌어요.");
  assert.equal(clean("Intro.\n司会：こんにちは。\nナレーター：頑張って。"), "Intro.\nこんにちは。\n頑張って。");
  assert.equal(clean("Intro.\nSprecher: Hallo.\nErzählerin: Viel Erfolg."), "Intro.\nHallo.\nViel Erfolg.");
  assert.equal(clean("Intro.\n사회자: 안녕하세요."), "Intro.\n사회자: 안녕하세요.");
  assert.equal(clean("Intro.\n旁白：故事的讲述者。"), "Intro.\n旁白：故事的讲述者。");
});

test("every word on the label list is taken off as a label, and kept as a word", () => {
  // The list in lib/recap-script.ts, spelled out one form at a time: a word
  // missing from it, or misspelled in it, fails here by name.
  const LABELS: Record<string, string[]> = {
    en: ["Host", "Narrator", "Speaker"],
    ko: ["진행자", "사회자", "호스트", "내레이터"],
    ja: ["ホスト", "司会", "ナレーター"],
    zh: ["主持人", "旁白"],
    es: ["Presentador", "Presentadora", "Narrador", "Narradora"],
    pt: ["Apresentador", "Apresentadora", "Narrador", "Narradora"],
    fr: ["Animateur", "Animatrice", "Narrateur", "Narratrice"],
    de: ["Moderator", "Moderatorin", "Sprecher", "Sprecherin", "Erzähler", "Erzählerin"],
    hi: ["होस्ट", "सूत्रधार"],
    si: ["සත්කාරක", "නිවේදක"],
  };
  assert.equal(Object.keys(LABELS).length, 10, "the ten languages the app is in");
  for (const [locale, words] of Object.entries(LABELS)) {
    for (const word of words) {
      const at = `${locale} ${word}`;
      // Opening the script, with either colon, and numbered further down.
      assert.equal(clean(`${word}: Photosynthesis today.`), "Photosynthesis today.", at);
      assert.equal(clean(`${word}：Photosynthesis today.`), "Photosynthesis today.", at);
      assert.equal(clean(`Welcome.\n${word} 2: Good luck.`), "Welcome.\nGood luck.", at);
      // As one of two turns further down.
      assert.equal(clean(`Welcome.\n${word}: One.\n${word}: Two.`), "Welcome.\nOne.\nTwo.", at);
      // Alone further down it is a word being defined, and it stays.
      assert.equal(clean(`Welcome.\n${word}: a word in the notes.`), `Welcome.\n${word}: a word in the notes.`, at);
    }
  }
});

/* --------------------------------------------- the rest of the stage furniture */

test("a stage line inside emphasis is dropped like a bare one", () => {
  assert.equal(clean("Welcome back.\n\n_[music]_\n\nGood luck."), "Welcome back.\n\nGood luck.");
  assert.equal(clean("Welcome back.\n\n*[pause]*\n\n**(intro)**\n\n__[outro]__\n\nGood luck."), "Welcome back.\n\nGood luck.");
});

test("a rule between two paragraphs is dropped and leaves one paragraph break", () => {
  for (const rule of ["---", "***", "___", "———", "* * *", "- - -", "====="]) {
    assert.equal(clean(`One.\n\n${rule}\n\nTwo.`), "One.\n\nTwo.", rule);
    assert.deepEqual(recapParagraphs(`One.\n\n${rule}\n\nTwo.`), ["One.", "Two."], rule);
  }
});

test("a quoted line is said without its mark", () => {
  assert.equal(clean("Welcome.\n\n> A quote line"), "Welcome.\n\nA quote line");
  assert.equal(clean("> > Twice quoted.\n>\n> Still quoted."), "Twice quoted.\n\nStill quoted.");
  assert.equal(clean(">\tA tabbed quote."), "A tabbed quote.");
  assert.equal(clean("> \"Know thyself.\""), "\"Know thyself.\"");
  assert.equal(clean("> 광합성은 빛을 씁니다."), "광합성은 빛을 씁니다.");
});

test("a greater-than sign that opens a line is not a quote mark", () => {
  for (const kept of [
    "pH:\n> 7.45 is alkalosis\n< 7.35 is acidosis",
    "Welcome.\n>= 90 is an A.",
    "Welcome.\n\n>5 mmol/L is high.",
    "Welcome.\n>90% passes.",
    "Welcome.\n> -5 is still negative.",
    "Welcome.\n> .5 rounds up.",
    "Welcome.\n> $50 needs a receipt.",
    "Welcome.\n> = 90 is an A.",
    "Welcome.\n> > 5 on both counts.",
    "Welcome.\n>x and <y are the bounds.",
    "Welcome.\n> ２０ は大きい。",
  ]) {
    assert.equal(clean(kept), kept);
  }
});

test("a bold or underline marker that was never closed does not reach the page", () => {
  assert.equal(clean("This is **very important and never closed"), "This is very important and never closed");
  assert.equal(clean("This is __very important and never closed"), "This is very important and never closed");
  assert.equal(clean("The light reactions come first** and the Calvin cycle follows."), "The light reactions come first and the Calvin cycle follows.");
  assert.equal(clean("**\"Chlorophyll\" is the pigment"), "\"Chlorophyll\" is the pigment");
  assert.equal(clean("이것은 **매우 중요합니다"), "이것은 매우 중요합니다");
});

test("a power, a product and a blank to fill in are not emphasis", () => {
  for (const kept of [
    "2**3 is 8 and 2 ** 3 is 8.",
    "2 * 3 and a*b",
    "The ____ is the powerhouse of the cell.",
    "Fill in a __ b.",
    "The pH falls as [H+] rises.",
    "[H+]",
    "(a + b)",
    // A pair of `__` is a name, and it was never the cleaner's to open.
    "Python calls __init__ when an object is made.",
    "The __str__ and __repr__ methods.",
    "__name__ == \"__main__\"",
    "Call obj.__len__() or __x__.",
    // A power with a sign on it, and a name spread inside brackets.
    "10**-3 per second and x**-1",
    "2**+3 and 2**.5 and 2**−1",
    "def f(*args, **kwargs)",
    "merged = {**a, **b}",
    "f(**opts.extra, key=1)",
    "rows = [**rest]",
  ]) {
    assert.equal(clean(kept), kept);
  }
});

test("an unclosed marker comes off beside a pair that stays", () => {
  assert.equal(clean("Python calls __init__ and this is __very important"), "Python calls __init__ and this is very important");
  assert.equal(clean("That was important__ and __init__ runs next."), "That was important and __init__ runs next.");
  assert.equal(clean("This is __very, __really__ important"), "This is very, __really__ important");
  assert.equal(clean("f(**kwargs) is **very important and never closed"), "f(**kwargs) is very important and never closed");
  assert.equal(clean("10**-3 is small** and that matters."), "10**-3 is small and that matters.");
  // Outside brackets a spread reads as emphasis, and one that goes on to a
  // second word inside them was never a name.
  assert.equal(clean("It is (**very important and never closed) here."), "It is (very important and never closed) here.");
  assert.equal(clean("Pass **kwargs on."), "Pass kwargs on.");
  assert.equal(clean("This is **important, and it was never closed"), "This is important, and it was never closed");
});

test("a sentence in parentheses is said; a direction in parentheses is not", () => {
  assert.equal(clean("Welcome.\n\n(That is all you need.)"), "Welcome.\n\n(That is all you need.)");
  assert.equal(clean("Welcome.\n\n(You can do this!)"), "Welcome.\n\n(You can do this!)");
  assert.equal(clean("Welcome.\n\n(pause)\n\n(pause...)\n\n[INTRO]\n\n[Music fades.]\n\nGood luck."), "Welcome.\n\nGood luck.");
});

test("a line that opens with a bracket and goes on to say something stays", () => {
  // Kills STAGE_LINE without its `$`: a direction is the whole line or nothing.
  assert.equal(clean("[Intro] Today we cover cells."), "[Intro] Today we cover cells.");
  assert.equal(clean("Welcome.\n(Light) reactions come first."), "Welcome.\n(Light) reactions come first.");
  assert.equal(clean("[인트로] 오늘은 광합성입니다."), "[인트로] 오늘은 광합성입니다.");
});

test("emphasis before a Korean or Japanese particle still comes off beside all of it", () => {
  assert.equal(
    clean("진행자: 오늘은 *광합성*을 다룹니다.\n\n---\n\n> **명반응**은 틸라코이드 막에서 일어나요."),
    "오늘은 광합성을 다룹니다.\n\n명반응은 틸라코이드 막에서 일어나요.",
  );
  assert.equal(clean("ホスト：*電子伝達系*が正解です。\n\n_[音楽]_"), "電子伝達系が正解です。");
});

test("taking one thing off does not leave another for the next cleaning", () => {
  // Each of these uncovers something: a stage line under a label, a first
  // line under a dropped direction, a label under a quote mark.
  assert.equal(clean("Host: [music]\nWelcome."), "Welcome.");
  assert.equal(clean("[INTRO]\nHost: Welcome back."), "Welcome back.");
  assert.equal(clean("> Host: Welcome back."), "Welcome back.");
  assert.equal(clean("Host:\nWelcome back.\n\nNarrator:\nGood luck."), "Welcome back.\n\nGood luck.");
  assert.equal(clean("**\n\nWelcome."), "Welcome.");
  assert.ok(CLEANED.length > 60, "the cases above were collected");
  for (const raw of CLEANED) {
    const once = recapScript(raw);
    assert.equal(recapScript(once), once, JSON.stringify(raw));
  }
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
  // recapParagraphs keeps a single line break inside a paragraph, and only
  // pre-line draws it: without it a title line runs into its first sentence.
  assert.match(drawn, /<p\b[^>]*\bclassName="[^"]*\bwhitespace-pre-line\b[^"]*"[^>]*>\s*\{\w+\}\s*$/, "a line break inside a paragraph is drawn");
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
  for (const file of ["lib/recap-script.ts", "lib/model-json.ts", "lib/markdown-inline.ts", "lib/math-plain.ts", "lib/table-row.ts", "lib/list-marker.ts", "lib/prose-dashes.ts", "lib/prose-chatter.ts"]) {
    const imports = [...withoutComments(src(file)).matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
    for (const from of imports) {
      assert.match(from, /^\.\/(model-json|markdown-inline|math-plain|table-row|list-marker|prose-dashes|prose-chatter)$/, `${file} imports ${from}`);
    }
  }
});
