/**
 * A pack generation the provider may have written is not free to ask for again.
 *
 * /api/generate counts the attempt before it calls the model and hands it back
 * when the student gets no pack. Every ending past the provider's answer
 * already hands it back with `voidRateLimit`, which takes the attempt off the
 * plan quota and leaves it on the per-minute burst cap and the month's
 * fair-use ceiling. The one ending that did not was the first: a provider call
 * that came back not-OK was refunded outright, on the comment "no tokens were
 * spent".
 *
 * That is true of a refusal — an expired key, an overload, a 500. It is not
 * known of the 504 `anthropicFetch` reports for a call that never came back
 * (lib/ai-error.ts): the deadline passing, a dropped socket, or the caller
 * closing their own connection. With `stream: false` the provider holds its
 * headers until the whole generation is written, so a caller who posts 80,000
 * characters and hangs up always lands on that branch, and a refund there
 * deleted the api_usage row — a full Sonnet generation per try that met no
 * meter at all. lib/ai-billed.ts already says which statuses may have been
 * billed; this pins that /api/generate asks it.
 *
 * Driven end to end as tests/ai-void.test.ts drives the other routes: the
 * route's own POST, a local server standing in for Supabase that records every
 * write to api_usage, and a fetch stub standing in for the provider. Nothing
 * leaves the process.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { POST } from "../app/api/generate/route";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const STUDENT = "6c6c6c6c-6c6c-4c6c-8c6c-6c6c6c6c6c6c";

/**
 * What the provider stub does, per test. `timeout` is the fetch rejecting, as a
 * dropped socket does; `hangup` is the student closing their own connection
 * while the provider is still writing; a number is that status, refused.
 */
type Provider = "ok" | "timeout" | "refused" | "hangup" | 500 | 401 | 529;
let provider: Provider = "ok";
let calls = 0;
/** Every write to api_usage past the insert that counted the attempt. */
let writes: { method: string; body: string }[] = [];
let server: Server;
const realFetch = globalThis.fetch;

const CARDS = [
  { question: "What is osmosis?", answer: "Water moving across a membrane toward more solute." },
  { question: "What does a semipermeable membrane let through?", answer: "Water, but not most solutes." },
];
const frame = (obj: unknown) => `event: x\ndata: ${JSON.stringify(obj)}\n\n`;

function answer(init: RequestInit | undefined): Response | Promise<Response> {
  if (provider === "timeout") throw new Error("socket hang up");
  if (provider === "refused") {
    // undici's words for a connection the provider's address refused: the
    // request never left, so there is nothing it could have been billed for.
    throw new TypeError("fetch failed", {
      cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
    });
  }
  if (provider === "hangup") {
    // The generation is under way and no header has come back. It ends only
    // when the caller's signal does, the way undici ends it.
    const signal = init?.signal;
    return new Promise<Response>((_, reject) => {
      const stop = () => reject(new DOMException("This operation was aborted", "AbortError"));
      if (signal?.aborted) stop();
      else signal?.addEventListener("abort", stop, { once: true });
    });
  }
  if (typeof provider === "number") {
    const type = provider === 401 ? "authentication_error" : provider === 529 ? "overloaded_error" : "api_error";
    return Response.json({ type: "error", error: { type, message: "refused" } }, { status: provider });
  }
  const asked = JSON.parse(String(init?.body ?? "{}")) as { stream?: boolean };
  if (!asked.stream) {
    return Response.json({
      model: "claude-sonnet-4-6",
      stop_reason: "end_turn",
      usage: { input_tokens: 100, output_tokens: 50 },
      content: [{ type: "text", text: JSON.stringify({ title: "Osmosis", summary: "Water moves.", flashcards: CARDS }) }],
    });
  }
  const lines = [
    { t: "title", v: "Osmosis" },
    ...CARDS.map((c) => ({ t: "card", ...c })),
  ].map((o) => JSON.stringify(o) + "\n");
  const sse =
    frame({ type: "message_start", message: { model: "claude-sonnet-4-6", usage: { input_tokens: 100 } } }) +
    lines.map((text) => frame({ type: "content_block_delta", delta: { type: "text_delta", text } })).join("") +
    frame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 50 } }) +
    frame({ type: "message_stop" });
  return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
}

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
        return json(200, { id: STUDENT, email: "void@school.test", aud: "authenticated" });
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
      calls++;
      return answer(init);
    }
    throw new Error(`test: blocked request to ${url}`);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

const NOTES =
  "Osmosis is the movement of water across a semipermeable membrane, from the side with less solute to the side with more.";

/** One generation against `kind`, and what it did to the meter. */
async function generate(kind: Provider, stream: boolean) {
  provider = kind;
  calls = 0;
  writes = [];
  const quiet = { error: console.error, log: console.log, warn: console.warn };
  console.error = () => {};
  console.log = () => {};
  console.warn = () => {};
  const leaving = new AbortController();
  try {
    const pending = POST(
      new Request("https://stydra.test/api/generate", {
        method: "POST",
        signal: leaving.signal,
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: JSON.stringify({ notes: NOTES, stream }),
      }),
    );
    if (kind === "hangup") {
      // Close the connection only once the provider has been asked, which is
      // the moment the tokens start being spent.
      const until = Date.now() + 5000;
      while (calls === 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
      assert.equal(calls, 1, "the provider was never asked");
      leaving.abort();
    }
    const res = await pending;
    const text = await res.text();
    let code: string | undefined;
    try {
      code = (JSON.parse(text) as { code?: string }).code;
    } catch {
      // A streamed pack is JSONL, not one object.
    }
    const voided = writes.filter((w) => w.method === "PATCH" && w.body.includes('"generate:void"')).length;
    const refunded = writes.filter((w) => w.method === "DELETE").length;
    return { status: res.status, code, text, voided, refunded, model: calls };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
    console.warn = quiet.warn;
  }
}

const MODES: [string, boolean][] = [
  ["stream:false", false],
  ["stream:true", true],
];

for (const [label, stream] of MODES) {
  test(`${label}: a provider call that never came back may have been billed, so it is voided`, async () => {
    const r = await generate("timeout", stream);
    assert.deepEqual([r.status, r.code], [504, "ai_timeout"], "the student is answered as before");
    assert.equal(r.voided, 1, "no generate:void row — the attempt left the burst cap and the fair-use ceiling");
    assert.equal(r.refunded, 0, "the api_usage row was deleted for a generation the provider may have written");
  });

  test(`${label}: a provider call that never connected is refunded and told as busy`, async () => {
    const r = await generate("refused", stream);
    assert.equal(r.model, 2, "the one retry did not run");
    assert.deepEqual([r.status, r.code], [503, "ai_busy"], "a refused connection was told as notes that took too long");
    assert.equal(r.voided, 0, "a generation the provider never received stayed on the meters");
    assert.equal(r.refunded, 1, "the student lost a pack from their month to a connection that never opened");
  });

  test(`${label}: a caller who hangs up mid-generation is still on the meters`, async () => {
    // The loop the refund left open: post, close the socket, repeat.
    const r = await generate("hangup", stream);
    assert.equal(r.model, 1, "an abort is not retried");
    assert.deepEqual([r.status, r.code], [504, "ai_timeout"]);
    assert.deepEqual([r.voided, r.refunded], [1, 0]);
  });

  test(`${label}: a provider 500 wrote nothing, so the whole attempt comes back`, async () => {
    const r = await generate(500, stream);
    assert.deepEqual([r.status, r.code], [502, "ai_unavailable"]);
    assert.deepEqual([r.voided, r.refunded], [0, 1]);
  });

  test(`${label}: a refused key wrote nothing either`, async () => {
    const r = await generate(401, stream);
    assert.ok(r.status >= 500, `answered ${r.status}`);
    assert.deepEqual([r.voided, r.refunded], [0, 1]);
  });

  test(`${label}: an overload asked twice and refused twice is a refund, not a void`, async () => {
    const r = await generate(529, stream);
    assert.equal(r.model, 2, "the one retry did not run");
    assert.deepEqual([r.voided, r.refunded], [0, 1]);
  });

  test(`${label}: a delivered pack keeps the attempt counted`, async () => {
    const r = await generate("ok", stream);
    assert.equal(r.status, 200);
    assert.match(r.text, /What is osmosis\?/, "the pack did not reach the student");
    assert.deepEqual([r.voided, r.refunded], [0, 0], "a success handed the attempt back");
  });
}

// ── The shape of the rule, for the next edit of that branch ────────────────

test("the not-OK branch asks whether the provider may have billed before it refunds", () => {
  const code = withoutComments(src("app/api/generate/route.ts"));
  const at = code.indexOf("if (!anthropicRes.ok) {");
  assert.ok(at > 0, "the not-OK branch moved; point this test at it");
  const branch = code.slice(at, code.indexOf("return aiUpstreamFailure(", at));
  assert.match(
    branch,
    /if \(mayHaveBilled\(anthropicRes\)\) await voidRateLimit\(user\.id, "generate"\);\s*else await refundRateLimit\(user\.id, "generate"\);/,
    "a not-OK provider answer is refunded without asking lib/ai-billed whether it may have been billed",
  );
  assert.equal(branch.match(/refundRateLimit\(/g)?.length, 1, "a second, unguarded refund in the not-OK branch");
});
