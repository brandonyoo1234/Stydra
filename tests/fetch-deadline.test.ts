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
  readWithStallDeadline,
  RequestTimeoutError,
  thrownMessageKey,
  REQUEST_DEADLINE_MS,
  AI_REQUEST_DEADLINE_MS,
  UPLOAD_DEADLINE_MS,
  STREAM_STALL_MS,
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

/**
 * The dictionary branch a route's sentences live under: `app/settings/page.tsx`
 * → `settings`. Null for a file that is not under a plainly-named route, since
 * there is then no branch to ask about.
 */
function routeNamespace(rel: string): string | null {
  const seg = rel.split("/")[1] ?? "";
  const plain = /^[a-z][a-zA-Z]*$/.test(seg);
  return plain ? seg : null;
}

/**
 * Every `thrownMessageKey` call in a screen, with the action each one reports.
 *
 * The action is read off the setter the answer is handed to — `setDeleteMsg`
 * is reporting the deletion — because the setter is the only thing at a call
 * site that says which failure this sentence is about. `named` is the screen's
 * own key where the call passes one, and null where it takes the general one.
 */
function thrownMessageCalls(code: string): { setter: string; action: string; named: string | null }[] {
  const found: { setter: string; action: string; named: string | null }[] = [];
  const calls = /thrownMessageKey\(\s*\w+\s*(?:,\s*"([^"]+)")?\s*\)/g;
  for (let m = calls.exec(code); m; m = calls.exec(code)) {
    const before = code.slice(Math.max(0, m.index - 300), m.index);
    const setter = [...before.matchAll(/\bset([A-Z]\w*?)(?:Msg|ErrorKey|Error|Key)\s*\(/g)].at(-1);
    if (!setter) continue;
    const name = setter[1];
    found.push({
      setter: setter[0].replace(/\s*\($/, ""),
      action: name[0].toLowerCase() + name.slice(1),
      named: m[1] ?? null,
    });
  }
  return found;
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

/** A reader standing in for a response body: `reads` are handed back in order,
 *  each after the gap it names, and a `null` stands for the socket that
 *  delivered its headers and then stopped existing.
 *
 *  That last one answers after two seconds rather than never, for the same
 *  reason `silentFetch` does. If the clock is ever taken off `read()`, a stub
 *  that truly never settles hangs the whole run — and a suite that hangs reads
 *  as broken tooling rather than as the bug it is catching. Answering late
 *  makes the assertion fail instead, which is a sentence somebody can act on. */
function stubReader(reads: ({ gap: number; value: string } | null)[]) {
  const state = { cancelled: 0, at: 0 };
  const reader = {
    read: () =>
      new Promise<ReadableStreamReadResult<string>>((resolve) => {
        const next = reads[state.at++];
        if (!next) {
          setTimeout(() => resolve({ done: true, value: undefined }), 2_000);
          return;
        }
        setTimeout(() => resolve({ done: false, value: next.value }), next.gap);
      }),
    cancel: () => {
      state.cancelled++;
      return Promise.resolve();
    },
  } as unknown as ReadableStreamDefaultReader<string>;
  return { reader, state };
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

// ── The caller's own signal ────────────────────────────────────────────────

test("a cancel the caller asked for reaches the request", async () => {
  // `{ ...init, signal: ours }` overwrites whatever the caller passed. The
  // request would still go out, still finish, and still cost what it costs —
  // the cancel would land nowhere, with nothing thrown anywhere to say so.
  const caller = new AbortController();
  let sent: AbortSignal | undefined;
  const spy = ((input: RequestInfo | URL, init?: RequestInit) => {
    sent = init?.signal ?? undefined;
    return silentFetch()(input, init);
  }) as typeof fetch;

  const work = withFetch(spy, () =>
    fetchWithDeadline("/api/generate", { signal: caller.signal }, { ms: 60_000 })
      .then(() => null as unknown, (e: unknown) => e));
  await new Promise((r) => setTimeout(r, 10));
  caller.abort();
  const err = await work;

  assert.ok(err, "the request outlived the cancel and answered anyway");
  assert.equal(sent?.aborted, true, "the caller's abort never reached the connection");
});

test("changing your mind is not the same as waiting too long", async () => {
  // Both end at the same aborted signal, and only one of them is a sentence
  // about the connection. Telling somebody who tapped away that their network
  // was slow is a bug report about a network that was fine.
  const caller = new AbortController();
  const work = withFetch(silentFetch(), () =>
    fetchWithDeadline("/api/generate", { signal: caller.signal }, { ms: 60_000 })
      .then(() => null as unknown, (e: unknown) => e));
  await new Promise((r) => setTimeout(r, 10));
  caller.abort();
  const err = await work;

  assert.ok(!(err instanceof RequestTimeoutError), "a deliberate cancel was reported as a deadline");
  assert.equal((err as Error).name, "AbortError", `expected the native abort, got ${String(err)}`);
});

test("a signal that was already spent never opens a live connection", async () => {
  let sent: AbortSignal | undefined;
  const spy = ((_input: RequestInfo | URL, init?: RequestInit) => {
    sent = init?.signal ?? undefined;
    return Promise.resolve(new Response("should never have been asked for"));
  }) as typeof fetch;

  await withFetch(spy, () =>
    fetchWithDeadline("/api/generate", { signal: AbortSignal.abort() }, { ms: 60_000 })
      .then(() => null as unknown, (e: unknown) => e));

  assert.equal(sent?.aborted, true, "a cancelled request went out live");
});

test("the wrapper lets go of the caller's signal when the request is done", async () => {
  // A listener left behind holds this closure — and the response it closed over
  // — for as long as the signal lives. A page that keeps one controller for a
  // session would accumulate one per request it ever made.
  let added = 0;
  let removed = 0;
  const caller = {
    aborted: false,
    addEventListener: () => {
      added++;
    },
    removeEventListener: () => {
      removed++;
    },
  } as unknown as AbortSignal;

  await withFetch((() => Promise.resolve(new Response("{}"))) as typeof fetch, () =>
    fetchWithDeadline("/api/leaderboard", { signal: caller }));

  assert.equal(added, 1, "the caller's signal was never listened to");
  assert.equal(removed, 1, "the listener outlived the request that added it");
});

// ── What a caught throw is called ──────────────────────────────────────────

test("only a deadline is worth telling somebody they waited", async () => {
  assert.equal(thrownMessageKey(new RequestTimeoutError("slow")), "common.timedOut");
  // Everything else — a dead network, a browser refusing storage, a row that
  // changed shape — is genuinely indistinguishable from the catch. Guessing at
  // it sends the student looking for something they did.
  for (const other of [new TypeError("Failed to fetch"), new Error("boom"), "nope", null, undefined]) {
    assert.equal(thrownMessageKey(other), "common.error", `misread ${String(other)}`);
  }
});

test("a screen's own general sentence is used for everything but a deadline", () => {
  // The reason the argument exists: /settings can point at support when a
  // deletion fails, and "Something went wrong" cannot. What it must not move is
  // the deadline — that is this file's one decision, and a caller that could
  // override it would be the second copy of the rule all over again.
  const mine = "settings.deleteFailed";
  assert.equal(thrownMessageKey(new RequestTimeoutError("slow"), mine), "common.timedOut");
  for (const other of [new TypeError("Failed to fetch"), new Error("boom"), "nope", null, undefined]) {
    assert.equal(thrownMessageKey(other, mine), mine, `misread ${String(other)}`);
  }
  // And a caller that names nothing is answered exactly as before, so adding
  // the argument did not quietly change what every existing catch says.
  assert.equal(thrownMessageKey(new Error("boom")), "common.error");
});

test("every screen that catches a throw asks what it means rather than deciding", () => {
  // A deadline has one name. The moment a second file spells out the test for
  // it, the two can drift — and the screens do not fail together, so the one
  // left behind says "something went wrong" to somebody whose connection is
  // simply slow, which is advice pointing the wrong way.
  //
  // Written over the tree rather than over the screens that catch today, so the
  // next `catch` inherits it without anyone remembering this test.
  const offenders = sources(["app", "components", "lib"])
    .filter(([rel]) => rel !== "lib/fetch-deadline.ts")
    .filter(([, code]) => /instanceof\s+RequestTimeoutError/.test(withoutComments(code)))
    .map(([rel]) => rel);
  assert.deepEqual(offenders, [], "these decide what a timeout says instead of asking thrownMessageKey");
});

test("a screen keeps the general sentence only where it has nothing better", async () => {
  // The second argument is optional, so a catch that drops it still compiles,
  // still says something, and still reads fine — it just says the app-wide
  // shrug where the screen's own dictionary had a sentence naming the way out.
  // Account deletion is where that costs most: "Something went wrong. Please
  // try again." is advice about the one action that may already be half done,
  // and "or contact support" is the sentence this screen keeps for exactly that.
  //
  // The rule rather than the four call sites: for every catch that asks what a
  // throw means, work out which action it is reporting from the state it
  // writes, and require the screen's own sentence wherever one exists under
  // that name. Where the dictionary has nothing — /settings' email and password
  // forms, /invite — the general sentence is the honest answer and this passes.
  const en = (await import("../lib/i18n/dictionaries/en")).default;
  const shrugs: string[] = [];
  let held = 0;
  for (const [rel, code] of sources(["app"])) {
    const ns = routeNamespace(rel);
    const branch = ns === null ? undefined : (en as Record<string, unknown>)[ns];
    if (typeof branch !== "object" || branch === null) continue;
    for (const call of thrownMessageCalls(withoutComments(code))) {
      const own = `${call.action}Failed`;
      if (!(own in branch)) continue;
      held += 1;
      if (call.named !== `${ns}.${own}`) {
        shrugs.push(`${rel}: ${call.setter} says ${call.named ?? "nothing"}, and ${ns}.${own} exists`);
      }
    }
  }
  assert.ok(held > 0, "the scan matched no catch at all — it has stopped reading the tree");
  assert.deepEqual(shrugs, [], "these screens have their own sentence and print the general one");
});

test("both sentences it names exist to be said", async () => {
  // These two keys reach `t()` as a variable, so the scanner in tests/i18n.test.ts
  // — which reads the literal argument — cannot see them. Renaming either one in
  // the dictionary would leave three screens printing a dotted key at students.
  const en = (await import("../lib/i18n/dictionaries/en")).default;
  const keys = new Set([
    thrownMessageKey(new RequestTimeoutError()),
    thrownMessageKey(new Error("anything else")),
  ]);
  assert.equal(keys.size, 2, "both branches now point at the same sentence");
  for (const key of keys) {
    const leaf = key.slice("common.".length) as keyof typeof en.common;
    assert.equal(typeof en.common[leaf], "string", `${key} is not a string in en`);
  }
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

// ── The body, after the headers ────────────────────────────────────────────

test("a stream that goes quiet is given up on and let go of", async () => {
  // The request deadline stops at the response on purpose — for the two routes
  // that stream a pack the body IS the wait. Which left the hole open exactly
  // where the student spends the most time: half a pack on screen, four more
  // cards apparently coming, and nothing behind the connection any more.
  const { reader, state } = stubReader([null]);
  const { err } = await withTimerLog(() =>
    readWithStallDeadline(reader, 0, "That took too long."));

  assert.ok(err instanceof RequestTimeoutError, `expected a stall, got ${String(err)}`);
  assert.equal(userMessage(err, "fallback"), "That took too long.");
  assert.equal(
    state.cancelled, 1,
    "the stream was abandoned but never cancelled, so the socket is still open",
  );
});

test("a stream still arriving is never cut off for being slow", async () => {
  // The whole reason this is per-chunk and not per-stream. Six gaps of 40ms run
  // well past a 150ms budget in total, and not one of them is a stall.
  const gaps = Array.from({ length: 6 }, () => ({ gap: 40, value: "x" }));
  const { reader } = stubReader(gaps);
  for (let i = 0; i < gaps.length; i++) {
    const chunk = await readWithStallDeadline(reader, 150);
    assert.equal(chunk.value, "x", `chunk ${i} was cut off by a clock that should have reset`);
  }
});

test("a chunk that arrives in time comes back untouched", async () => {
  const { reader, state } = stubReader([{ gap: 0, value: "{\"q\":1}" }]);
  const chunk = await readWithStallDeadline(reader, 400);

  assert.deepEqual(chunk, { done: false, value: "{\"q\":1}" });
  assert.equal(state.cancelled, 0, "a healthy stream was cancelled under it");
});

test("a stream that fails on its own is not reported as a stall", async () => {
  const boom = new TypeError("network error");
  let cancelled = 0;
  const reader = {
    read: () => Promise.reject(boom),
    cancel: () => {
      cancelled++;
      return Promise.resolve();
    },
  } as unknown as ReadableStreamDefaultReader<string>;
  const { err } = await withTimerLog(() => readWithStallDeadline(reader, 400));

  assert.equal(err, boom, "a dead connection was relabelled as a deadline we set");
  assert.equal(
    cancelled, 0,
    "a stream that reported its own failure was cancelled on top of it",
  );
});

test("a cancel that fails doesn't replace the timeout with its own error", async () => {
  // The stream is being thrown away either way. A throw out of the cleanup
  // would reach the screen instead of the sentence written for the student,
  // and it would be about a cancel they never asked for.
  const { reader } = stubReader([null]);
  (reader as unknown as { cancel: () => Promise<void> }).cancel = () =>
    Promise.reject(new Error("the reader was already released"));
  const { err } = await withTimerLog(() =>
    readWithStallDeadline(reader, 0, "That took too long."));

  assert.ok(err instanceof RequestTimeoutError, `expected the stall, got ${String(err)}`);
  assert.equal(userMessage(err, "fallback"), "That took too long.");
});

test("a chunk that arrives doesn't leave its timer behind", async () => {
  // One timer per chunk, and a pack is hundreds of chunks. Uncancelled, that is
  // a minute of held event loop per chunk — on the server, a function that
  // cannot exit long after it answered. Small delay so a broken cancel ends
  // this run rather than hanging it.
  const { reader } = stubReader([{ gap: 0, value: "x" }]);
  const { cleared } = await withTimerLog(() => readWithStallDeadline(reader, 400));

  assert.equal(cleared, 1, "the stall timer outlives the chunk it was guarding");
});

test("a stall budget names itself when the caller doesn't", async () => {
  const { reader } = stubReader([{ gap: 0, value: "x" }]);
  const { delays } = await withTimerLog(() => readWithStallDeadline(reader));

  // The zero is the stub's own gap timer, armed before the deadline's.
  assert.deepEqual(delays.filter((d) => d !== 0), [STREAM_STALL_MS]);
  assert.ok(
    STREAM_STALL_MS < AI_REQUEST_DEADLINE_MS,
    "a stream may go quiet for longer than the whole request is allowed to take",
  );
  // The other end of the same choice. Anthropic's first token can be seconds
  // away and its keepalives are not instant; a budget in that range would cut
  // off healthy generations, which is a worse bug than the one this fixes.
  assert.ok(
    STREAM_STALL_MS >= 10_000,
    "a slow first token or a keepalive gap now reads as a dead stream",
  );
});

// ── The sweep ──────────────────────────────────────────────────────────────

test("nothing calls fetch without a deadline", async () => {
  // Three files are allowed to: the wrapper itself, lib/ai-error.ts, which
  // has carried its own AbortController since long before this one existed,
  // and lib/supabase-deadline.ts, whose one call is the server clients' fetch
  // inside withDeadline: the clock is the line it is written on.
  const exempt = new Set(["lib/fetch-deadline.ts", "lib/ai-error.ts", "lib/supabase-deadline.ts"]);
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

test("every stream in the app is read on a clock", async () => {
  // Six places read a body a chunk at a time: the four screens that watch a
  // pack appear — /upload, /try, /notes since it joined the streaming path
  // (its non-streaming call sat behind the until-headers deadline and timed
  // long lectures out; see tests/generate-asks-for-the-stream), and the demo
  // box the use-case pages mount — and the two routes that relay it from the
  // provider. The original four had the same forever-pending `read()`, and on
  // the server side that one is worse — a function that cannot exit is billed
  // until the platform kills it.
  const offenders: string[] = [];
  let readers = 0;

  for (const [rel, code] of sources(["app", "components", "lib"])) {
    if (rel === "lib/fetch-deadline.ts") continue; // the helper, which owns the one call
    const bare = withoutComments(code);
    if (!bare.includes("getReader()")) continue;
    readers++;
    if (/\.read\s*\(\s*\)/.test(bare)) offenders.push(rel);
  }

  assert.deepEqual(
    offenders, [],
    "these hang on a stream that stopped arriving — use readWithStallDeadline",
  );
  assert.equal(readers, 6, "a stream reader was added or removed without a decision here");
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
    ["app/ai-tutor-chrome.tsx", '"/api/chat"', AI],
    ["app/notes/page.tsx", '"/api/generate"', AI],
    ["app/pack/[id]/page.tsx", '"/api/grade"', AI],
    ["app/pack/[id]/page.tsx", '"/api/study-plan"', AI],
    ["app/podcast/page.tsx", '"/api/podcast"', AI],
    ["app/quiz/[id]/page.tsx", '"/api/quiz"', AI],
    ["app/quiz/[id]/page.tsx", '"/api/quiz-explain"', AI],
    ["app/try/page.tsx", '"/api/try"', AI],
    ["app/try/page.tsx", '"/api/try/photo"', AI],
    ["app/upload/page.tsx", '"/api/extract-youtube"', AI],
    ["app/upload/page.tsx", '"/api/generate"', AI],
    ["app/voice-tutor/page.tsx", '"/api/chat"', AI],
    ["components/UseCaseDemo.tsx", '"/api/try"', AI],
    // A file goes up these, and the student's own upstream is the slow half.
    ["app/solve/page.tsx", '"/api/solve"', UPLOAD],
    ["app/upload/page.tsx", "routeFor(docFiles[0])", UPLOAD],
    // Reads and small writes. These answer in well under a second or not at all.
    ["app/invite/[token]/InviteView.tsx", "`/api/invite/${encodeURIComponent(token)}`", PLAIN],
    ["app/invite/[token]/InviteView.tsx", "`/api/invite/${encodeURIComponent(token)}`", PLAIN],
    ["app/leaderboard/page.tsx", '"/api/leaderboard"', PLAIN],
    ["app/pack/[id]/page.tsx", "`/api/pack/${packId}`", PLAIN],
    ["app/pack/[id]/page.tsx", "`/api/pack/${packId}/members`", PLAIN],
    ["app/pack/[id]/page.tsx", "`/api/pack/${packId}/members`", PLAIN],
    ["app/quiz/[id]/page.tsx", "cardPath", PLAIN],
    ["app/settings/page.tsx", '"/api/delete-account"', PLAIN],
    ["app/share/[share_id]/SharePackView.tsx", "`/api/share/${encodeURIComponent(share_id)}`", PLAIN],
    // Mints a one-time sign-in link: one admin call, no model.
    ["components/BrowserHint.tsx", '"/api/handoff"', PLAIN],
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

  // Joined on a byte no path or URL can contain, so two rows can't collide by
  // one's filename running into the next one's URL. Written as the escape and
  // never as the character itself: a literal NUL makes this file binary to
  // `grep`, which then skips it silently — and a test file nobody's search can
  // find is a test file somebody rewrites from scratch. See
  // tests/source-text.test.ts.
  const sort = (rows: [string, string, string][]) =>
    [...rows].sort((a, b) => a.join("\u0000").localeCompare(b.join("\u0000")));
  assert.deepEqual(
    sort(found), sort(expected),
    "a request is on a different budget than the table says, or a new one arrived without a decision",
  );
});
