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
import { closeParen, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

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

/**
 * The student who left.
 *
 * `request.signal` is what Node fires when the connection to the browser ends —
 * the tab closed, the back button, a phone off the end of the platform's wifi.
 * None of the thirteen calls in this file's care knew about it: the deadline
 * controller is built here and `{ ...init, signal: ours }` dropped whatever the
 * caller passed, so a generation somebody abandoned two seconds in ran on to its
 * last token and we paid for every one of them. On /api/generate that is the
 * strong model with an eight-thousand-token ceiling.
 *
 * Verified against a running server before any of this was written, because a
 * signal that fired when it shouldn't would abort every working generation in
 * the app: it fires at the moment a client hangs up, and stays quiet for the
 * whole of a request nobody abandons.
 *
 * Nothing is lost by stopping. No route here writes the model's answer anywhere
 * but its own response body — the client is what saves a pack — so an answer
 * nobody is connected to receive was going to be discarded.
 */

/**
 * The call, or the word "waiting" if it hasn't settled in `ms`.
 *
 * Every failure this file is about ends the same way in the end: the deadline
 * fires, the call comes back 504, and the assertions pass — several seconds
 * later, having spent every token in between. So the two tests that are about a
 * cancel arriving are written against a window far shorter than the deadline
 * they run under. What they are asking is not "did this return a 504" but "did
 * it return one *now*".
 */
function settledWithin<T>(work: Promise<T>, ms: number): Promise<T | "still waiting"> {
  return Promise.race([
    work,
    new Promise<"still waiting">((r) => setTimeout(() => r("still waiting"), ms)),
  ]);
}

test("a request the student already abandoned is never really sent", async () => {
  const caller = new AbortController();
  caller.abort();
  let sent: AbortSignal | undefined;
  stub((init) => {
    sent = init.signal ?? undefined;
    // undici's behaviour: an already-aborted signal rejects before a socket is
    // opened. Which is the value of checking `aborted` up front rather than
    // only listening — the cheapest call is the one never made.
    if (init.signal?.aborted) return Promise.reject(new Error("aborted"));
    return Promise.resolve(new Response("{}", { status: 200 }));
  });

  // Three seconds of deadline against a window of half of one: a wrapper that
  // only *listens* attaches to a signal that has already fired, hears nothing
  // ever, and waits out the clock — which is the whole request made and paid
  // for on behalf of somebody who was gone before it started.
  const res = await settledWithin(
    anthropicFetch("test", { ...INIT, signal: caller.signal }, 3000),
    500,
  );
  assert.notEqual(res, "still waiting", "the wrapper waited out its clock for somebody who had gone");
  assert.equal((res as Response).status, 504);
  assert.equal(sent?.aborted, true, "the request went out for somebody who had already gone");
});

test("a student who leaves mid-call stops paying for it", async () => {
  stub(
    (init) =>
      new Promise((_ok, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      })
  );

  const caller = new AbortController();
  // Six times the window below, so a call that settles in time settled because
  // the abort reached it and not because the clock ran out. Without the relay
  // this sits here for the full three seconds with the tokens still arriving,
  // which is what production did — at forty-five, ninety and a hundred and
  // twenty seconds.
  const call = anthropicFetch("test", { ...INIT, signal: caller.signal }, 3000);
  caller.abort();
  const res = await settledWithin(call, 500);

  assert.notEqual(res, "still waiting", "the cancel landed nowhere — the tokens keep coming");
  assert.equal((res as Response).status, 504);
});

test("a cancel and a timeout are not written down as the same thing", async () => {
  // Same status either way, so no route needs a new branch. The sentence is
  // where they differ, and it is the sentence an operator reads: one of these
  // is worth raising the deadline over and the other is somebody changing their
  // mind, and a log that calls both "no response within 45000ms" turns a quiet
  // afternoon of closed tabs into a hunt for a provider problem.
  stub(
    (init) =>
      new Promise((_ok, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      })
  );

  const caller = new AbortController();
  const cancelled = anthropicFetch("test", { ...INIT, signal: caller.signal }, 3000);
  caller.abort();
  assert.match(await (await cancelled).text(), /client/i);

  assert.match(await (await anthropicFetch("test", INIT, 20)).text(), /within 20ms/);
});

test("leaving mid-stream stops the stream, not just the waiting", async () => {
  // The path /api/generate and /api/try take, and where the money is: the body
  // IS the generation there, arriving over a minute or two. The clock is
  // deliberately released once the headers land — capping the stream would cut
  // off a pack that was working — and the student's own signal deliberately is
  // not, because they are the entire reason to keep going.
  let sent: AbortSignal | undefined;
  stub((init) => {
    sent = init.signal ?? undefined;
    return Promise.resolve(new Response("chunk", { status: 200 }));
  });

  const caller = new AbortController();
  const res = await anthropicFetch("test", { ...INIT, signal: caller.signal }, 30_000, {
    until: "headers",
  });
  assert.equal(res.status, 200);

  caller.abort();
  assert.equal(sent?.aborted, true, "the pack kept generating after the student closed the tab");
});

test("a buffered call lets go of its caller once it has the answer", async () => {
  // The other side of that: here the body is already in hand and the work is
  // over, so the listener comes off. A relay left on a finished call is a signal
  // that fires out of nowhere at a response somebody is still holding — the same
  // bug the timer's own clearTimeout exists to prevent.
  let sent: AbortSignal | undefined;
  stub((init) => {
    sent = init.signal ?? undefined;
    return Promise.resolve(new Response("{}", { status: 200 }));
  });

  const caller = new AbortController();
  await anthropicFetch("test", { ...INIT, signal: caller.signal }, 30_000);
  caller.abort();
  assert.equal(sent?.aborted, false, "the relay outlived the call it was for");
});

/**
 * Which call sites hand one over.
 *
 * Everything above is what the wrapper does with a signal it is given. This is
 * whether it is given one — a different failure, and the one that actually
 * happened: the relay could be perfect and thirteen callers passing nothing
 * would leave every generation in the app running past the student who left.
 * Nothing in a type check says so, because the parameter it goes in is
 * `RequestInit`, where every field is optional.
 */
/*
 * Keep this short. The first entry it held was the reminder cron, whose subject
 * line was written by Haiku on a request nobody was waiting on, so there was
 * no reader to abandon and no signal to forward. That call is gone
 * (lib/reminders.ts `buildSubject` says why).
 *
 * The health check (2026-09-25) is the one entry now, and not because nobody
 * is waiting. Its answer is shared by every request in a 60-second window. If
 * the first caller hung up and that cancelled the probe, every other caller in
 * the window would be told the AI is down. The call is one token, so letting it
 * finish costs nothing a student pays for.
 */
const NO_CALLER = new Map<string, string>([
  ["lib/ai-health.ts", "a one-token probe whose answer is shared by every caller for 60 s"],
]);

test("every call to the model forwards the signal of whoever asked for it", () => {
  const missing: string[] = [];
  const sites: string[] = [];
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    // Not the declaration in lib/ai-error.ts, which is the one place the name is
    // followed by a `(` and means something else.
    for (const m of code.matchAll(/(?<!function )\banthropicFetch\(/g)) {
      const call = code.slice(m.index, closeParen(code, m.index + m[0].length - 1));
      sites.push(rel);
      if (NO_CALLER.has(rel)) continue;
      if (!/[{,\s]signal\s*[:,]/.test(call)) {
        missing.push(`${rel}: ${call.replace(/\s+/g, " ").slice(0, 70)}…`);
      }
    }
  }

  assert.ok(sites.length >= 12, `only ${sites.length} call sites — the scan is not scanning`);
  assert.deepEqual(missing, [], "a paid call that carries on after the student has gone");

  // An exemption whose call site moved away is one nobody re-argued, and it
  // would go on excusing whatever else lands in that file.
  for (const [rel, why] of NO_CALLER) {
    assert.ok(sites.includes(rel), `${rel} is excused (${why}) and no longer calls the model`);
  }
});
