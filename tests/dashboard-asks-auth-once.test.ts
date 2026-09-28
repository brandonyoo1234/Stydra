/**
 * The dashboard's own load, `loadAll`, lifted out of app/dashboard/page.tsx
 * and run for real against a supabase-js client over a stub `fetch`, beside
 * the language provider's read of the same user.
 *
 * On main the dashboard asked the auth server itself (`supabase.auth.getUser()`)
 * while the provider, mounted in the same commit with the same token, asked
 * through `sharedGetUser` — two GET /auth/v1/user on a hard load of /dashboard,
 * and a third on a Home tap from /pack, whose page had just been told who the
 * reader is. w31's harness counted 2 and 1 extra on a Slow 4G phone.
 *
 * What this saves, said exactly: a hard load goes from 2 requests to 1. A Home
 * tap from /pack costs 0 only within SHARED_USER_KEEP_MS (10 s) of the pack
 * page's answer. A student taps Home after studying, which is nearly always
 * later, and then the dashboard asks once, exactly as main did (w31's reviewer
 * measured 1 on main and 1 here at a 12 s dwell). That is kept on purpose:
 * `getUser` is the one read that notices a session revoked on the server, so a
 * kept answer must not stand in for it past the window.
 *
 * And what the dashboard does with the answer must not move: a missing
 * session ends the load with no message (the layout's redirect handles it), an
 * auth server that answers with a failure says "loadFailed", and neither kind
 * of failure is kept, so Try again really asks again.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";

import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { sharedGetUser, SHARED_USER_KEEP_MS } from "../lib/shared-user";
import { readProfile } from "../lib/profile";
import { isSessionOutage } from "../lib/supabase-errors";
import { readStudyPacks } from "../lib/study-packs";
import { fetchAllRows } from "../lib/paged";
import { coerceStoredPacks } from "../lib/pack-shape";
import { toEase } from "../lib/spaced-repetition";
import { dayKey, streakFromDays } from "../lib/dates";
import { getReviewedToday, claimMilestoneOnce, STREAK_MILESTONES } from "../lib/daily";

const HOST = "https://dash-once.supabase.co";
const AUTH_KEY = "dash-once-auth-key";
const USER = {
  id: "dddddddd-0000-4000-8000-00000000000d", aud: "authenticated", role: "authenticated",
  email: "ada@example.com", app_metadata: {}, user_metadata: {}, created_at: "2025-01-02T00:00:00Z",
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

function memoryStorage(seed: Record<string, string> = {}) {
  const held = new Map(Object.entries(seed));
  return {
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => { held.set(k, v); },
    removeItem: (k: string) => { held.delete(k); },
  };
}

/** What GET /auth/v1/user answers: the reader, a revoked session, or a token the server rejects. */
type UserReply = "ok" | "session_not_found" | "bad_jwt";

function world({ signedIn = true, reply = "ok" as UserReply } = {}) {
  const sent: { method: string; path: string }[] = [];
  const state = { reply };
  const fetchStub = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    sent.push({ method: (init?.method ?? "GET").toUpperCase(), path: url.pathname });
    await sleep(10);
    if (url.pathname === "/auth/v1/user") {
      if (state.reply === "session_not_found") {
        return json(403, { code: 403, error_code: "session_not_found", msg: "Session from session_id claim in JWT does not exist" });
      }
      if (state.reply === "bad_jwt") {
        return json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
      }
      return json(200, USER);
    }
    if (url.pathname === "/rest/v1/profiles") return json(200, [{ user_id: USER.id, username: "ada", plan: "free" }]);
    return json(200, [], { "Content-Range": "*/0" });
  };
  const session = JSON.stringify({
    access_token: "header.payload.signature", refresh_token: "refresh", token_type: "bearer",
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER,
  });
  const client = createClient(HOST, "anon-key", {
    auth: {
      storage: memoryStorage(signedIn ? { [AUTH_KEY]: session } : {}),
      storageKey: AUTH_KEY, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false,
    },
    global: { fetch: fetchStub as unknown as typeof fetch },
  });
  const userRequests = () => sent.filter((r) => r.path === "/auth/v1/user").length;
  return { client, sent, state, userRequests };
}

/* ---------------------------------------------------------------- lifting */

const PAGE = withoutComments(src("app/dashboard/page.tsx"));

/** `async function loadAll() { ... }`, exactly as the dashboard's effect declares it. */
const LOAD_ALL = (() => {
  const at = PAGE.indexOf("async function loadAll()");
  assert.ok(at > 0, "the dashboard no longer has a loadAll");
  return `async function loadAll() ${block(PAGE, PAGE.indexOf("{", at))}`;
})();

const SETTERS = [
  "setLoadError", "setLoading", "setUserId", "setPacks", "setSharedPacks", "setPackTotal", "setQueueWhole",
  "setExamDates", "setCardProgress", "setStreak", "setFirstName", "setPlan", "setUserEmail",
  "setStudiedDates", "setReviewedToday", "setMilestone", "setConfetti",
];
const NAMES = [
  "alive", "supabase", "sharedGetUser", "isSessionOutage", "console", "readStudyPacks", "fetchAllRows",
  "readProfile", "coerceStoredPacks", "toEase", "streakFromDays", "dayKey", "getReviewedToday",
  "claimMilestoneOnce", "STREAK_MILESTONES", ...SETTERS,
];

const makeLoadAll = (() => {
  const js = ts.transpileModule(`exports.make = (${NAMES.join(", ")}) => ${LOAD_ALL};`, {
    fileName: "dashboard-load-all.tsx",
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", "loadAll didn't compile");
  return exported.make as (...v: unknown[]) => () => Promise<void>;
})();

/** One run of the dashboard's load over `client`, recording every setter it calls. */
async function dashboard(client: unknown, clock: () => number = Date.now) {
  const set: Record<string, unknown[]> = {};
  const errors: unknown[][] = [];
  const values: Record<string, unknown> = {
    alive: true, supabase: client,
    sharedGetUser: (c: Parameters<typeof sharedGetUser>[0]) => sharedGetUser(c, clock),
    isSessionOutage, readStudyPacks, fetchAllRows, readProfile, coerceStoredPacks, toEase,
    streakFromDays, dayKey, getReviewedToday, claimMilestoneOnce, STREAK_MILESTONES,
    console: { error: (...a: unknown[]) => { errors.push(a); } },
  };
  for (const s of SETTERS) values[s] = (v: unknown) => { (set[s] ??= []).push(v); };
  for (const n of NAMES) assert.ok(n in values, `nothing supplied for ${n}`);
  await makeLoadAll(...NAMES.map((n) => values[n]))();
  const crashed = errors.flat().find((e) => e instanceof ReferenceError || e instanceof TypeError);
  assert.equal(crashed, undefined, `the lifted loadAll threw: ${String(crashed)}`);
  return { set, errors, last: (s: string) => set[s]?.at(-1) };
}

/* ------------------------------------------------------------ the tests */

test("a hard load of the dashboard asks the auth server once, with the language provider asking beside it", async () => {
  const w = world();
  // The provider's profile sync, which mounts in the same commit as the page.
  const provider = sharedGetUser(w.client);
  const d = await dashboard(w.client);
  await provider;
  assert.equal(w.userRequests(), 1, "the dashboard sent its own GET /auth/v1/user beside the provider's");
  assert.equal(d.last("setUserId"), USER.id);
  assert.equal(d.last("setFirstName"), "Ada");
  assert.equal(d.last("setLoadError"), undefined);
  assert.equal(d.last("setLoading"), false);
});

test("Home from a pack within SHARED_USER_KEEP_MS of the pack's answer asks nobody", async () => {
  const w = world();
  let t = 1_000_000;
  const clock = () => t;
  await sharedGetUser(w.client, clock); // the pack page, on its own load
  t += 3_000; // three seconds on the pack, then Home
  assert.ok(t - 1_000_000 < SHARED_USER_KEEP_MS, "this case is inside the keep window only while it is longer than 3 s");
  const d = await dashboard(w.client, clock);
  assert.equal(w.userRequests(), 1, "the dashboard asked again for a reader the pack page had answered 3 s before");
  assert.equal(d.last("setUserId"), USER.id);
});

test("Home from a pack after studying asks the auth server once, as main did, and sees a session revoked meanwhile", async () => {
  const w = world();
  let t = 1_000_000;
  const clock = () => t;
  await sharedGetUser(w.client, clock); // the pack page, on its own load
  t += 12_000; // the reviewer's dwell: a few cards studied, then Home
  const d = await dashboard(w.client, clock);
  assert.equal(w.userRequests(), 2, "past the keep window the dashboard must check the session itself, once");
  assert.equal(d.last("setUserId"), USER.id);

  // Signed out on another device while this student studied: the pack page's
  // answer named them, the server no longer does, and the dashboard must hear
  // the server rather than the old answer.
  // Straight back into a pack: handed the dashboard's answer, no request.
  await sharedGetUser(w.client, clock);
  assert.equal(w.userRequests(), 2);
  w.state.reply = "session_not_found";
  t += 12_000;
  const rest = () => w.sent.filter((r) => r.path.startsWith("/rest/")).length;
  const readsBefore = rest();
  const revoked = await dashboard(w.client, clock);
  assert.equal(w.userRequests(), 3, "the dashboard took a 12 s old answer over the server's");
  assert.equal(revoked.last("setUserId"), undefined, "a session revoked on the server still loaded the dashboard");
  assert.equal(revoked.last("setLoadError"), undefined);
  assert.equal(revoked.last("setLoading"), false);
  assert.equal(rest(), readsBefore, "a revoked session read the database");
});

test("with no session the load ends quietly, for the layout's redirect to handle", async () => {
  const w = world({ signedIn: false });
  const d = await dashboard(w.client);
  assert.equal(d.last("setLoadError"), undefined, "a signed-out visitor was told the dashboard failed");
  assert.equal(d.last("setLoading"), false, "the dashboard was left on its spinner");
  assert.equal(d.last("setUserId"), undefined);
  assert.ok(!w.sent.some((r) => r.path.startsWith("/rest/")), "a signed-out load read the database");
});

test("a revoked session reads as signed out, not as a failure", async () => {
  const w = world({ reply: "session_not_found" });
  const provider = sharedGetUser(w.client);
  const d = await dashboard(w.client);
  await provider;
  assert.equal(d.last("setLoadError"), undefined);
  assert.equal(d.last("setLoading"), false);
  assert.equal(d.last("setUserId"), undefined);
  assert.ok(!w.sent.some((r) => r.path.startsWith("/rest/")));
});

test("an auth server that answers with a failure says loadFailed, and Try again really asks again", async () => {
  const w = world({ reply: "bad_jwt" });
  const d = await dashboard(w.client);
  assert.equal(d.last("setLoadError"), "loadFailed");
  assert.equal(d.last("setLoading"), false);
  assert.equal(d.errors.length, 1, "the failure was not logged");
  assert.equal(w.userRequests(), 1);
  // The failure is not kept: the retry is a real request, and it can succeed.
  w.state.reply = "ok";
  const retry = await dashboard(w.client);
  assert.equal(w.userRequests(), 2, "Try again was handed the failure it had already shown");
  assert.equal(retry.last("setUserId"), USER.id);
  assert.equal(retry.last("setLoadError"), undefined);
});
