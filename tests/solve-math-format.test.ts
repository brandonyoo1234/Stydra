/**
 * The photo solver is told how to write math, in both of the calls it makes.
 *
 * /solve prints the hint and the worked solution as plain text: a line at a
 * time through `stripEmphasis`, with no math renderer anywhere in the app. So
 * a formula written in LaTeX reaches a student as the code for it —
 * `\frac{1}{2}` in the middle of step 3 — and neither prompt said a word about
 * notation. Both now ask for plain Unicode, with the examples a model needs to
 * know what that means.
 *
 * Run against the real handler with a stub Supabase and a stub Anthropic, and
 * read off the prompts that actually went out, rather than off the route's
 * source: what counts is the sentence the model receives, after every
 * interpolation, in the order it receives it.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { POST } from "../app/api/solve/route";
import { contentLanguageName, languageInstruction } from "../lib/i18n/content-language";

const USER = "66666666-6666-4666-8666-666666666666";
const ROOT = join(import.meta.dirname, "..");

/** The prompt text of each Anthropic call, keyed by which half it asked for. */
let prompts: { hint?: string; solution?: string } = {};

let server: Server;
const realFetch = globalThis.fetch;

/** A Messages API reply carrying `text`. */
function said(text: string): Response {
  return new Response(
    JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      content: [{ type: "text", text }],
      stop_reason: "end_turn",
      usage: { input_tokens: 1200, output_tokens: 40 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

/** The text block of one Messages API request body — the prompt, minus the photo. */
function promptOf(body: unknown): string {
  const parsed = JSON.parse(String(body)) as {
    messages: { content: { type: string; text?: string }[] }[];
  };
  const text = parsed.messages[0].content.find((b) => b.type === "text")?.text;
  assert.ok(typeof text === "string", "a solve call went out with no text block — this test reads the wrong field");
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
      return json(200, { id: USER, email: "math@school.test", aud: "authenticated" });
    }
    if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "free" }]);
    if (url.startsWith("/rest/v1/api_usage")) {
      // One solve used this month: under every cap it is checked against.
      if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
      if (method === "POST") return json(201, []);
      if (method === "DELETE") return json(204, []);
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
    if (!url.startsWith("https://api.anthropic.com/")) return realFetch(input, init);
    const prompt = promptOf(init?.body);
    // The hint's prompt is the one that asks for a labelled "HINT:" line back.
    if (prompt.includes("HINT:")) {
      prompts.hint = prompt;
      return said("SUBJECT: Algebra\nPROBLEM: Solve x² = 4\nHINT: Which two numbers square to 4?");
    }
    prompts.solution = prompt;
    return said("1. Take √ of both sides: x = ±2\n\nFinal answer: x = 2 or x = −2");
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

/** Both prompts one solve sends, in `language`. */
async function promptsFor(language: string): Promise<{ hint: string; solution: string }> {
  prompts = {};
  const quiet = { error: console.error, log: console.log };
  console.error = () => {};
  console.log = () => {};
  try {
    const res = await POST(
      new Request("https://stydra.test/api/solve", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: JSON.stringify({
          imageBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
          mimeType: "image/png",
          language,
        }),
      }),
    );
    assert.equal(res.status, 200, `the stub solve failed, so no prompt was read: ${await res.text()}`);
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
  }
  const { hint, solution } = prompts;
  assert.ok(hint && solution, "a solve sent fewer than two prompts — this test lost one of the calls");
  return { hint, solution };
}

/** The sentence in a prompt that rules on notation, or undefined when it has none. */
const mathRule = (prompt: string) => prompt.split("\n").find((line) => /\bLaTeX\b/.test(line));

/**
 * What the rule has to show the model, not only name. "Unicode" alone leaves
 * it to guess what a square root or a fraction should look like; these are the
 * shapes a worked solution actually needs.
 */
const EXAMPLES = ["x²", "√2", "½", "≤", "π", "a/b"];

test("the solve screen still prints the model's reply as text, which is the rule's whole premise", () => {
  // If this fails the app can draw a formula now, and asking for Unicode is
  // asking the model to give up the better notation. Revisit MATH_FORMAT in
  // lib/voice-rules.ts (the tutor and the deep dive are sent it too) before
  // touching this test.
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as Record<string, Record<string, string>>;
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const renderers = deps.filter((d) => /katex|mathjax|mathlive|temml|remark-math|rehype-math/i.test(d));
  assert.deepEqual(renderers, [], "a math renderer is installed — the plain-Unicode rule may be wrong now");
});

test("both prompts ask for math in plain Unicode, never LaTeX", async () => {
  const sent = await promptsFor("en");
  for (const [half, prompt] of Object.entries(sent)) {
    const rule = mathRule(prompt);
    assert.ok(rule, `the ${half} prompt says nothing about how to write math`);
    assert.match(rule, /\bplain Unicode\b/, `the ${half} prompt's math rule doesn't ask for Unicode: ${rule}`);
    assert.match(rule, /\bnever LaTeX\b/, `the ${half} prompt's math rule doesn't rule LaTeX out: ${rule}`);
    for (const example of EXAMPLES) {
      assert.ok(rule.includes(example), `the ${half} prompt's math rule doesn't show ${example}: ${rule}`);
    }
  }
  // One rule, not two phrasings of it. A hint written in one notation above a
  // solution written in another is the same problem half-fixed.
  assert.equal(mathRule(sent.hint), mathRule(sent.solution), "the hint and the solution are told different things");
});

test("in another language, the language rule is still the last thing each prompt says", async () => {
  // The hint's language sentence also says which labels stay in English, and
  // a rule appended after it reads as an afterthought to that instruction
  // rather than one of the prompt's own.
  const sent = await promptsFor("ko");
  const langNote = languageInstruction("ko");
  assert.ok(langNote, "Korean gets no language instruction, so this test checks nothing");
  for (const [half, prompt] of Object.entries(sent)) {
    const rule = mathRule(prompt);
    assert.ok(rule, `in Korean, the ${half} prompt says nothing about how to write math`);
    const ruleAt = prompt.indexOf(rule);
    const langAt = prompt.indexOf(langNote);
    assert.ok(langAt > 0, `the ${half} prompt lost its language instruction`);
    assert.ok(ruleAt < langAt, `the ${half} prompt's math rule comes after its language rule`);
  }
  assert.ok(
    sent.hint.trimEnd().endsWith(`in ${contentLanguageName("ko")}.`),
    "the hint prompt no longer ends on the language it should be written in",
  );
});
