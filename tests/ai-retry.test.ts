/**
 * One overloaded answer from the AI provider gets one more attempt.
 *
 * `anthropicFetch` is a raw `fetch`, so the provider SDK's default retries were
 * never here: a single 529 — the provider shedding load for a second — reached
 * a student as "The AI is at capacity right now", after they had pasted their
 * notes and waited. Measured before this file existed, with the same stub as
 * below: `{"providerCalls":1,"upstream":529,"sentStatus":503,"code":"ai_busy"}`.
 *
 * What is pinned here is the edge of that second attempt as much as the attempt
 * itself: exactly one, only for an answer that billed nothing, never past the
 * call site's own deadline, and never for a student who has already left.
 *
 * Global fetch is stubbed throughout. Nothing here reaches a network.
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { AI_RETRY_WAIT_MS, aiUpstreamFailure, anthropicFetch } from "../lib/ai-error";

const realFetch = globalThis.fetch;
const realError = console.error;
const INIT = {
  method: "POST",
  headers: { "x-api-key": "k", "content-type": "application/json" },
  body: '{"model":"m","messages":[]}',
};

const OVERLOADED = '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}';
const OK = '{"model":"m","content":[{"type":"text","text":"hi"}],"usage":{"input_tokens":1,"output_tokens":1}}';

type Answer = Response | Error | ((init: RequestInit) => Promise<Response>);

/** Every `init` the wrapper sent, in order. */
let sent: RequestInit[] = [];
/** Every line the wrapper wrote to the server log. */
let logged: string[] = [];

/**
 * Answer the n-th call with the n-th entry; the last entry repeats. A function
 * entry gets the call's own `init`, for the answers that have to hang.
 */
function script(...answers: Answer[]) {
  sent = [];
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    const a = answers[Math.min(sent.length, answers.length - 1)];
    sent.push(init);
    if (typeof a === "function") return a(init);
    if (a instanceof Error) return Promise.reject(a);
    // A Response can be read once, and "the last entry repeats".
    return Promise.resolve(a.clone());
  }) as typeof fetch;
}

const answer = (status: number, body = OVERLOADED, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "content-type": "application/json", ...headers } });

/** A call that only ever ends when its signal fires — what undici does on abort. */
const hang = (init: RequestInit) =>
  new Promise<Response>((_ok, reject) => {
    if (init.signal?.aborted) return reject(new Error("aborted"));
    init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
  });

/** Let every already-resolved promise run. Real macrotasks; `setImmediate` is never mocked here. */
async function settle() {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
}

test.beforeEach(() => {
  logged = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
});

test.afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
  mock.timers.reset();
});

const FAST = { retryWaitMs: 1 };

for (const until of ["response", "headers"] as const) {
  test(`a 529 then a 200 is the 200, after two calls (until: ${until})`, async () => {
    script(answer(529), answer(200, OK));
    const res = await anthropicFetch("test", INIT, 5000, { until, ...FAST });
    assert.equal(sent.length, 2);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), OK);
  });

  test(`two 529s are two calls and no third, and still "at capacity" (until: ${until})`, async () => {
    script(answer(529));
    const res = await anthropicFetch("test", INIT, 5000, { until, ...FAST });
    assert.equal(sent.length, 2);
    assert.equal(res.status, 529);
    const out = await aiUpstreamFailure("test", res);
    assert.equal(out.status, 503);
    assert.equal((await out.json()).code, "ai_busy");
  });

  test(`a connection that failed to open then a 200 is the 200 (until: ${until})`, async () => {
    script(new TypeError("fetch failed"), answer(200, OK));
    const res = await anthropicFetch("test", INIT, 5000, { until, ...FAST });
    assert.equal(sent.length, 2);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), OK);
  });
}

for (const status of [429, 503]) {
  test(`a ${status} is a capacity answer too, and gets its second attempt`, async () => {
    script(answer(status), answer(200, OK));
    const res = await anthropicFetch("test", INIT, 5000, FAST);
    assert.equal(sent.length, 2);
    assert.equal(res.status, 200);
  });
}

// The request is what is wrong, or the provider is broken rather than busy. A
// second attempt would be just as wrong, and on a 500 nobody can say what the
// first one cost.
for (const status of [400, 401, 403, 404, 413, 500, 502]) {
  test(`a ${status} is never retried`, async () => {
    script(answer(status, '{"type":"error"}'), answer(200, OK));
    const res = await anthropicFetch("test", INIT, 5000, FAST);
    assert.equal(sent.length, 1);
    assert.equal(res.status, status);
  });
}

test("a 200 is one call", async () => {
  script(answer(200, OK));
  const res = await anthropicFetch("test", INIT, 5000, FAST);
  assert.equal(sent.length, 1);
  assert.equal(res.status, 200);
  assert.deepEqual(
    logged.filter((l) => /retry/.test(l)),
    []
  );
});

test("a connection that fails twice is two calls and the same 504 as before", async () => {
  script(new TypeError("fetch failed"));
  const res = await anthropicFetch("test", INIT, 5000, FAST);
  assert.equal(sent.length, 2);
  assert.equal(res.status, 504);
  assert.match(await res.text(), /request failed: fetch failed/);
});

test("a failed connection then a 529 does not earn a third call", async () => {
  script(new TypeError("fetch failed"), answer(529), answer(200, OK));
  const res = await anthropicFetch("test", INIT, 5000, FAST);
  assert.equal(sent.length, 2);
  assert.equal(res.status, 529);
});

test("a 529 then a failed connection is the 504, after two calls", async () => {
  script(answer(529), new TypeError("fetch failed"));
  const res = await anthropicFetch("test", INIT, 5000, FAST);
  assert.equal(sent.length, 2);
  assert.equal(res.status, 504);
});

test("the second attempt sends the same request, under the same signal", async () => {
  script(answer(529), answer(200, OK));
  await anthropicFetch("test", INIT, 5000, FAST);
  assert.equal(sent[1].body, INIT.body);
  assert.equal(sent[1].method, "POST");
  assert.deepEqual(sent[1].headers, INIT.headers);
  // One controller across both: the deadline and the caller's relay are
  // attached to it once, so they cover the retry without being set up again.
  assert.ok(sent[0].signal);
  assert.equal(sent[1].signal, sent[0].signal);
});

test("the first answer is read to the end before the second request goes out", async () => {
  const first = answer(529);
  let usedAtSecondCall: boolean | undefined;
  sent = [];
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    sent.push(init);
    if (sent.length === 1) return Promise.resolve(first);
    usedAtSecondCall = first.bodyUsed;
    return Promise.resolve(answer(200, OK));
  }) as typeof fetch;
  await anthropicFetch("test", INIT, 5000, { until: "headers", ...FAST });
  assert.equal(usedAtSecondCall, true);
});

test("a body that can only be read once is never sent twice", async () => {
  script(answer(529), answer(200, OK));
  const body = new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode("{}"));
      c.close();
    },
  });
  const res = await anthropicFetch("test", { method: "POST", body }, 5000, FAST);
  assert.equal(sent.length, 1);
  assert.equal(res.status, 529);
});

test("a retry is one log line that names the route and the status, and nothing the provider wrote", async () => {
  script(answer(529), answer(200, OK));
  await anthropicFetch("solve", INIT, 5000, FAST);
  const lines = logged.filter((l) => /retry/.test(l));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^\[solve\] anthropic 529 /);
  assert.ok(!lines[0].includes("Overloaded"), lines[0]);
});

/**
 * The student who leaves, and the clock.
 */

test("a student who leaves during the pause costs one call, and gets today's answer", async () => {
  script(answer(529), answer(200, OK));
  const caller = new AbortController();
  const call = anthropicFetch("test", { ...INIT, signal: caller.signal }, 5000, {
    retryWaitMs: 10_000,
  });
  await settle();
  assert.equal(sent.length, 1);
  const before = Date.now();
  caller.abort();
  const res = await call;
  // Ended by the abort, not by sitting out the ten seconds.
  assert.ok(Date.now() - before < 2000);
  assert.equal(sent.length, 1);
  // What the route would have been handed without a retry: the provider's own
  // status, with its body still there for the log.
  assert.equal(res.status, 529);
  assert.equal(await res.text(), OVERLOADED);
});

test("a student who leaves during the pause after a failed connection costs one call", async () => {
  script(new TypeError("fetch failed"), answer(200, OK));
  const caller = new AbortController();
  const call = anthropicFetch("test", { ...INIT, signal: caller.signal }, 5000, {
    retryWaitMs: 10_000,
  });
  await settle();
  caller.abort();
  const res = await call;
  assert.equal(sent.length, 1);
  assert.equal(res.status, 504);
  assert.match(await res.text(), /client disconnected/);
});

test("a student who had already left is not retried into", async () => {
  script(hang, answer(200, OK));
  const caller = new AbortController();
  caller.abort();
  const res = await anthropicFetch("test", { ...INIT, signal: caller.signal }, 5000, FAST);
  assert.equal(sent.length, 1);
  assert.equal(res.status, 504);
});

test("a student who leaves mid-call is not retried into", async () => {
  script(hang, answer(200, OK));
  const caller = new AbortController();
  const call = anthropicFetch("test", { ...INIT, signal: caller.signal }, 5000, FAST);
  await settle();
  caller.abort();
  const res = await call;
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(res.status, 504);
  // Nor written down as one: an operator reading "retrying once" beside every
  // student who closed a tab would be reading about retries that never ran.
  assert.deepEqual(logged.filter((l) => /retry/.test(l)), []);
});

test("our own deadline is never retried", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  script(hang, answer(200, OK));
  const call = anthropicFetch("test", INIT, 5000);
  await settle();
  mock.timers.tick(5000);
  const res = await call;
  mock.timers.tick(60_000);
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(res.status, 504);
  assert.match(await res.text(), /no response within 5000ms/);
  assert.deepEqual(logged.filter((l) => /retry/.test(l)), []);
});

test("one deadline spans both attempts and the pause between them", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  script(answer(529), hang);
  const done: { res?: Response } = {};
  const call = anthropicFetch("test", INIT, 5000).then((r) => (done.res = r));
  await settle();
  assert.equal(sent.length, 1);

  // The pause: a second, and not a tick less.
  mock.timers.tick(AI_RETRY_WAIT_MS - 1);
  await settle();
  assert.equal(sent.length, 1);
  mock.timers.tick(1);
  await settle();
  assert.equal(sent.length, 2);

  // 4999 ms since the call began. A deadline restarted for the second attempt
  // would have four more seconds; the one that was promised has 1 ms.
  mock.timers.tick(5000 - AI_RETRY_WAIT_MS - 1);
  await settle();
  assert.equal(Object.keys(done).length, 0);
  mock.timers.tick(1);
  await call;
  assert.equal(done.res?.status, 504);
  assert.match((await done.res?.text()) ?? "", /no response within 5000ms/);
  assert.equal(sent[1].signal?.aborted, true);
  assert.equal(sent.length, 2);
});

test("a deadline that runs out during the pause ends the call there, with one call", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  script(answer(529), answer(200, OK));
  const done: { res?: Response } = {};
  const call = anthropicFetch("test", INIT, 400).then((r) => (done.res = r));
  await settle();
  mock.timers.tick(399);
  await settle();
  assert.equal(Object.keys(done).length, 0);
  mock.timers.tick(1);
  await call;
  mock.timers.tick(60_000);
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(done.res?.status, 529);
});

test("the pause is a second where nobody asked for another", () => {
  assert.equal(AI_RETRY_WAIT_MS, 1000);
});

/**
 * `retry-after`: the provider's word is taken when it is short, and only then.
 */

async function secondCallAt(header: string, ownWaitMs: number, probes: number[]) {
  mock.timers.enable({ apis: ["setTimeout"] });
  script(answer(529, OVERLOADED, { "retry-after": header }), answer(200, OK));
  const call = anthropicFetch("test", INIT, 60_000, { retryWaitMs: ownWaitMs });
  await settle();
  let now = 0;
  let at: number | null = null;
  for (const t of probes) {
    mock.timers.tick(t - now);
    now = t;
    await settle();
    if (sent.length === 2) {
      at = t;
      break;
    }
  }
  mock.timers.tick(120_000);
  await call;
  return at;
}

test("a retry-after of 2 s or less is how long the pause is", async () => {
  assert.equal(await secondCallAt("2", 50, [50, 1999, 2000]), 2000);
});

test("a fractional retry-after is read as seconds", async () => {
  assert.equal(await secondCallAt("0.5", 50, [50, 499, 500]), 500);
});

test("a retry-after of zero retries at once", async () => {
  assert.equal(await secondCallAt("0", 50, [0, 50]), 0);
});

test("a long retry-after is not waited out: the pause stays our own", async () => {
  assert.equal(await secondCallAt("30", 50, [49, 50, 30_000]), 50);
});

test("just over the ceiling is ours as well", async () => {
  assert.equal(await secondCallAt("2.001", 50, [49, 50, 2001]), 50);
});

test("a retry-after that is a date, or nonsense, is ignored", async () => {
  assert.equal(await secondCallAt("Wed, 21 Oct 2026 07:28:00 GMT", 50, [49, 50, 5000]), 50);
  mock.timers.reset();
  assert.equal(await secondCallAt("-1", 50, [0, 49, 50, 5000]), 50);
  mock.timers.reset();
  assert.equal(await secondCallAt("", 50, [0, 49, 50, 5000]), 50);
});
