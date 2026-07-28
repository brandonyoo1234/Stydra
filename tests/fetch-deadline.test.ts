/**
 * The browser had no deadline on anything, and a request with no deadline is a
 * screen that never changes.
 *
 * `fetch()` in a page waits forever. Not "for a long time" — there is no total
 * timeout in the spec and none in any browser, so a connection that is accepted
 * and then goes quiet keeps its promise pending until the tab is closed. Every
 * screen here already knew how to say "that didn't work"; none of them was ever
 * given the chance to, because nothing ever rejected.
 *
 * What that costs is specific. The spinner turns, the button stays disabled,
 * the lecture the student just recorded is still in the box, and the only way
 * out is the reload that loses it. Three of the call sites had no `catch` at
 * all, which meant the same shape for an ordinary dropped connection.
 *
 * So the tests here are of three kinds: that the wrapper does what it says on
 * both branches, that the budgets stay in the order the design depends on, and
 * — the one most likely to catch a future regression — that no new bare
 * `fetch(` appears in the tree, and that the routes which legitimately take two
 * minutes are not sitting on the thirty-second budget.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  fetchWithDeadline,
  raceDeadline,
  RequestTimeoutError,
  REQUEST_DEADLINE_MS,
  AI_REQUEST_DEADLINE_MS,
  UPLOAD_DEADLINE_MS,
} from "../lib/fetch-deadline";
import { userMessage } from "../lib/user-error";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

function sources(dirs: string[]): [string, string][] {
  const out: [string, string][] = [];
  for (const dir of dirs) {
    for (const rel of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      if (rel.endsWith(".ts") || rel.endsWith(".tsx")) out.push([`${dir}/${rel}`, src(`${dir}/${rel}`)]);
    }
  }
  return out;
}

/** Swap the global timers for recording ones, run, put them back. The delay a
 *  call asks for is otherwise invisible from outside, and it is the whole
 *  decision being made at each call site. */
async function withTimerLog(
  run: () => Promise<unknown>,
): Promise<{ delays: number[]; cleared: number; err: unknown }> {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const delays: number[] = [];
  let cleared = 0;
  globalThis.setTimeout = ((fn: () => void, ms: number) => {
    delays.push(ms);
    return realSet(fn, ms);
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((id: ReturnType<typeof setTimeout>) => {
    cleared++;
    return realClear(id);
  }) as unknown as typeof clearTimeout;
  let err: unknown = null;
  try {
    await run();
  } catch (e) {
    err = e;
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
  return { delays, cleared, err };
}

/** A `fetch` that behaves like a connection nobody is answering: it settles
 *  only when the signal it was handed is aborted, which is exactly the case
 *  with no other way out. */
function silentFetch(): typeof fetch {
  return ((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      // The safety net is the interesting half. If the wrapper ever stops
      // handing its signal down, nothing here can end — and a test that hangs
      // reads as a broken suite rather than as the bug it is, so this answers
      // late instead, and the assertions fail on the answer.
      const net = setTimeout(() => resolve(new Response("{}")), 2_000);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(net);
        reject(new DOMException("The operation was aborted.", "AbortError"));
      });
    })) as typeof fetch;
}

async function withFetch<T>(stub: typeof fetch, run: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}

// ── The wrapper ────────────────────────────────────────────────────────────

test("a request that is never answered ends by itself", async () => {
  const { err } = await withTimerLog(() =>
    withFetch(silentFetch(), () =>
      fetchWithDeadline("/api/quiz", {}, { ms: 0, message: "That took too long." })));

  assert.ok(err instanceof RequestTimeoutError, `expected a deadline, got ${String(err)}`);
  assert.equal(
    userMessage(err, "fallback"), "That took too long.",
    "the sentence a student reads is the one the call site passed",
  );
});

test("a deadline with nothing to say leaves the wording to the caller", async () => {
  // Deliberate: the three module-scope helpers in the study screen have no `t`
  // in scope, so they pass no message, and their callers' own translated line
  // is what the student should see rather than an English one from here.
  const { err } = await withTimerLog(() =>
    withFetch(silentFetch(), () => fetchWithDeadline("/api/pack/1", {}, { ms: 0 })));

  assert.ok(err instanceof RequestTimeoutError);
  assert.equal(userMessage(err, "Couldn't remove them."), "Couldn't remove them.");
});

test("a failure that isn't the deadline arrives unchanged", async () => {
  // A refused connection and a request we gave up on both end the same way from
  // the caller's side, and only one of them is a sentence about waiting.
  const boom = new TypeError("Failed to fetch");
  const { err } = await withTimerLog(() =>
    withFetch((() => Promise.reject(boom)) as typeof fetch, () =>
      fetchWithDeadline("/api/leaderboard")));

  assert.equal(err, boom, "the original failure was swallowed or relabelled");
  assert.ok(!(err instanceof RequestTimeoutError));
});

test("an answered request keeps its answer, its method and its body", async () => {
  const seen: RequestInit[] = [];
  const ok = new Response("{}", { status: 200 });
  const res = await withFetch(
    ((_i: RequestInfo | URL, init?: RequestInit) => {
      seen.push(init ?? {});
      return Promise.resolve(ok);
    }) as typeof fetch,
    () => fetchWithDeadline("/api/grade", { method: "POST", body: "{\"q\":1}" }),
  );

  assert.equal(res, ok);
  assert.equal(seen[0].method, "POST");
  assert.equal(seen[0].body, "{\"q\":1}");
  assert.ok(seen[0].signal, "no signal was handed down, so nothing can abort the request");
});

test("the clock is stopped once the answer is in", async () => {
  // Not housekeeping. The upload budget is five minutes, and a timer nobody
  // cancelled holds the event loop open for all of it — in a page, that is a
  // tab that won't go idle; in the reminder cron, it is a function billed for
  // five minutes of doing nothing. A small delay here on purpose: this asserts
  // the cancel, and a run of this file with the cancel broken should end.
  const { delays, cleared } = await withTimerLog(() =>
    withFetch((() => Promise.resolve(new Response("{}"))) as typeof fetch, () =>
      fetchWithDeadline("/api/leaderboard", {}, { ms: 400 })));

  assert.deepEqual(delays, [400]);
  assert.equal(cleared, 1, "the timer outlives the request it was guarding");
});

test("a call that names no budget gets the plain-request one", async () => {
  const { delays } = await withTimerLog(() =>
    withFetch((() => Promise.resolve(new Response("{}"))) as typeof fetch, () =>
      fetchWithDeadline("/api/leaderboard")));

  assert.deepEqual(delays, [REQUEST_DEADLINE_MS]);
});

// ── raceDeadline ───────────────────────────────────────────────────────────

test("work that finishes in time is what comes back", async () => {
  assert.equal(await raceDeadline(Promise.resolve("transcript"), 10_000), "transcript");
});

test("work with no way to be cancelled still stops being waited on", async () => {
  const { err } = await withTimerLog(() =>
    raceDeadline(new Promise(() => {}), 0, "gave up on it"));

  assert.ok(err instanceof RequestTimeoutError);
  assert.equal(userMessage(err, "fallback"), "gave up on it");
});

test("a race the work loses doesn't leave its timer behind", async () => {
  // Same reason as above, and worse here: the transcript route runs this three
  // times per request, so an uncancelled timer is three of them per student.
  const { cleared } = await withTimerLog(() => raceDeadline(Promise.resolve(1), 400));
  assert.equal(cleared, 1, "the timer is still pending after the work resolved");
});

test("a rejection from the work is not reported as a deadline", async () => {
  const boom = new Error("no captions on this video");
  const { err } = await withTimerLog(() => raceDeadline(Promise.reject(boom), 60_000));
  assert.equal(err, boom);
});

// ── The budgets ────────────────────────────────────────────────────────────

test("the budgets stay in the order the tiers depend on", async () => {
  assert.ok(
    REQUEST_DEADLINE_MS < AI_REQUEST_DEADLINE_MS,
    "a model call is on a shorter clock than a leaderboard read",
  );
  assert.ok(
    AI_REQUEST_DEADLINE_MS < UPLOAD_DEADLINE_MS,
    "a 4.5 MB upload off a phone gets no more room than a JSON post",
  );

  // The one that matters most, and the only one measured against something
  // outside this file: the server's own slowest tier answers 504 by itself at
  // AI_GENERATE_DEADLINE_MS. A browser budget under that number would cut off
  // requests the server was about to answer properly — turning a translated
  // "the model is busy" into a generic timeout, on the request that costs the
  // most to have made.
  const serverSlowest = /AI_GENERATE_DEADLINE_MS = ([\d_]+)/.exec(src("lib/ai-error.ts"))?.[1];
  assert.ok(serverSlowest, "lib/ai-error.ts no longer declares AI_GENERATE_DEADLINE_MS");
  assert.ok(
    AI_REQUEST_DEADLINE_MS > Number(serverSlowest.replace(/_/g, "")),
    "the browser gives up before the server it is waiting on does",
  );
});

// ── The one server-side chain ──────────────────────────────────────────────

test("a transcript provider that goes quiet doesn't take the two behind it", () => {
  // /api/extract-youtube tries three providers in sequence, each in its own
  // try/catch, which reads as a fallback chain and wasn't one: none of them
  // could time out, so the first provider to accept the connection and go
  // silent — YouTube throttling us is the ordinary way — held the route until
  // the platform killed it. The student waited that out on a video whose
  // captions the second provider had all along.
  const route = withoutComments(src("app/api/extract-youtube/route.ts"));

  const budgeted = route.match(/PROVIDER_DEADLINE_MS/g)?.length ?? 0;
  assert.equal(
    budgeted, 5,
    "one of the three providers is back to waiting forever (1 declaration, 3 requests, 1 library race)",
  );
  assert.doesNotMatch(route, /\bfetch\s*\(/);
  assert.match(
    route, /raceDeadline\(attempt\(\), PROVIDER_DEADLINE_MS\)/,
    "the library attempts take no signal, so the wait is the only thing that can be bounded",
  );
});

// ── The sweep ──────────────────────────────────────────────────────────────

test("nothing calls fetch without a deadline", async () => {
  // Two files are allowed to: the wrapper itself, and lib/ai-error.ts, which
  // has carried its own AbortController since long before this one existed.
  const exempt = new Set(["lib/fetch-deadline.ts", "lib/ai-error.ts"]);
  const offenders: string[] = [];

  for (const [rel, code] of sources(["app", "components", "lib"])) {
    if (exempt.has(rel)) continue;
    // `fetchWithDeadline(` doesn't match — the paren has to follow `fetch`
    // directly — and neither does `anthropicFetch(`, whose F is capital.
    if (/\bfetch\s*\(/.test(withoutComments(code))) offenders.push(rel);
  }

  assert.deepEqual(
    offenders, [],
    "these wait forever on a request that may never be answered — use fetchWithDeadline",
  );
});

test("every request in the app is on a budget somebody chose", async () => {
  // The table is the point. Narrowing a budget is a one-word edit with no
  // visible effect until the day a slow generation gets cut off at thirty
  // seconds and the student is told their connection is bad — so each call site
  // is named here with the tier it must be on, and a new one that isn't in the
  // table fails this rather than defaulting quietly.
  const AI = "AI_REQUEST_DEADLINE_MS";
  const UPLOAD = "UPLOAD_DEADLINE_MS";
  const PLAIN = "REQUEST_DEADLINE_MS (the default)";

  const expected: [string, string, string][] = [
    // A model is on the other end of these: they take as long as they take.
    ["app/deepdive/page.tsx", '"/api/deepdive"', AI],
    ["app/loading-wrapper.tsx", '"/api/chat"', AI],
    ["app/notes/page.tsx", '"/api/generate"', AI],
    ["app/pack/[id]/page.tsx", '"/api/grade"', AI],
    ["app/pack/[id]/page.tsx", '"/api/study-plan"', AI],
    ["app/podcast/page.tsx", '"/api/podcast"', AI],
    ["app/quiz/[id]/page.tsx", '"/api/quiz"', AI],
    ["app/quiz/[id]/page.tsx", '"/api/quiz-explain"', AI],
    ["app/try/page.tsx", '"/api/try"', AI],
    ["app/upload/page.tsx", '"/api/extract-youtube"', AI],
    ["app/upload/page.tsx", '"/api/generate"', AI],
    ["app/voice-tutor/page.tsx", '"/api/chat"', AI],
    // A file goes up these, and the student's own upstream is the slow half.
    ["app/solve/page.tsx", '"/api/solve"', UPLOAD],
    ["app/upload/page.tsx", "routeFor(docFiles[0])", UPLOAD],
    // Reads and small writes. These answer in well under a second or not at all.
    ["app/invite/[token]/page.tsx", "`/api/invite/${encodeURIComponent(token)}`", PLAIN],
    ["app/invite/[token]/page.tsx", "`/api/invite/${encodeURIComponent(token)}`", PLAIN],
    ["app/leaderboard/page.tsx", '"/api/leaderboard"', PLAIN],
    ["app/pack/[id]/page.tsx", "`/api/pack/${packId}`", PLAIN],
    ["app/pack/[id]/page.tsx", "`/api/pack/${packId}/members`", PLAIN],
    ["app/pack/[id]/page.tsx", "`/api/pack/${packId}/members`", PLAIN],
    ["app/settings/page.tsx", '"/api/delete-account"', PLAIN],
    ["app/share/[share_id]/SharePackView.tsx", "`/api/share/${share_id}`", PLAIN],
  ];

  const found: [string, string, string][] = [];
  for (const [rel, code] of sources(["app", "components"])) {
    if (rel.startsWith("app/api/")) continue; // server side; its own tiers
    const bare = withoutComments(code);
    const call = "fetchWithDeadline(";
    for (let at = bare.indexOf(call); at >= 0; at = bare.indexOf(call, at + 1)) {
      const args = bare.slice(at + call.length, bare.indexOf(");", at));
      const url = args.slice(0, args.search(/,|$/)).trim();
      const tier = args.includes(AI) ? AI : args.includes(UPLOAD) ? UPLOAD : PLAIN;
      found.push([rel, url, tier]);
    }
  }

  const sort = (rows: [string, string, string][]) =>
    [...rows].sort((a, b) => a.join(" ").localeCompare(b.join(" ")));
  assert.deepEqual(
    sort(found), sort(expected),
    "a request is on a different budget than the table says, or a new one arrived without a decision",
  );
});
