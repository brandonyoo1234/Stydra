/**
 * /api/solve asks for the hint and the solution at the same time, and every way
 * that can fail still hands the solve back.
 *
 * The two calls read the same photo and neither needs the other's reply, but
 * the hint used to be awaited and checked before the solution was sent. The
 * screen gets both in one response, so a student saw nothing — not even the
 * hint — until two vision calls had run end to end. They go out together now.
 *
 * That moves the failure paths, which is what most of this file is about. A
 * failed hint used to return before the solution existed; now the solution has
 * already been sent, so the route has two replies in hand and five ways to
 * leave with an error. Each of them has to hand the solve back exactly once —
 * none and a free account loses one of its five to our outage, two and it is
 * handed back an attempt it never made — and none of them may say anything the
 * provider said about our account.
 *
 * PREMISE CHANGED, deliberately (w34): "handed back" used to mean refunded — the
 * usage row deleted — on every one of those exits. It now means voided (the row
 * renamed `solve:void`, off the plan quota but still on the burst cap and the
 * fair-use meter) whenever either call may have been billed: a 2xx, whatever is
 * wrong with its text, or the 504 of a call that never came back
 * (lib/ai-billed.ts). A refund is left for the exit where both calls were
 * refused before writing anything. The student's quota gets the attempt back
 * either way, which is what "exactly once" protects.
 *
 * Run against the real handler, a stub Supabase and a stub Anthropic, so
 * "together" is two calls in flight at once rather than a reading of the
 * source, "refunded" is a count of DELETEs and "voided" a count of PATCHes.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { POST } from "../app/api/solve/route";

const USER = "55555555-5555-4555-8555-555555555555";

/** What each call answers with: a status and a body, or a connection that drops. */
type Reply = { status: number; body: string } | "drop";

/** A Messages API reply carrying `text`, or no text block at all when it's empty. */
const said = (text: string): Reply => ({
  status: 200,
  body: JSON.stringify({
    model: "claude-haiku-4-5-20251001",
    content: text ? [{ type: "text", text }] : [],
    stop_reason: "end_turn",
    usage: { input_tokens: 1200, output_tokens: 40 },
  }),
});

/** The kind of error body that must never reach a student. */
const refusedOnBilling: Reply = {
  status: 400,
  body: JSON.stringify({
    type: "error",
    error: {
      type: "invalid_request_error",
      message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing.",
    },
  }),
};
const overloaded: Reply = {
  status: 529,
  body: JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }),
};
const broken: Reply = {
  status: 500,
  body: JSON.stringify({ type: "error", error: { type: "api_error", message: "organization x-api-key invalid_api_key" } }),
};

/** Same list as tests/ai-error.test.ts: provider text about our account. */
const NEVER = ["credit balance", "x-api-key", "organization", "rate limit of", "Overloaded", "invalid_api_key", "billing"];

const HINT = "SUBJECT: Algebra\nPROBLEM: Solve 2x + 3 = 11\nHINT: What would you do to both sides first?";
const SOLUTION = "1. Subtract 3 from both sides: 2x = 8\n2. Divide by 2: x = 4\n\nFinal answer: x = 4";

let replies: { hint: Reply; solution: Reply };
/** The Anthropic calls made, in the order they were sent. */
let sent: ("hint" | "solution")[] = [];
let inFlight = 0;
/** The most Anthropic calls that were open at the same moment. */
let mostAtOnce = 0;
/** Usage rows written, deleted and renamed: the charge, its refunds and its voids. */
let charges = 0;
let refunds = 0;
let voids = 0;

let server: Server;
const realFetch = globalThis.fetch;

async function until(done: () => boolean, ms: number): Promise<void> {
  const by = Date.now() + ms;
  while (!done() && Date.now() < by) await new Promise((r) => setTimeout(r, 5));
}

/**
 * The model. Each call is held open until the other one has been sent too, or
 * until it plainly isn't coming — so a route that waits for the hint before
 * asking for the solution is seen as one call at a time, not merely as slow.
 */
async function anthropic(init: RequestInit | undefined): Promise<Response> {
  // The hint's prompt is the one that asks for a "HINT:" line back. Not `\b`:
  // in the JSON body the label follows an escaped newline, `\nHINT:`.
  const which = String(init?.body ?? "").includes("HINT:") ? "hint" : "solution";
  sent.push(which);
  inFlight++;
  mostAtOnce = Math.max(mostAtOnce, inFlight);
  await until(() => sent.length === 2, 300);
  inFlight--;
  const reply = replies[which];
  if (reply === "drop") throw new TypeError("fetch failed");
  return new Response(reply.body, { status: reply.status, headers: { "content-type": "application/json" } });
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
      return json(200, { id: USER, email: "solver@school.test", aud: "authenticated" });
    }
    if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "free" }]);
    if (url.startsWith("/rest/v1/api_usage")) {
      // One solve used this month, this one: under every cap it is checked against.
      if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
      if (method === "POST") {
        charges++;
        return json(201, []);
      }
      if (method === "DELETE") {
        refunds++;
        return json(204, []);
      }
      if (method === "PATCH") {
        voids++;
        return json(204, []);
      }
      // The handback's lookup of the row it hands back.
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
    return url.startsWith("https://api.anthropic.com/") ? anthropic(init) : realFetch(input, init);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  sent = [];
  inFlight = 0;
  mostAtOnce = 0;
  charges = 0;
  refunds = 0;
  voids = 0;
});

/** One solve of a one-pixel photo, the route's logging kept off the test output. */
async function solve(): Promise<{ status: number; body: Record<string, unknown>; text: string }> {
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
          language: "en",
        }),
      }),
    );
    const text = await res.text();
    return { status: res.status, body: JSON.parse(text) as Record<string, unknown>, text };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
  }
}

/** Both calls went out, and were open at the same time. */
function sentTogether(why: string) {
  // Which calls, not how many of each: an overloaded answer or a dropped
  // connection is asked for once more (lib/ai-error.ts, counted in
  // tests/ai-retry.test.ts), so a failing call may appear here twice.
  assert.deepEqual([...new Set(sent)].sort(), ["hint", "solution"], `${why}: expected both calls to be sent, got ${sent.join(", ")}`);
  assert.equal(mostAtOnce, 2, `${why}: the solution was only asked for once the hint had come back`);
}

test("the hint and the solution are asked for at the same time", async () => {
  replies = { hint: said(HINT), solution: said(SOLUTION) };
  const { status, body } = await solve();
  assert.equal(status, 200);
  assert.equal(body.hint, HINT);
  assert.equal(body.solution, SOLUTION);
  assert.equal(body.hintTruncated, false);
  assert.equal(body.solutionTruncated, false);
  sentTogether("a solve that worked");
  assert.equal(charges, 1, "the solve was not metered, so nothing below is testing a refund");
  assert.equal(refunds + voids, 0, "a solve that worked was handed back");
});

/**
 * Every exit with an error, and what it answers. The hint is read first, so
 * when both fail the hint's reason is the one the student gets — which is what
 * they got when the hint failing was the only failure there could be.
 */
type Handback = "void" | "refund";
const FAILURES: { what: string; hint: Reply; solution: Reply; status: number; code: string; handback: Handback }[] = [
  // The solution was written, so the solve was paid for: voided.
  { what: "the hint is refused on billing", hint: refusedOnBilling, solution: said(SOLUTION), status: 502, code: "ai_unavailable", handback: "void" },
  { what: "the hint comes back empty", hint: said(""), solution: said(SOLUTION), status: 502, code: "ai_empty", handback: "void" },
  { what: "the hint's connection drops", hint: "drop", solution: said(SOLUTION), status: 504, code: "ai_timeout", handback: "void" },
  { what: "the hint is unreadable", hint: { status: 200, body: "<html>gateway</html>" }, solution: said(SOLUTION), status: 500, code: "server_error", handback: "void" },
  // The hint was written, so the same.
  { what: "the solution is overloaded", hint: said(HINT), solution: overloaded, status: 503, code: "ai_busy", handback: "void" },
  { what: "the solution is refused on billing", hint: said(HINT), solution: refusedOnBilling, status: 502, code: "ai_unavailable", handback: "void" },
  { what: "the solution comes back empty", hint: said(HINT), solution: said(""), status: 502, code: "ai_empty", handback: "void" },
  // Neither call was answered: nothing was spent, and all of it comes back.
  { what: "both fail", hint: broken, solution: overloaded, status: 502, code: "ai_unavailable", handback: "refund" },
  // An empty 200 is still an answer we paid for.
  { what: "the hint is empty and the solution failed", hint: said(""), solution: broken, status: 502, code: "ai_empty", handback: "void" },
];

for (const failure of FAILURES) {
  test(`when ${failure.what}, the solve is handed back once and says nothing of ours`, async () => {
    replies = { hint: failure.hint, solution: failure.solution };
    const { status, body, text } = await solve();
    assert.equal(status, failure.status, `${failure.what}: ${text}`);
    assert.equal(body.code, failure.code, `${failure.what}: ${text}`);
    assert.equal(body.hint, undefined, "an error carried half an answer");
    sentTogether(failure.what);
    assert.equal(charges, 1, "the solve was not metered, so this handback count means nothing");
    assert.equal(
      refunds + voids,
      1,
      `${failure.what}: handed back ${refunds + voids} times (${refunds} refunded, ${voids} voided) — once is the only right number`,
    );
    const got: Handback = voids === 1 ? "void" : "refund";
    assert.equal(got, failure.handback, `${failure.what}: expected a ${failure.handback}, got a ${got}`);
    for (const secret of NEVER) {
      assert.ok(!text.toLowerCase().includes(secret.toLowerCase()), `leaked "${secret}" in: ${text}`);
    }
  });
}
