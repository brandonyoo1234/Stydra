/**
 * A Supabase that takes the connection and never answers costs a server
 * request 8 s and an error, not the whole request.
 *
 * The three server clients (the service role's, the one that verifies tokens,
 * the rate limiter's) had no clock. A share or invite link opened during a
 * stall was a blank tab for as long as the stall lasted, and the could-not-load
 * screen behind it was never reached. Each case here builds the client the way
 * the app builds it, swaps the global `fetch` for one that never settles, and
 * moves a mocked clock: no socket is opened and no time is waited. Without the
 * deadline every promise below is still pending when the clock has been moved,
 * so the case fails instead of stalling.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  AUTH_DEADLINE_MS,
  REST_READ_DEADLINE_MS,
  REST_WRITE_DEADLINE_MS,
  SERVER_REST_READ_DEADLINE_MS,
  SupabaseDeadlineError,
  serverFetch,
} from "../lib/supabase-deadline";
import { adminClient } from "../lib/supabase-admin";
import { authClient, requireAuth } from "../lib/auth-api";
import { callerPlan } from "../lib/rate-limit";
import { readSharedPack } from "../lib/shared-pack";
import { isReadFailure, isTokenRejected } from "../lib/supabase-errors";
import { withoutComments } from "./strip-comments";

const BASE = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";

type Call = { url: string; method: string; headers: Headers; signal?: AbortSignal | null };

/** Replace the global fetch with one that never settles; put it back after the test. */
function stallTheNetwork(t: TestContext): Call[] {
  const calls: Call[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, method: (init?.method ?? "GET").toUpperCase(), headers: new Headers(init?.headers), signal: init?.signal });
    return new Promise<Response>(() => {});
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = real; });
  return calls;
}

async function settle() {
  for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r));
}

/** Where a promise stands once every queued microtask and immediate has run. */
async function state<T>(p: PromiseLike<T>): Promise<"pending" | { ok: T } | { err: unknown }> {
  let out: "pending" | { ok: T } | { err: unknown } = "pending";
  Promise.resolve(p).then((ok) => { out = { ok }; }, (err) => { out = { err }; });
  await settle();
  return out;
}

function clock(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return t.mock.timers;
}

/** Wait (in immediates, not time) until the stalled fetch has been handed `n` requests. */
async function sent(calls: Call[], n = 1) {
  for (let i = 0; i < 20 && calls.length < n; i++) await settle();
  assert.equal(calls.length, n, `expected ${n} request(s) on the wire, saw ${calls.length}`);
}

function answered<T>(s: "pending" | { ok: T } | { err: unknown }, what: string): T {
  assert.notEqual(s, "pending", `${what}: still waiting after the budget`);
  assert.ok(typeof s === "object" && "ok" in s, `${what}: threw instead of answering`);
  return s.ok;
}

test("the server's read budget is 8 s, shorter than the browser's", () => {
  assert.equal(SERVER_REST_READ_DEADLINE_MS, 8_000);
  assert.ok(SERVER_REST_READ_DEADLINE_MS < REST_READ_DEADLINE_MS);
});

test("the service-role client: a read that never answers is one request and { error } at 8 s", async (t) => {
  const timers = clock(t);
  const calls = stallTheNetwork(t);
  const db = adminClient("test");
  assert.ok(db);
  // A query builder sends on every `then`; one promise, so one request.
  const p = Promise.resolve(db.from("packs").select("id").eq("share_id", "abc").limit(2));
  await sent(calls);
  timers.tick(SERVER_REST_READ_DEADLINE_MS - 1);
  assert.equal(await state(p), "pending", "cut off before its budget");
  timers.tick(1);
  const { data, error } = answered(await state(p), "service-role read");
  assert.equal(data, null);
  assert.match(error?.message ?? "", /timed out after 8 s/);
  assert.equal(isReadFailure(error), true, "a timed-out read must be a failed read, never 'no such row'");
  assert.ok(calls[0].signal?.aborted, "the stalled request was left open");
  assert.ok(calls[0].signal?.reason instanceof SupabaseDeadlineError);
  // postgrest-js retries a rejected GET unless it is an AbortError: none here.
  for (let ms = 0; ms < 30_000; ms += 1_000) { timers.tick(1_000); await settle(); }
  assert.equal(calls.length, 1, "the timeout was retried");
});

test("a shared pack whose read stalls is 'unavailable' at 8 s: the retry screen, not a blank tab and not 'gone'", async (t) => {
  const timers = clock(t);
  const calls = stallTheNetwork(t);
  t.mock.method(console, "error", () => {});
  const p = readSharedPack("test", "abc123");
  await sent(calls);
  assert.match(calls[0].url, /\/rest\/v1\/packs\?/);
  timers.tick(SERVER_REST_READ_DEADLINE_MS - 1);
  assert.equal(await state(p), "pending");
  timers.tick(1);
  assert.deepEqual(answered(await state(p), "readSharedPack"), { status: "unavailable" });
});

test("a service-role write keeps the 30 s every write has", async (t) => {
  const timers = clock(t);
  const calls = stallTheNetwork(t);
  const p = Promise.resolve(adminClient("test")!.from("api_usage").insert({ user_id: "u", route: "chat" }));
  await sent(calls);
  assert.equal(calls[0].method, "POST");
  timers.tick(REST_WRITE_DEADLINE_MS - 1);
  assert.equal(await state(p), "pending", "a write was cut off at the read budget");
  timers.tick(1);
  const { error } = answered(await state(p), "service-role write");
  assert.match(error?.message ?? "", /timed out after 30 s/);
});

test("the token check: a GoTrue that never answers is a 503 from requireAuth at 15 s, and nobody is told they are signed out", async (t) => {
  const timers = clock(t);
  const calls = stallTheNetwork(t);
  t.mock.method(console, "error", () => {});
  assert.equal(authClient(), authClient(), "the client is still one per process");

  const p = requireAuth(new Request("http://localhost/api/x", { headers: { authorization: "Bearer a.b.c" } }));
  await sent(calls);
  assert.match(calls[0].url, /\/auth\/v1\/user$/);
  timers.tick(AUTH_DEADLINE_MS - 1);
  assert.equal(await state(p), "pending");
  timers.tick(1);
  const out = answered(await state(p), "requireAuth");
  assert.equal(out.user, null);
  assert.equal(out.errorResponse?.status, 503);
  assert.equal(((await out.errorResponse!.json()) as { code: string }).code, "server_error");

  // And the error auth-js makes of it is not one the app reads as a refusal.
  const q = authClient().auth.getUser("a.b.c");
  await sent(calls, 2);
  timers.tick(AUTH_DEADLINE_MS);
  const { error } = answered(await state(q), "getUser");
  assert.ok(error);
  assert.equal(isTokenRejected(error), false);
});

test("the rate limiter's client: a plan read that stalls is 'could not tell' at 8 s, sent with the caller's token", async (t) => {
  const timers = clock(t);
  const calls = stallTheNetwork(t);
  const req = new Request("http://localhost/api/x", { headers: { authorization: "Bearer caller.jwt.here" } });
  const p = callerPlan(req, "user-1");
  await sent(calls);
  assert.match(calls[0].url, /\/rest\/v1\/profiles\?/);
  assert.equal(calls[0].headers.get("authorization"), "Bearer caller.jwt.here", "the deadline replaced the caller's headers");
  timers.tick(SERVER_REST_READ_DEADLINE_MS - 1);
  assert.equal(await state(p), "pending");
  timers.tick(1);
  assert.equal(answered(await state(p), "callerPlan"), null, "null is 'the read failed'; 'free' would lock a subscriber out");
});

test("serverFetch looks fetch up when a request is sent, so a client kept for the process is not tied to the fetch of its first use", async (t) => {
  const mine = serverFetch(50);
  const calls = stallTheNetwork(t);
  const timers = clock(t);
  const p = mine(`${BASE}/rest/v1/packs?select=id`);
  await sent(calls);
  timers.tick(49);
  assert.equal(await state(p), "pending");
  timers.tick(1);
  const s = await state(p);
  assert.ok(s !== "pending" && "err" in s && s.err instanceof SupabaseDeadlineError);
  assert.equal((s.err as SupabaseDeadlineError).ms, 50);
});

test("each of the three server clients is built with the deadline as its fetch", () => {
  const read = (rel: string) => withoutComments(readFileSync(join(process.cwd(), rel), "utf8"));
  for (const rel of ["lib/supabase-admin.ts", "lib/auth-api.ts", "lib/rate-limit.ts"]) {
    const code = read(rel);
    const builds = [...code.matchAll(/createClient\(/g)];
    assert.equal(builds.length, 1, `${rel}: expected one createClient call`);
    const call = code.slice(builds[0].index, builds[0].index + 600);
    assert.match(call, /global:\s*\{[\s\S]{0,80}?\bfetch:\s*serverFetch\(\)/, `${rel}: createClient has no deadline on its fetch`);
    assert.match(code, /import\s*\{\s*serverFetch\s*\}\s*from\s*"@\/lib\/supabase-deadline"/, rel);
  }
  // The rate limiter's client still carries the caller's token beside it.
  assert.match(read("lib/rate-limit.ts"), /global:\s*\{\s*headers:\s*\{\s*Authorization:\s*`Bearer \$\{token\}`\s*\},\s*fetch:\s*serverFetch\(\)\s*\}/);
  // And serverFetch is withDeadline with the server's read budget, nothing else.
  assert.match(
    read("lib/supabase-deadline.ts"),
    /export function serverFetch\(read: number = SERVER_REST_READ_DEADLINE_MS\)[^{]*\{\s*return withDeadline\(\(input, init\) => fetch\(input, init\), \{ read \}\);/,
  );
});
