/**
 * Nothing the AI provider says about our account may reach a student.
 *
 * The routes used to forward the provider's own error text — /api/generate sent
 * the whole raw body. Those strings name our billing state, whether our key is
 * valid, and our organization's rate limits. The bodies below are the real
 * shapes Anthropic returns.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { aiUpstreamFailure, aiEmptyResponse, anthropicFetch } from "../lib/ai-error";

/** Substrings that would mean we leaked something about our own account. */
const NEVER = [
  "credit balance",
  "x-api-key",
  "organization",
  "rate limit of",
  "Overloaded",
  "invalid_api_key",
  "billing",
];

const upstream = (status: number, body: string) =>
  new Response(body, { status, headers: { "Content-Type": "application/json" } });

const CASES: [string, number, string][] = [
  [
    "expired key",
    401,
    '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
  ],
  [
    "no credit",
    400,
    '{"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."}}',
  ],
  [
    "org rate limit",
    429,
    '{"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed your organization\'s rate limit of 400,000 input tokens per minute."}}',
  ],
  ["overloaded", 529, '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'],
  ["upstream 503", 503, '{"type":"error","error":{"type":"api_error","message":"Internal server error"}}'],
  ["html gateway page", 502, "<html><body>502 Bad Gateway</body></html>"],
];

for (const [name, status, body] of CASES) {
  test(`${name}: nothing about our account reaches the client`, async () => {
    const res = await aiUpstreamFailure("test", upstream(status, body));
    const text = JSON.stringify(await res.json());
    for (const secret of NEVER) {
      assert.ok(
        !text.toLowerCase().includes(secret.toLowerCase()),
        `leaked "${secret}" in: ${text}`
      );
    }
  });
}

test("capacity failures say to retry; the rest admit fault", async () => {
  for (const status of [429, 503, 529]) {
    const res = await aiUpstreamFailure("test", upstream(status, "{}"));
    assert.equal(res.status, 503, `upstream ${status} should read as capacity`);
    assert.equal((await res.json()).code, "ai_busy");
  }
  // Telling someone to come back in a minute is a lie when the key is expired.
  for (const status of [400, 401, 403, 404, 500]) {
    const res = await aiUpstreamFailure("test", upstream(status, "{}"));
    assert.equal(res.status, 502, `upstream ${status} should not read as capacity`);
    assert.equal((await res.json()).code, "ai_unavailable");
  }
});

test("an unreadable upstream body doesn't turn a 502 into a crash", async () => {
  const broken = new Response(
    new ReadableStream({
      start(controller) {
        controller.error(new Error("connection reset mid-body"));
      },
    }),
    { status: 502 }
  );
  const res = await aiUpstreamFailure("test", broken);
  assert.equal(res.status, 502);
  assert.equal((await res.json()).code, "ai_unavailable");
});

test("an empty completion is its own code, and says retrying works", async () => {
  const res = aiEmptyResponse("test");
  const body = await res.json();
  assert.equal(res.status, 502);
  assert.equal(body.code, "ai_empty");
  assert.ok(body.error.length > 10);
});

/**
 * The deadline on the outbound call.
 *
 * Node's fetch has no total-request timeout — only per-connection header and
 * body limits, measured between packets. A stalled connection therefore holds
 * the function open until the platform kills it, and that kill is abrupt: the
 * `refundRateLimit` on every route's failure path never runs, so the student
 * loses a request from their allowance for a call that produced nothing.
 *
 * These stub global fetch, because the thing under test is what `anthropicFetch`
 * does with the signal and the clock, not anything Anthropic sends back.
 */

const realFetch = globalThis.fetch;
const INIT = { method: "POST", body: "{}" };

function stub(impl: (init: RequestInit) => Promise<Response>) {
  globalThis.fetch = ((_url: string, init: RequestInit) => impl(init)) as typeof fetch;
}

test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test("a call that never comes back is a 504, not a hang and not a throw", async () => {
  let seen: AbortSignal | undefined;
  stub(
    (init) =>
      new Promise((_ok, reject) => {
        seen = init.signal ?? undefined;
        // undici rejects with an AbortError when the signal fires; without
        // that rejection the promise here would never settle at all, which is
        // the exact production failure being reproduced.
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      })
  );

  const res = await anthropicFetch("test", INIT, 20);
  assert.equal(res.status, 504);
  // The signal has to actually reach fetch, or the connection stays open and
  // keeps costing us money after we've stopped waiting for it.
  assert.equal(seen?.aborted, true);
});

test("a connection that never opens is a 504 too", async () => {
  // DNS failure, refused connection, TLS error: not our deadline, but equally
  // not an answer, and the caller needs one response type for both.
  stub(() => Promise.reject(new TypeError("fetch failed")));
  const res = await anthropicFetch("test", INIT, 5000);
  assert.equal(res.status, 504);
});

test("the timeout reaches the student as a timeout", async () => {
  // The whole point of returning a Response instead of throwing: every route
  // already has `if (!res.ok) { refund; return aiUpstreamFailure(...) }`, and
  // that path has to produce something a student can act on.
  stub(() => Promise.reject(new TypeError("fetch failed")));
  const timedOut = await anthropicFetch("test", INIT, 5000);
  const shown = await aiUpstreamFailure("test", timedOut);
  assert.equal(shown.status, 504);
  assert.equal((await shown.json()).code, "ai_timeout");
});

test("a normal response survives being buffered", async () => {
  stub(() =>
    Promise.resolve(
      new Response(JSON.stringify({ content: [{ text: "hello" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    )
  );
  const res = await anthropicFetch("test", INIT, 5000);
  assert.equal(res.ok, true);
  assert.equal((await res.json()).content[0].text, "hello");
});

test("an upstream error keeps its status and body for the log", async () => {
  // aiUpstreamFailure reads both. Buffering must not eat either.
  stub(() => Promise.resolve(new Response('{"error":{"message":"nope"}}', { status: 429 })));
  const res = await anthropicFetch("test", INIT, 5000);
  assert.equal(res.status, 429);
  assert.match(await res.text(), /nope/);
});

/** Headers now, body later — a streaming response, or a slow one. */
function slowBody(chunkAfterMs: number) {
  stub(
    (init) =>
      new Promise((resolve) => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            const timer = setTimeout(() => {
              controller.enqueue(new TextEncoder().encode("late"));
              controller.close();
            }, chunkAfterMs);
            init.signal?.addEventListener("abort", () => {
              clearTimeout(timer);
              controller.error(new Error("aborted"));
            });
          },
        });
        resolve(new Response(body, { status: 200 }));
      })
  );
}

test('until:"headers" releases the deadline once the response starts', async () => {
  // What the two streaming routes need. The stream IS the wait there — the
  // student is watching their pack arrive — so capping it would cut off a
  // generation that was working.
  slowBody(60);
  const res = await anthropicFetch("test", INIT, 20, { until: "headers" });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "late");
});

test("by default the deadline covers the body as well", async () => {
  // The other ten call sites read a few KB of JSON that arrives with the
  // headers. A body that stops halfway is as dead as one that never starts.
  slowBody(60);
  const res = await anthropicFetch("test", INIT, 20);
  assert.equal(res.status, 504);
});

test("a finished call doesn't get aborted afterwards", async () => {
  // The timer has to be cleared on the success path. If it isn't, a route that
  // reuses the response later meets a signal that fires out of nowhere.
  let signal: AbortSignal | undefined;
  stub((init) => {
    signal = init.signal ?? undefined;
    return Promise.resolve(new Response("{}", { status: 200 }));
  });
  await anthropicFetch("test", INIT, 30);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(signal?.aborted, false);
});
