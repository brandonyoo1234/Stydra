/**
 * A Supabase request that never answers ends in an error, not a spinner.
 *
 * lib/supabase-deadline.ts wraps the browser client's fetch with a budget per
 * request. This file holds it to the budgets, to the error postgrest-js hands
 * a screen without retrying it three times first, to a caller's cancel still
 * cancelling, to a storage upload never being cut off, to a clock that is gone
 * once the answer is in, and to lib/supabase.ts actually using it.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

import {
  AUTH_DEADLINE_MS,
  AUTH_EMAIL_DEADLINE_MS,
  AUTH_TOKEN_DEADLINE_MS,
  REST_READ_DEADLINE_MS,
  REST_WRITE_DEADLINE_MS,
  SERVER_REST_READ_DEADLINE_MS,
  SupabaseDeadlineError,
  deadlineFor,
  withDeadline,
} from "../lib/supabase-deadline";
import { withoutComments } from "./strip-comments";

const BASE = "https://abc.supabase.co";
const READ = `${BASE}/rest/v1/packs?select=id`;

/** An inner fetch that never settles, and records what it was handed. */
function stalled() {
  const calls: { input: RequestInfo | URL; init?: RequestInit }[] = [];
  const fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ input, init });
    return new Promise<Response>(() => {});
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

/** Where a promise stands once every queued microtask and immediate has run. */
async function state<T>(p: Promise<T>): Promise<"pending" | { ok: T } | { err: unknown }> {
  let out: "pending" | { ok: T } | { err: unknown } = "pending";
  p.then((ok) => { out = { ok }; }, (err) => { out = { err }; });
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  return out;
}

function clock(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return t.mock.timers;
}

test("each kind of request gets its budget, and storage and foreign URLs get none", () => {
  assert.equal(deadlineFor(`${BASE}/auth/v1/token?grant_type=refresh_token`, "POST"), AUTH_TOKEN_DEADLINE_MS);
  assert.equal(deadlineFor(`${BASE}/auth/v1/token?grant_type=password`, "POST"), AUTH_TOKEN_DEADLINE_MS);
  for (const p of ["signup", "recover", "otp", "magiclink", "resend"]) {
    assert.equal(deadlineFor(`${BASE}/auth/v1/${p}`, "POST"), AUTH_EMAIL_DEADLINE_MS, p);
  }
  assert.equal(deadlineFor(`${BASE}/auth/v1/user`), AUTH_DEADLINE_MS);
  assert.equal(deadlineFor(`${BASE}/auth/v1/logout`, "POST"), AUTH_DEADLINE_MS);
  assert.equal(deadlineFor(READ), REST_READ_DEADLINE_MS);
  assert.equal(deadlineFor(READ, "head"), REST_READ_DEADLINE_MS);
  for (const m of ["POST", "PATCH", "PUT", "DELETE"]) {
    assert.equal(deadlineFor(`${BASE}/rest/v1/packs`, m), REST_WRITE_DEADLINE_MS, m);
  }
  assert.equal(deadlineFor(`${BASE}/storage/v1/object/avatars/a.png`, "POST"), null);
  assert.equal(deadlineFor("https://example.com/rest/v2/x"), null);
  assert.equal(deadlineFor("http://[bad"), null);
  // Budgets that end a hang, not a latency target; and a read never outlasts a write.
  assert.ok(AUTH_TOKEN_DEADLINE_MS >= 10_000 && REST_READ_DEADLINE_MS >= 15_000);
  assert.ok(REST_WRITE_DEADLINE_MS >= REST_READ_DEADLINE_MS);
});

test("a read that never answers rejects at its budget, not before, and aborts the request", async (t) => {
  const timers = clock(t);
  const inner = stalled();
  const p = withDeadline(inner.fetch)(READ, { method: "GET" });
  timers.tick(REST_READ_DEADLINE_MS - 1);
  assert.equal(await state(p), "pending", "gave up before the budget");
  timers.tick(1);
  const s = await state(p);
  assert.notEqual(s, "pending", "still waiting after the budget: the spinner never ends");
  const err = (s as { err: unknown }).err;
  assert.ok(err instanceof SupabaseDeadlineError, "not the deadline's error");
  assert.ok(err instanceof DOMException);
  assert.equal(err.name, "AbortError");
  assert.match(err.message, /timed out after 15 s/);
  assert.match(err.message, /\/rest\/v1\/packs/);
  assert.equal(inner.calls.length, 1);
  assert.equal(inner.calls[0].init?.signal?.aborted, true, "the stalled request was left open");
});

test("a write gets the longer budget, and a Request's own method is read", async (t) => {
  const timers = clock(t);
  const inner = stalled();
  const p = withDeadline(inner.fetch)(new Request(`${BASE}/rest/v1/packs`, { method: "POST", body: "{}" }));
  timers.tick(REST_READ_DEADLINE_MS);
  assert.equal(await state(p), "pending", "a write was held to the read budget");
  timers.tick(REST_WRITE_DEADLINE_MS - REST_READ_DEADLINE_MS);
  const s = await state(p);
  assert.ok(s !== "pending" && "err" in s && s.err instanceof SupabaseDeadlineError);
});

test("a storage upload is never cut off, and is passed through untouched", async (t) => {
  const timers = clock(t);
  const inner = stalled();
  const init = { method: "POST", body: "x" };
  const p = withDeadline(inner.fetch)(`${BASE}/storage/v1/object/avatars/a.png`, init);
  timers.tick(10 * 60_000);
  assert.equal(await state(p), "pending");
  assert.equal(inner.calls[0].init, init, "storage's init was rewritten");
});

test("the caller's cancel still cancels, before or during the request", async (t) => {
  clock(t);
  const inner = stalled();
  const wrapped = withDeadline(inner.fetch);

  const during = new AbortController();
  const p = wrapped(READ, { signal: during.signal });
  assert.equal(await state(p), "pending");
  const reason = new DOMException("changed my mind", "AbortError");
  during.abort(reason);
  const s = await state(p);
  assert.ok(s !== "pending" && "err" in s, "a cancel left the request waiting");
  assert.equal(s.err, reason, "the caller's own reason is what comes back");
  assert.ok(!(s.err instanceof SupabaseDeadlineError), "a cancel read as a timeout");
  assert.equal(inner.calls[0].init?.signal?.aborted, true, "the request itself was not aborted");

  const before = new AbortController();
  before.abort();
  const q = wrapped(READ, { signal: before.signal });
  const r = await state(q);
  assert.ok(r !== "pending" && "err" in r && (r.err as Error).name === "AbortError");
  assert.equal(inner.calls.length, 1, "an already-cancelled request was still sent");
});

test("an answer clears the clock: nothing fires after it, and the answer is the inner one", async (t) => {
  const timers = clock(t);
  const res = new Response("[]", { status: 200 });
  let seen: AbortSignal | undefined;
  const caller = new AbortController();
  const inner = ((_: RequestInfo | URL, init?: RequestInit) => {
    seen = init?.signal ?? undefined;
    return Promise.resolve(res);
  }) as typeof fetch;
  const p = withDeadline(inner)(READ, { signal: caller.signal });
  assert.deepEqual(await state(p), { ok: res });
  timers.tick(10 * 60_000);
  assert.equal(seen?.aborted, false, "the deadline fired on a request that had already answered");
  caller.abort();
  assert.equal(seen?.aborted, false, "the caller's listener outlived the request");
});

test("an inner rejection passes through as it came", async (t) => {
  clock(t);
  const boom = new TypeError("Failed to fetch");
  const p = withDeadline((() => Promise.reject(boom)) as typeof fetch)(READ);
  assert.deepEqual(await state(p), { err: boom });
});

test("through a real client, a stalled read is one request and an error at 15 s, not four and 67 s", async (t) => {
  const timers = clock(t);
  const inner = stalled();
  const client = createClient(BASE, "sb_publishable_test", {
    global: { fetch: withDeadline(inner.fetch) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const p = Promise.resolve(client.from("packs").select("id"));
  for (let i = 0; i < 20 && inner.calls.length === 0; i++) await state(Promise.resolve());
  assert.equal(inner.calls.length, 1, "the read was never sent");
  timers.tick(REST_READ_DEADLINE_MS - 1);
  assert.equal(await state(p), "pending");
  timers.tick(1);
  assert.notEqual(await state(p), "pending", "no answer for the screen at 15 s");
  // And nothing after it: the whole of postgrest-js's retry schedule passes.
  for (let ms = 0; ms < 60_000; ms += 1_000) {
    timers.tick(1_000);
    await state(Promise.resolve());
  }
  const s = await state(p);
  assert.ok(s !== "pending" && "ok" in s);
  const { error, data } = s.ok as { error: { message: string } | null; data: unknown };
  assert.equal(data, null);
  assert.match(error?.message ?? "", /timed out/);
  assert.equal(inner.calls.length, 1, "postgrest-js retried the timeout");
});

test("a read budget handed in replaces the read budget and nothing else", () => {
  const server = { read: SERVER_REST_READ_DEADLINE_MS };
  assert.equal(SERVER_REST_READ_DEADLINE_MS, 8_000);
  assert.equal(deadlineFor(READ, "GET", server), 8_000);
  assert.equal(deadlineFor(READ, "head", server), 8_000);
  for (const verb of ["POST", "PATCH", "PUT", "DELETE"]) {
    assert.equal(deadlineFor(`${BASE}/rest/v1/packs`, verb, server), REST_WRITE_DEADLINE_MS, verb);
  }
  assert.equal(deadlineFor(`${BASE}/auth/v1/token?grant_type=refresh_token`, "POST", server), AUTH_TOKEN_DEADLINE_MS);
  assert.equal(deadlineFor(`${BASE}/auth/v1/signup`, "POST", server), AUTH_EMAIL_DEADLINE_MS);
  assert.equal(deadlineFor(`${BASE}/auth/v1/user`, "GET", server), AUTH_DEADLINE_MS);
  assert.equal(deadlineFor(`${BASE}/storage/v1/object/avatars/a.png`, "GET", server), null);
  // Nothing handed in, or an empty set, is the browser's clock as it was.
  assert.equal(deadlineFor(READ), 15_000);
  assert.equal(deadlineFor(READ, "GET", {}), 15_000);
  assert.equal(deadlineFor(`${BASE}/rest/v1/packs`, "POST"), 30_000);
});

test("withDeadline with a read budget cuts a stalled read at that budget and a stalled write at 30 s", async (t) => {
  const timers = clock(t);
  const inner = stalled();
  const f = withDeadline(inner.fetch, { read: 8_000 });
  const read = f(READ);
  const write = f(`${BASE}/rest/v1/packs`, { method: "POST", body: "{}" });
  timers.tick(7_999);
  assert.equal(await state(read), "pending");
  timers.tick(1);
  const r = await state(read);
  assert.ok(r !== "pending" && "err" in r && r.err instanceof SupabaseDeadlineError);
  assert.equal((r.err as SupabaseDeadlineError).ms, 8_000);
  assert.equal((r.err as SupabaseDeadlineError).name, "AbortError");
  timers.tick(REST_WRITE_DEADLINE_MS - 8_000 - 1);
  assert.equal(await state(write), "pending", "the read budget leaked onto a write");
  timers.tick(1);
  const w = await state(write);
  assert.ok(w !== "pending" && "err" in w && (w.err as SupabaseDeadlineError).ms === REST_WRITE_DEADLINE_MS);
});

test("withDeadline with no budgets is the browser's clock: a stalled read still gets 15 s", async (t) => {
  const timers = clock(t);
  const inner = stalled();
  const read = withDeadline(inner.fetch)(READ);
  timers.tick(8_000);
  assert.equal(await state(read), "pending", "the server's budget reached the browser client");
  timers.tick(REST_READ_DEADLINE_MS - 8_000);
  const r = await state(read);
  assert.ok(r !== "pending" && "err" in r && (r.err as SupabaseDeadlineError).ms === REST_READ_DEADLINE_MS);
});

test("the app's browser client is built with the deadline around the refresh fetch", () => {
  const code = withoutComments(readFileSync(join(process.cwd(), "lib/supabase.ts"), "utf8"));
  const call = /createClient\(([\s\S]*?)\);/.exec(code)?.[1] ?? "";
  assert.match(call, /global:\s*\{\s*fetch:\s*(?:holdWritesSentAsAnon\(\s*)?withDeadline\(\s*keepSessionThroughServerErrors\(\)\s*\)\s*\)?\s*\}/,
    "lib/supabase.ts's createClient does not wrap its fetch in withDeadline");
  assert.match(code, /import\s*\{\s*withDeadline\s*\}\s*from\s*"@\/lib\/supabase-deadline"/);
});
