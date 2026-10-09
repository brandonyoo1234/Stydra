/**
 * A refresh that is failing must not cost a student their queued ratings.
 *
 * supabase-js signs a request with the publishable key when it has no usable
 * session. lib/refresh-fetch.ts keeps the stored session through a 429 or a
 * 5xx from the token endpoint, so for as long as the auth server is failing a
 * student is signed in on the screen and the anon role on the wire. Row-level
 * security answers anon's UPDATE with no rows and anon's INSERT with 42501.
 * lib/outbox-flush.ts read both as the database's verdict on the student and
 * deleted the only copy of every queued rating and the queued study day.
 *
 * Two guards, each pinned here on its own so removing either one fails:
 *  - `flushOutbox` asks whose session the client holds before it sends, and
 *    leaves the box alone unless it is this student's;
 *  - `holdWritesSentAsAnon`, the outermost layer of the browser client's fetch,
 *    rejects a /rest/v1/ write carrying the publishable key as its bearer while
 *    a session is stored, in the shape every caller keeps for later.
 *
 * The client is the real supabase-js against a fetch that answers here: no
 * request leaves the process. The SDK retries a failed refresh for 30 s by its
 * own clock, so the token stub moves `Date.now` past that on each failure and
 * the scenario runs in milliseconds instead of minutes.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { sendCardRating, worthKeeping } from "../lib/card-progress";
import { flushOutbox } from "../lib/outbox-flush";
import { queueRating, queueStudyDay } from "../lib/rating-outbox";
import { ANON_INSERTS, HELD_WRITE_MESSAGE, holdWritesSentAsAnon, isAnonWrite, keepSessionThroughServerErrors, sessionStoredFor } from "../lib/refresh-fetch";
import { recordStudyDayAt } from "../lib/streak";
import { withDeadline } from "../lib/supabase-deadline";
import { withoutComments, withoutSqlComments } from "./strip-comments";

const KEY = "sb-db-auth-token";
const ANON = "anon-key";
const REST = "http://db.invalid/rest/v1";

const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
after(() => {
  Date.now = realNow;
});

let n = 0;
const nextUser = () => `anon-guard-user-${++n}`;

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function sessionFor(userId: string, expiresInS: number) {
  const exp = Math.floor(Date.now() / 1000) + expiresInS;
  return {
    access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: userId, role: "authenticated", exp })}.sig`,
    refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: exp,
    user: { id: userId, aud: "authenticated", role: "authenticated", email: "a@b.test", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" },
  };
}

type Sent = { method: string; path: string; anon: boolean };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * The real client, a stored session, a token endpoint that fails or works, and
 * a PostgREST that answers the anon role the way RLS does.
 *
 * `guarded` builds the fetch the way lib/supabase.ts does; without it the
 * fetch is what the app had before, so the flush's own check is tested alone.
 */
function world(userId: string, { expired = true, guarded = false, refuse = false, stored = true }: { expired?: boolean; guarded?: boolean; refuse?: boolean; stored?: boolean } = {}) {
  const store = new Map<string, string>();
  if (stored) store.set(KEY, JSON.stringify(sessionFor(userId, expired ? -60 : 3600)));
  const sent: Sent[] = [];
  const state = { token: 503 as 503 | 200, refreshes: 0 };
  const net = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    assert.ok(url.startsWith("http://db.invalid/"), `a request left for ${url}`);
    const headers = new Headers(init?.headers);
    const method = init?.method ?? "GET";
    if (url.includes("/auth/v1/token")) {
      state.refreshes++;
      if (state.token === 200) return json(sessionFor(userId, 3600));
      skew += 31_000;
      return json({ msg: "upstream" }, 503);
    }
    const anon = headers.get("authorization") === `Bearer ${ANON}`;
    sent.push({ method, path: new URL(url).pathname, anon });
    if (method === "GET") return json([]);
    if (anon && method === "POST" && url.endsWith("/rest/v1/feedback")) return new Response(null, { status: 201 });
    if (anon || refuse) {
      if (method === "POST") return json({ code: "42501", message: "new row violates row-level security policy", details: null, hint: null }, anon ? 401 : 403);
      return json([]);
    }
    return json([{ id: 1 }], method === "POST" ? 201 : 200);
  }) as typeof fetch;
  const inner = withDeadline(keepSessionThroughServerErrors(net));
  const client = createClient("http://db.invalid", ANON, {
    global: { fetch: guarded ? holdWritesSentAsAnon(inner, () => store.has(KEY)) : inner },
    auth: {
      storageKey: KEY, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
      storage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    },
  });
  return { client, sent, store, state };
}

function queueThree(userId: string) {
  queueRating({ userId, packId: 7, cardIndex: 0, ease: "easy", reviewCount: 3, nextReview: "2026-10-20" }, 100);
  queueRating({ userId, packId: 7, cardIndex: 1, ease: "hard", reviewCount: 0, nextReview: "2026-10-11" }, 200);
  queueStudyDay(userId, "2026-10-09");
}

const writes = (sent: Sent[]) => sent.filter((s) => s.method !== "GET");

test("a flush while the token refresh is failing leaves both ratings and the day in the box, and sends nothing", async () => {
  const userId = nextUser();
  queueThree(userId);
  const { client, sent, store, state } = world(userId);
  const result = await flushOutbox(client, userId);
  assert.ok(store.has(KEY), "the student is still signed in");
  assert.deepEqual(
    { ratings: result.ratingsLeft, days: result.daysLeft }, { ratings: 2, days: 1 },
    `RLS refusing the anon key was read as the database refusing the student (sent: ${sent.map((s) => `${s.method} ${s.path} ${s.anon ? "ANON" : "user"}`).join(" | ")})`,
  );
  assert.equal(sent.length, 0, "a flush that is not the student's sent requests anyway");
  assert.deepEqual(result.daysRecorded, []);

  // The auth server recovers: the same box, the same client, everything lands.
  state.token = 200;
  const second = await flushOutbox(client, userId);
  assert.deepEqual({ ratings: second.ratingsLeft, days: second.daysLeft }, { ratings: 0, days: 0 });
  assert.deepEqual(second.daysRecorded, ["2026-10-09"]);
  assert.equal(writes(sent).length, 3, "two ratings and one day");
  assert.ok(sent.every((s) => !s.anon), "a request of the recovered flush went out as anon");
});

test("a flush for an account the client is not signed in as leaves that account's box alone", async () => {
  const userId = nextUser();
  queueThree(userId);
  const { client, sent } = world(nextUser(), { expired: false });
  const result = await flushOutbox(client, userId);
  assert.deepEqual({ ratings: result.ratingsLeft, days: result.daysLeft }, { ratings: 2, days: 1 });
  assert.deepEqual(sent, []);
});

test("a flush with no session stored at all leaves the box alone", async () => {
  const userId = nextUser();
  queueThree(userId);
  const { client, sent } = world(userId, { stored: false });
  const result = await flushOutbox(client, userId);
  assert.deepEqual({ ratings: result.ratingsLeft, days: result.daysLeft }, { ratings: 2, days: 1 });
  assert.deepEqual(sent, []);
});

/** `client`, with a session read of the test's choosing. */
function withSessionRead(client: SupabaseClient, getSession: () => Promise<unknown>): SupabaseClient {
  return { from: client.from.bind(client), auth: { getSession } } as unknown as SupabaseClient;
}

test("a session read that throws leaves the box alone", async () => {
  const userId = nextUser();
  queueThree(userId);
  const { client, sent } = world(userId, { expired: false });
  const result = await flushOutbox(withSessionRead(client, () => Promise.reject(new Error("storage is gone"))), userId);
  assert.deepEqual({ ratings: result.ratingsLeft, days: result.daysLeft }, { ratings: 2, days: 1 });
  assert.deepEqual(sent, []);
});

test("a session read that never answers ends the flush at its wait, with the box as it was", async () => {
  const userId = nextUser();
  queueThree(userId);
  const { client, sent } = world(userId, { expired: false });
  const started = realNow();
  const result = await flushOutbox(withSessionRead(client, () => new Promise(() => {})), userId, { sessionWaitMs: 40 });
  assert.ok(realNow() - started < 5_000, "the flush waited on the session past its deadline");
  assert.deepEqual({ ratings: result.ratingsLeft, days: result.daysLeft }, { ratings: 2, days: 1 });
  assert.deepEqual(sent, []);
});

test("the wait on the session read is no longer than a flush request could already take", async () => {
  const { SESSION_WAIT_MS } = await import("../lib/outbox-flush");
  const { REST_WRITE_DEADLINE_MS } = await import("../lib/supabase-deadline");
  assert.ok(SESSION_WAIT_MS > 0 && SESSION_WAIT_MS <= REST_WRITE_DEADLINE_MS);
});

test("a signed-in student's flush still delivers, and a real 42501 for their own token is still dropped", async () => {
  const userId = nextUser();
  queueThree(userId);
  const ok = world(userId, { expired: false, guarded: true });
  const landed = await flushOutbox(ok.client, userId);
  assert.deepEqual({ ratings: landed.ratingsLeft, days: landed.daysLeft }, { ratings: 0, days: 0 });
  assert.equal(writes(ok.sent).length, 3);
  assert.ok(ok.sent.every((s) => !s.anon));

  const other = nextUser();
  queueThree(other);
  const refused = world(other, { expired: false, guarded: true, refuse: true });
  const dropped = await flushOutbox(refused.client, other);
  assert.deepEqual({ ratings: dropped.ratingsLeft, days: dropped.daysLeft }, { ratings: 0, days: 0 }, "an answer about the student is a verdict, and is not kept");
  assert.deepEqual(dropped.daysRecorded, []);
  assert.ok(refused.sent.every((s) => !s.anon));
});

test("a live rating and a live study day during a failing refresh are held in a shape the callers keep, and never reach the database as anon", async () => {
  const userId = nextUser();
  const { client, sent, store } = world(userId, { guarded: true });
  const { error } = await sendCardRating(client, { userId, packId: 7, cardIndex: 0, ease: "easy", reviewCount: 3, nextReview: "2026-10-20" }, { sleep: () => Promise.resolve() });
  assert.ok(error, "a rating that was never written resolved as saved");
  assert.equal(error.code, "");
  assert.match(error.message, /write held/);
  assert.ok(worthKeeping(error), "the held write is not in the shape the outbox keeps");
  assert.deepEqual(await recordStudyDayAt(client, userId, "2026-10-09"), { recorded: false, retry: true });
  assert.deepEqual(writes(sent), [], "a write went out carrying the publishable key");
  assert.ok(store.has(KEY), "the student is still signed in");
});

test("without the guard the same live rating goes out as anon and reads as saved: what the guard is for", async () => {
  const userId = nextUser();
  const { client, sent } = world(userId, { guarded: false });
  await sendCardRating(client, { userId, packId: 7, cardIndex: 0, ease: "easy", reviewCount: 3, nextReview: "2026-10-20" }, { sleep: () => Promise.resolve() });
  assert.ok(writes(sent).length > 0 && writes(sent).every((s) => s.anon), "the SDK no longer falls back to the publishable key; the guard may be retired");
});

test("a visitor with no session stored writes as anon untouched", async () => {
  const { client, sent } = world(nextUser(), { stored: false, guarded: true });
  await client.from("funnel_events").insert({ name: "try_started" });
  assert.deepEqual(sent, [{ method: "POST", path: "/rest/v1/funnel_events", anon: true }]);
});

test("feedback sent while the refresh is failing still arrives, as the anon insert its policy takes", async () => {
  const userId = nextUser();
  const { client, sent, store } = world(userId, { guarded: true });
  const { error, status } = await client.from("feedback").insert({ user_id: null, email: null, type: "bug", message: "I can't stay signed in" });
  assert.equal(error, null, "the one support channel was held during the outage it would be used to report");
  assert.equal(status, 201);
  assert.deepEqual(sent, [{ method: "POST", path: "/rest/v1/feedback", anon: true }]);
  assert.ok(store.has(KEY), "the student is still signed in");
});

test("only the insert is let through on a table anon may insert into, and only that exact table", async () => {
  const held: [string, string][] = [
    ["PATCH", `${REST}/feedback?id=eq.1`], ["DELETE", `${REST}/feedback?id=eq.1`], ["PUT", `${REST}/feedback`],
    ["POST", `${REST}/feedback_votes`], ["POST", `${REST}/card_progress`], ["POST", `${REST}/study_sessions`], ["POST", `${REST}/rpc/feedback`],
  ];
  for (const [method, url] of held) {
    const { calls, inner } = recorder();
    await assert.rejects(() => holdWritesSentAsAnon(inner, () => true)(url, as(ANON, method)), TypeError, `${method} ${url}`);
    assert.deepEqual(calls, [], `${method} ${url} went out`);
  }
  for (const url of [`${REST}/feedback`, `${REST}/feedback?select=id`, `${REST}/feedback?columns=%22message%22`]) {
    const { calls, inner } = recorder();
    await holdWritesSentAsAnon(inner, () => true)(url, as(ANON, "POST"));
    assert.deepEqual(calls, [url]);
  }
});

test("the tables let through are exactly the ones a policy in db/ lets the anon role insert into", () => {
  const dir = join(process.cwd(), "db");
  const open = new Set<string>();
  let policies = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
    const sql = withoutSqlComments(readFileSync(join(dir, file), "utf8"));
    for (const [, table, body] of sql.matchAll(/create\s+policy\s+(?:"[^"]*"|\S+)\s+on\s+(?:public\.)?"?(\w+)"?([^;]*);/gi)) {
      policies++;
      const verb = /\bfor\s+(\w+)/i.exec(body)?.[1].toLowerCase() ?? "all";
      const roles = /\bto\s+([\w\s,]+?)\s*(?:using|with\s+check|$)/i.exec(body)?.[1].toLowerCase().split(/[\s,]+/) ?? [];
      if ((verb === "insert" || verb === "all") && (roles.includes("anon") || roles.includes("public"))) open.add(table);
    }
  }
  assert.ok(policies >= 5, `the scan read ${policies} policies out of db/: it is not reading the files`);
  assert.deepEqual([...ANON_INSERTS].sort(), [...open].sort());
});

/* The wrapper alone. */

function recorder() {
  const calls: string[] = [];
  const inner = (async (input: RequestInfo | URL) => {
    calls.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return new Response("[]");
  }) as typeof fetch;
  return { calls, inner };
}
const as = (bearer: string, method: string): RequestInit => ({ method, headers: { apikey: ANON, Authorization: `Bearer ${bearer}` } });

test("an anon-bearer write with a session stored rejects like a dropped connection, for every writing verb", async () => {
  for (const method of ["POST", "PATCH", "PUT", "DELETE", "patch"]) {
    const { calls, inner } = recorder();
    const guarded = holdWritesSentAsAnon(inner, () => true);
    await assert.rejects(() => guarded(`${REST}/card_progress?id=eq.1`, as(ANON, method)), (err: unknown) => {
      assert.ok(err instanceof TypeError, "fetch rejects a dropped connection with a TypeError");
      assert.equal(err.message, HELD_WRITE_MESSAGE);
      assert.ok(worthKeeping({ message: `${err.name}: ${err.message}`, code: "" }), "postgrest-js's wording of it is not kept");
      return true;
    });
    assert.deepEqual(calls, [], `${method} went out`);
  }
});

test("the same write passes with no session stored, with the student's own bearer, as a read, and outside /rest/v1/", async () => {
  const cases: [string, string, RequestInit, boolean][] = [
    ["no session stored", `${REST}/funnel_events`, as(ANON, "POST"), false],
    ["the student's bearer", `${REST}/card_progress`, as("eyJ.student.jwt", "PATCH"), true],
    ["a read", `${REST}/card_progress?select=*`, as(ANON, "GET"), true],
    ["a read with no method", `${REST}/card_progress?select=*`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } }, true],
    ["the auth server", "http://db.invalid/auth/v1/token?grant_type=refresh_token", as(ANON, "POST"), true],
    ["a function", "http://db.invalid/functions/v1/x", as(ANON, "POST"), true],
    ["no apikey to compare", `${REST}/card_progress`, { method: "POST", headers: { Authorization: `Bearer ${ANON}` } }, true],
  ];
  for (const [name, url, init, stored] of cases) {
    const { calls, inner } = recorder();
    await holdWritesSentAsAnon(inner, () => stored)(url, init);
    assert.deepEqual(calls, [url], name);
  }
});

test("the headers are read wherever fetch accepts them: a Headers object, pairs, or a Request", () => {
  assert.equal(isAnonWrite(`${REST}/x`, { method: "POST", headers: new Headers({ apikey: ANON, authorization: `Bearer ${ANON}` }) }), true);
  assert.equal(isAnonWrite(`${REST}/x`, { method: "POST", headers: [["apikey", ANON], ["Authorization", `Bearer ${ANON}`]] }), true);
  assert.equal(isAnonWrite(new Request(`${REST}/x`, as(ANON, "POST"))), true);
  assert.equal(isAnonWrite(new URL(`${REST}/x`), as(ANON, "POST")), true);
  assert.equal(isAnonWrite(new Request(`${REST}/x`, as("eyJ.student.jwt", "POST"))), false);
});

test("a stored session is the SDK's own key for that project, and nothing beside it", () => {
  const g = globalThis as { localStorage?: unknown };
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storageOf = (items: Record<string, string> | null) =>
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: items ?? new Proxy({}, { ownKeys: () => { throw new Error("SecurityError"); } }),
    });
  try {
    storageOf({ "sb-abcd-auth-token": "{}" });
    assert.equal(sessionStoredFor("https://abcd.supabase.co/rest/v1/card_progress"), true);
    assert.equal(sessionStoredFor("https://other.supabase.co/rest/v1/card_progress"), false);
    storageOf({ "sb-abcd-auth-token-code-verifier": "v" });
    assert.equal(sessionStoredFor("https://abcd.supabase.co/rest/v1/x"), false, "a password reset in progress is not a session");
    storageOf({});
    assert.equal(sessionStoredFor("https://abcd.supabase.co/rest/v1/x"), false);
    storageOf(null);
    assert.equal(sessionStoredFor("https://abcd.supabase.co/rest/v1/x"), false, "a storage that throws took the request down with it");
    assert.equal(sessionStoredFor("not a url"), false);
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", had);
    else delete g.localStorage;
  }
});

test("the key sessionStoredFor looks for is the one this supabase-js stores a session under", async () => {
  const store = new Map<string, string>();
  const client = createClient("http://abcd.invalid", ANON, {
    global: { fetch: (async () => json(sessionFor("u", 3600))) as typeof fetch },
    auth: {
      persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
      storage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    },
  });
  const made = sessionFor("u", 3600);
  await client.auth.setSession({ access_token: made.access_token, refresh_token: made.refresh_token });
  assert.deepEqual([...store.keys()].filter((k) => !k.endsWith("-user")), ["sb-abcd-auth-token"]);
});

test("the app's browser client holds anon writes outermost, around the deadline and the refresh fetch", () => {
  const code = withoutComments(readFileSync(join(process.cwd(), "lib/supabase.ts"), "utf8"));
  const call = /createClient\(([\s\S]*?)\);/.exec(code)?.[1] ?? "";
  assert.match(call, /global:\s*\{\s*fetch:\s*holdWritesSentAsAnon\(\s*withDeadline\(\s*keepSessionThroughServerErrors\(\)\s*\)\s*\)\s*\}/);
});
