/**
 * A model answer we paid for is not free to ask for again.
 *
 * Every AI route below counts the attempt before it calls the model, and hands
 * it back when the student gets nothing. There are two ways to hand it back
 * (lib/rate-limit.ts): `refundRateLimit` deletes the api_usage row, and with it
 * the attempt's place on the plan quota, the per-minute burst cap and the
 * month's fair-use ceiling; `voidRateLimit` moves it to `<route>:void`, which
 * takes it off the quota and leaves it on the other two.
 *
 * A refund is honest while nothing was spent: the provider refused us, or was
 * down, and wrote nothing. Once it has answered, the tokens are gone whatever
 * the answer said — cut off at `max_tokens`, empty, not the JSON asked for —
 * and those endings are the caller's to steer: the same deck is cut in the same
 * place every time. A refund there left no row at all, so a caller looping on
 * a deck that always truncates paid a full answer per try and never met the
 * burst cap or the fair-use ceiling. The same goes for a call that timed out:
 * the provider may well have written the answer we stopped waiting for.
 *
 * Driven end to end: each route's own POST, a local server standing in for
 * Supabase that records every write to api_usage, and a fetch stub standing in
 * for the provider. Nothing leaves the process. The student-facing half — the
 * status and code each ending answers with — is pinned alongside, because the
 * change is in the bookkeeping and must not show.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { mayHaveBilled, PROVIDER_TIMED_OUT } from "../lib/ai-billed";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const STUDENT = "7b7b7b7b-7b7b-4b7b-8b7b-7b7b7b7b7b7b";

/** What the provider stub answers with, per test. */
type Provider = "ok" | "empty" | "truncated" | "notjson" | "500" | "timeout" | "refused";
let provider: Provider = "ok";
/** The solve route sends two calls; this answers the second one, when set. */
let secondProvider: Provider | null = null;
let calls = 0;

/** Every write to api_usage past the insert that counted the attempt. */
let writes: { method: string; body: string }[] = [];
let server: Server;
const realFetch = globalThis.fetch;

const card = { question: "What is osmosis?", answer: "Water moving across a membrane toward more solute." };

/** The text a well-formed answer carries, per route. */
const GOOD: Record<string, string> = {
  quiz: JSON.stringify({
    // Ten different ones: under five is not a quiz and is voided, and a repeat
    // is one question (tests/quiz-answer-wrapped.test.ts).
    questions: Array.from({ length: 10 }, (_, i) => ({
      question: `Q${i}?`,
      words: 1,
      options: ["a", "b", "c", "d"],
      correct: 0,
    })),
  }),
  grade: JSON.stringify({ verdict: "correct", feedback: "You named the membrane." }),
  deepdive: JSON.stringify({ title: "Osmosis", content: "## Osmosis\n\nWater moves." }),
};

function answerFor(route: string, kind: Provider): Response {
  const body = (text: string, stop: string) => ({
    model: "claude-haiku-4-5-20251001",
    stop_reason: stop,
    usage: { input_tokens: 100, output_tokens: 50 },
    content: text ? [{ type: "text", text }] : [],
  });
  switch (kind) {
    case "ok":
      return Response.json(body(GOOD[route] ?? "A plain answer.", "end_turn"));
    case "empty":
      return Response.json(body("", "end_turn"));
    case "truncated":
      return Response.json(body('{"questions":[{"question":"Q?","options":["a","b"', "max_tokens"));
    case "notjson":
      return new Response("<html>gateway</html>", { status: 200, headers: { "content-type": "application/json" } });
    case "500":
      return Response.json({ type: "error", error: { type: "api_error", message: "Internal" } }, { status: 500 });
    case "timeout":
      // What a deadline or a dropped socket looks like from here: the fetch
      // rejects, and anthropicFetch turns that into its 504.
      throw new Error("socket hang up");
    case "refused":
      // What undici throws for a connection the provider's address refused:
      // the request never left, so nothing can have been billed for it.
      throw unreachable("ECONNREFUSED");
  }
}

/** `TypeError: fetch failed` with the socket's error on `cause`, as undici throws it. */
function unreachable(code: string): TypeError {
  return new TypeError("fetch failed", {
    cause: Object.assign(new Error(`connect ${code}`), { code }),
  });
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
      const kind = calls > 1 && secondProvider ? secondProvider : provider;
      return answerFor(currentRoute, kind);
    }
    throw new Error(`test: blocked request to ${url}`);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

let currentRoute = "";

/** A request body each route accepts and would call the model on. */
const BODIES: Record<string, Record<string, unknown>> = {
  quiz: { flashcards: `Q: ${card.question}\nA: ${card.answer}`, title: "Osmosis" },
  grade: { question: card.question, correctAnswer: card.answer, userAnswer: "Water moves." },
  deepdive: { topics: "Osmosis", title: "Osmosis" },
  "quiz-explain": {
    question: card.question,
    chosenAnswer: "Salt moves.",
    correctAnswer: card.answer,
    flashcards: [card],
  },
  "study-plan": { flashcards: [card], packTitle: "Osmosis", totalCards: 1, daysLeft: 3 },
  podcast: { notes: "Osmosis is water moving across a membrane.", title: "Osmosis" },
  chat: { message: "What is osmosis?", packs: [], history: [] },
  solve: { imageBase64: "iVBORw0KGgo=", mimeType: "image/png" },
};

type Post = (req: Request) => Promise<Response>;
const handlers: Record<string, Post> = {};
async function handler(route: string): Promise<Post> {
  if (!handlers[route]) {
    const mod = (await import(`../app/api/${route}/route`)) as { POST: Post };
    handlers[route] = mod.POST;
  }
  return handlers[route];
}

/**
 * A request that throws on the way to the model: reading its `signal` is the
 * first thing every route here does inside the `try` that follows the counter
 * — it is an argument to the provider call — so a getter that throws there is
 * an exception raised after the attempt was counted and before anything was
 * sent. `anthropicFetch` turns a fetch that rejects into a status, so a
 * provider stub cannot reach this arm: it takes a throw of the route's own.
 */
function throwsBeforeTheCall(req: Request): Request {
  Object.defineProperty(req, "signal", {
    get() {
      throw new Error("test: thrown before the provider was asked");
    },
  });
  return req;
}

/** One request to `route` against `kind`, and what it did to the meter. */
async function ask(route: string, kind: Provider, second: Provider | null = null, throwFirst = false) {
  const POST = await handler(route);
  currentRoute = route;
  provider = kind;
  secondProvider = second;
  calls = 0;
  writes = [];
  const quiet = { error: console.error, log: console.log, warn: console.warn };
  console.error = () => {};
  console.log = () => {};
  console.warn = () => {};
  try {
    const req = new Request(`https://stydra.test/api/${route}`, {
      method: "POST",
      headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
      body: JSON.stringify(BODIES[route]),
    });
    const res = await POST(throwFirst ? throwsBeforeTheCall(req) : req);
    const payload = (await res.json().catch(() => null)) as { code?: string } | null;
    const voided = writes.filter((w) => w.method === "PATCH" && w.body.includes(`"${route}:void"`)).length;
    const refunded = writes.filter((w) => w.method === "DELETE").length;
    return { status: res.status, code: payload?.code, voided, refunded, model: calls };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
    console.warn = quiet.warn;
  }
}

const ROUTES = Object.keys(BODIES);

// ── The helper ────────────────────────────────────────────────────────────

test("a call that answered or timed out may have been billed; a refused one was not", () => {
  assert.equal(mayHaveBilled(new Response("{}", { status: 200 })), true);
  assert.equal(mayHaveBilled(new Response("x", { status: PROVIDER_TIMED_OUT })), true);
  for (const status of [400, 401, 403, 404, 429, 500, 503, 529]) {
    assert.equal(mayHaveBilled(new Response("x", { status })), false, `status ${status}`);
  }
});

test("the timeout it recognises is the one anthropicFetch reports", async () => {
  // Read off the running code rather than restated, so the two cannot drift: a
  // deadline moved to another status would otherwise be refunded again.
  const { anthropicFetch } = await import("../lib/ai-error");
  const quiet = console.error;
  console.error = () => {};
  const saved = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error("socket hang up");
  }) as typeof fetch;
  try {
    const res = await anthropicFetch("quiz", { method: "POST", body: "{}" }, 1000);
    assert.equal(res.status, PROVIDER_TIMED_OUT);
  } finally {
    globalThis.fetch = saved;
    console.error = quiet;
  }
});

// ── A request that never left is not that timeout ─────────────────────────

/** One `anthropicFetch` against a scripted fetch: the n-th call gets the n-th entry, the last repeats. */
async function fetchAgainst(...answers: (Error | Response)[]) {
  const { anthropicFetch } = await import("../lib/ai-error");
  const quiet = console.error;
  const logged: string[] = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
  const saved = globalThis.fetch;
  let sent = 0;
  globalThis.fetch = (async () => {
    const a = answers[Math.min(sent++, answers.length - 1)];
    if (a instanceof Error) throw a;
    return a.clone();
  }) as typeof fetch;
  try {
    const res = await anthropicFetch("quiz", { method: "POST", body: "{}" }, 5000, { retryWaitMs: 1 });
    return { status: res.status, billed: mayHaveBilled(res), sent, logged, res };
  } finally {
    globalThis.fetch = saved;
    console.error = quiet;
  }
}

for (const code of ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]) {
  test(`${code} on both attempts never reached the provider: a 503, and not billed`, async () => {
    const r = await fetchAgainst(unreachable(code));
    assert.equal(r.sent, 2, "the one retry did not run");
    assert.equal(r.status, 503, "a request that never left was reported as a timeout");
    assert.equal(r.billed, false, "the student is charged an attempt the provider never received");
  });
}

test("a refused connection is told to the student as busy, not as taking too long", async () => {
  const { aiUpstreamFailure } = await import("../lib/ai-error");
  const r = await fetchAgainst(unreachable("ECONNREFUSED"));
  const quiet = console.error;
  console.error = () => {};
  try {
    const out = await aiUpstreamFailure("quiz", r.res);
    assert.equal(out.status, 503);
    const sentBody = await out.text();
    assert.equal((JSON.parse(sentBody) as { code: string }).code, "ai_busy");
    assert.doesNotMatch(sentBody, /ECONNREFUSED|fetch failed|anthropic/i, "the socket's own words reached the student");
  } finally {
    console.error = quiet;
  }
  assert.ok(
    r.logged.some((l) => /never connected/.test(l)),
    "the server log no longer says which of the two failures this was",
  );
});

test("a dual-stack connect refused on every address never connected either", async () => {
  // `localhost`-style: node tries each address and reports them together.
  const both = new AggregateError(
    [Object.assign(new Error("::1"), { code: "ECONNREFUSED" }), Object.assign(new Error("v4"), { code: "ECONNREFUSED" })],
    "",
  );
  const r = await fetchAgainst(new TypeError("fetch failed", { cause: both }));
  assert.deepEqual([r.status, r.billed], [503, false]);
});

test("one address that reset among those refused may have been reached, so it is still the 504", async () => {
  const mixed = Object.assign(
    new AggregateError(
      [Object.assign(new Error("::1"), { code: "ECONNREFUSED" }), Object.assign(new Error("v4"), { code: "ECONNRESET" })],
      "",
    ),
    { code: "ECONNREFUSED" },
  );
  const r = await fetchAgainst(new TypeError("fetch failed", { cause: mixed }));
  assert.deepEqual([r.status, r.billed], [PROVIDER_TIMED_OUT, true]);
});

for (const [label, err] of [
  ["a socket that hung up", new Error("socket hang up")],
  ["a reset connection", unreachable("ECONNRESET")],
  ["a socket undici lost", unreachable("UND_ERR_SOCKET")],
  ["a fetch that failed without saying how", new TypeError("fetch failed")],
] as [string, Error][]) {
  test(`${label} may have delivered the request, so it stays the 504 and stays billed`, async () => {
    const r = await fetchAgainst(err);
    assert.deepEqual([r.status, r.billed], [PROVIDER_TIMED_OUT, true]);
  });
}

test("a refused connection then an answer is the answer", async () => {
  const ok = Response.json({ model: "m", content: [], usage: { input_tokens: 1, output_tokens: 1 } });
  const r = await fetchAgainst(unreachable("ECONNREFUSED"), ok);
  assert.deepEqual([r.sent, r.status, r.billed], [2, 200, true]);
});

test("a reset then a refusal is still the 504: the first attempt may have arrived", async () => {
  const r = await fetchAgainst(unreachable("ECONNRESET"), unreachable("ECONNREFUSED"));
  assert.deepEqual([r.sent, r.status, r.billed], [2, PROVIDER_TIMED_OUT, true]);
});

test("a refusal then a reset is the 504 too: the second attempt may have arrived", async () => {
  const r = await fetchAgainst(unreachable("ECONNREFUSED"), unreachable("ECONNRESET"));
  assert.deepEqual([r.sent, r.status, r.billed], [2, PROVIDER_TIMED_OUT, true]);
});

test("an overload then a refused connection billed nothing on either attempt", async () => {
  const r = await fetchAgainst(new Response("{}", { status: 529 }), unreachable("ECONNREFUSED"));
  assert.deepEqual([r.sent, r.status, r.billed], [2, 503, false]);
});

test("our own deadline is the 504 whatever the socket says as it is torn down", async () => {
  const { anthropicFetch } = await import("../lib/ai-error");
  const quiet = console.error;
  console.error = () => {};
  const saved = globalThis.fetch;
  // Hangs until the deadline aborts it, then rejects with a never-connected
  // code — the shape a connect still in progress has when our timer fires.
  globalThis.fetch = ((_url: string, init: RequestInit) =>
    new Promise<Response>((_ok, reject) => {
      init.signal?.addEventListener("abort", () => reject(unreachable("UND_ERR_CONNECT_TIMEOUT")));
    })) as typeof fetch;
  try {
    const res = await anthropicFetch("quiz", { method: "POST", body: "{}" }, 30, { retryWaitMs: 1 });
    assert.equal(res.status, PROVIDER_TIMED_OUT);
    assert.equal(mayHaveBilled(res), true);
    assert.match(await res.text(), /no response within 30ms/);
  } finally {
    globalThis.fetch = saved;
    console.error = quiet;
  }
});

test("a caller who left is the 504 as well, whatever the socket says", async () => {
  const { anthropicFetch } = await import("../lib/ai-error");
  const quiet = console.error;
  console.error = () => {};
  const saved = globalThis.fetch;
  const leaving = new AbortController();
  globalThis.fetch = ((_url: string, init: RequestInit) =>
    new Promise<Response>((_ok, reject) => {
      init.signal?.addEventListener("abort", () => reject(unreachable("ECONNREFUSED")));
      setTimeout(() => leaving.abort(), 5);
    })) as typeof fetch;
  try {
    const res = await anthropicFetch(
      "quiz",
      { method: "POST", body: "{}", signal: leaving.signal },
      5000,
      { retryWaitMs: 1 },
    );
    assert.equal(res.status, PROVIDER_TIMED_OUT);
    assert.equal(mayHaveBilled(res), true);
  } finally {
    globalThis.fetch = saved;
    console.error = quiet;
  }
});

// ── Every route, every ending ─────────────────────────────────────────────

for (const route of ROUTES) {
  test(`${route}: a delivered answer keeps the attempt counted`, async () => {
    const r = await ask(route, "ok");
    assert.equal(r.status, 200);
    assert.deepEqual([r.voided, r.refunded], [0, 0], "a success handed the attempt back");
  });

  test(`${route}: an empty answer the provider billed is voided, not refunded`, async () => {
    const r = await ask(route, "empty");
    assert.equal(r.voided, 1, "no <route>:void row — the attempt vanished from the burst and fair-use meters");
    assert.equal(r.refunded, 0, "the row was deleted after the provider had answered");
  });

  test(`${route}: a 2xx body that is not JSON is voided, not refunded`, async () => {
    const r = await ask(route, "notjson");
    assert.equal(r.voided, 1);
    assert.equal(r.refunded, 0);
  });

  test(`${route}: a provider 500 wrote nothing, so the whole attempt comes back`, async () => {
    const r = await ask(route, "500");
    assert.deepEqual([r.voided, r.refunded], [0, 1]);
  });

  test(`${route}: a timeout may have been billed, so it is voided`, async () => {
    const r = await ask(route, "timeout");
    assert.deepEqual([r.voided, r.refunded], [1, 0]);
  });

  test(`${route}: a call that never connected cannot have been billed, so the whole attempt comes back`, async () => {
    const r = await ask(route, "refused");
    assert.equal(r.voided, 0, "a request the provider never received was kept on the meters as if paid for");
    assert.equal(r.refunded, 1, "the student lost an attempt to a connection that never opened");
  });
}

test("the three structured routes void an answer that was cut off at the ceiling", async () => {
  for (const route of ["quiz", "deepdive", "grade"]) {
    const r = await ask(route, "truncated");
    assert.deepEqual([r.voided, r.refunded], [1, 0], route);
  }
});

test("solve: a failed hint with a delivered solution was still billed", async () => {
  // Both calls leave before either is read. A hint the provider refused sits
  // beside a solution it wrote in full, and that one was paid for.
  const r = await ask("solve", "500", "ok");
  assert.equal(r.model, 2);
  assert.deepEqual([r.voided, r.refunded], [1, 0]);
});

test("solve: a hint that answered and a solution that failed was billed too", async () => {
  const r = await ask("solve", "ok", "500");
  assert.deepEqual([r.voided, r.refunded], [1, 0]);
});

// ── A throw before the provider was asked ─────────────────────────────────

// The `catch` each route ends on has the same fork as its not-OK branch, and
// every case above reaches it with `billed` already true. This is the other
// arm: the route threw before any call left, so nothing was spent and the
// attempt comes back whole — deleted, not moved to `<route>:void`, which would
// leave a request that never reached the provider on the burst cap and the
// month's fair-use ceiling.
for (const route of ROUTES) {
  test(`${route}: a throw before the provider was asked hands the whole attempt back`, async () => {
    const r = await ask(route, "ok", null, true);
    assert.equal(r.model, 0, "the provider was called, so this is not the arm where nothing was spent");
    // Grading never errors at a student: its catch is the self-check fallback.
    assert.deepEqual(
      [r.status, r.code],
      route === "grade" ? [200, undefined] : [500, "server_error"],
      "the throw was not answered by the route's own catch",
    );
    assert.equal(r.refunded, 1, "the student paid an attempt for a request that never reached the provider");
    assert.equal(r.voided, 0, "an attempt nothing was spent on was kept on the burst and fair-use meters");
  });
}

// ── What the student sees does not move ───────────────────────────────────

test("every ending answers the student exactly as it did before", async () => {
  // The change is bookkeeping. These are the statuses and codes each route
  // answered with on main for the same provider replies.
  const expect: [string, Provider, number, string | undefined][] = [
    ["quiz", "truncated", 502, "answer_truncated"],
    ["quiz", "empty", 502, "ai_empty"],
    ["quiz", "500", 502, "ai_unavailable"],
    ["quiz", "timeout", 504, "ai_timeout"],
    ["quiz", "notjson", 500, "server_error"],
    ["deepdive", "truncated", 502, "answer_truncated"],
    ["deepdive", "empty", 502, "ai_empty"],
    ["chat", "empty", 502, "ai_empty"],
    ["chat", "timeout", 504, "ai_timeout"],
    // The one ending that did move: a connection that never opened used to be
    // told as that timeout, and is busy now.
    ["quiz", "refused", 503, "ai_busy"],
    ["chat", "refused", 503, "ai_busy"],
    ["solve", "notjson", 500, "server_error"],
    ["podcast", "500", 502, "ai_unavailable"],
  ];
  for (const [route, kind, status, code] of expect) {
    const r = await ask(route, kind);
    assert.deepEqual([r.status, r.code], [status, code], `${route} on ${kind}`);
  }
  // Grading never errors at a student mid-session: every failure is the
  // self-check fallback, a 200.
  for (const kind of ["empty", "truncated", "500", "timeout", "refused", "notjson"] as Provider[]) {
    assert.equal((await ask("grade", kind)).status, 200, `grade on ${kind}`);
  }
});

// ── The shape of the rule, for the next route written ─────────────────────

test("past the line that knows whether we were billed, a refund is only ever the else of that fork", () => {
  // The behaviour above covers the endings these routes have today. This is the
  // one a new ending will be written into: once `billed` is set, a bare
  // `refundRateLimit` is the hole reopening, whatever the branch is for.
  for (const route of ROUTES) {
    const code = withoutComments(src(`app/api/${route}/route.ts`));
    const set = code.indexOf("billed = mayHaveBilled(");
    assert.ok(set > 0, `${route} stopped recording whether the provider billed us`);
    const after = code.slice(set);
    for (const m of after.matchAll(/await refundRateLimit\(/g)) {
      const head = after.slice(Math.max(0, m.index - 80), m.index);
      assert.match(
        head,
        /if \(billed\) await voidRateLimit\([^)]*\);\s*else\s*$/,
        `${route} refunds past the point the provider may have billed us`,
      );
    }
  }
});
