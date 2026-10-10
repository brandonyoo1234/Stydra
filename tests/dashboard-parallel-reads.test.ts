/**
 * The dashboard's five reads leave beside the session check, not after it.
 *
 * `loadAll` used to await GET /auth/v1/user and only then send the packs, the
 * exam dates, the ratings, the profile and the study days: one whole round
 * trip in a row before any data request left, on every open of /dashboard. The
 * reads need only the student's id, and the stored session has that without a
 * request, so they now start on it at once (lib/pack-load.ts `speculate`) and
 * are used only when `getUser()` names the same id.
 *
 * Run for real: the dashboard's own `loadAll`, lifted by
 * tests/dashboard-harness.ts, over a supabase-js client whose `fetch` is a
 * stub here. The stub holds the auth server's answer until the test lets it
 * go, which is how "before getUser resolved" is a fact and not a timing guess,
 * and it answers each table by the `user_id` asked for, so rows that belong to
 * another account can be told from this student's.
 *
 * What must not move: no stored id means no read before the answer, and a
 * session the server no longer honours, an outage, or another account's id in
 * storage never puts a speculated row on the screen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

import { dashboard } from "./dashboard-harness";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const HOST = "https://dash-parallel.supabase.co";
const AUTH_KEY = "sb-dashparallel-auth-token";
const mkUser = (id: string, email: string) => ({
  id, aud: "authenticated", role: "authenticated", email,
  app_metadata: {}, user_metadata: {}, created_at: "2025-01-02T00:00:00Z",
});
const ADA = mkUser("aaaaaaaa-0000-4000-8000-00000000000a", "ada@example.com");
const MALLORY = mkUser("bbbbbbbb-0000-4000-8000-00000000000b", "mallory@example.com");

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** The five things the dashboard reads, by the table each one asks. */
const TABLES = ["packs", "pack_members", "exam_dates", "card_progress", "profiles", "study_sessions"];

type Sent = { path: string; table: string | null; uid: string | null; n: number };

/**
 * A browser, its auth server and its database.
 *
 * `stored` is whose session the browser holds (or nobody's); `server` is what
 * GET /auth/v1/user answers, once `release()` lets it. `rest` is what the
 * database does: answer, or drop every read.
 */
function world({
  stored = ADA as typeof ADA | null,
  server = "ada" as "ada" | "revoked" | "outage",
  rest = "ok" as "ok" | "dropped",
} = {}) {
  const sent: Sent[] = [];
  let n = 0;
  let userAnsweredAt: number | null = null;
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });

  const fetchStub = async (input: RequestInfo | URL): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const table = url.pathname.startsWith("/rest/v1/") ? url.pathname.slice("/rest/v1/".length) : null;
    const uid = (url.searchParams.get("user_id") ?? "").replace(/^eq\./, "") || null;
    const at = ++n;
    sent.push({ path: url.pathname, table, uid, n: at });
    if (url.pathname === "/auth/v1/user") {
      await held;
      userAnsweredAt = ++n;
      if (server === "revoked") {
        return json(403, { code: 403, error_code: "session_not_found", msg: "Session from session_id claim in JWT does not exist" });
      }
      if (server === "outage") return json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
      return json(200, ADA);
    }
    await tick(5);
    if (table === null) return json(200, {});
    if (rest === "dropped") throw new TypeError("Failed to fetch");
    const whose = uid === MALLORY.id ? "mallory" : "ada";
    if (table === "profiles") return json(200, [{ user_id: uid, username: whose, plan: "free" }]);
    if (table === "packs") {
      return json(200, [{
        id: whose === "mallory" ? 666 : 1, title: `${whose}'s pack`, created_at: "2026-01-01T00:00:00Z",
        user_id: uid, flashcards: [{ question: "q", answer: "a" }],
      }], { "Content-Range": "0-0/*" });
    }
    return json(200, [], { "Content-Range": "*/0" });
  };

  const now = Math.floor(Date.now() / 1000);
  const seed = new Map<string, string>(stored ? [[AUTH_KEY, JSON.stringify({
    access_token: "header.payload.signature", refresh_token: "refresh", token_type: "bearer",
    expires_in: 3600, expires_at: now + 3600, user: stored,
  })]] : []);
  const storage = {
    getItem: (k: string) => seed.get(k) ?? null,
    setItem: (k: string, v: string) => { seed.set(k, v); },
    removeItem: (k: string) => { seed.delete(k); },
  };
  const real = createClient(HOST, "anon-key", {
    auth: { storage, storageKey: AUTH_KEY, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false },
    global: { fetch: fetchStub as unknown as typeof fetch },
  });
  const reads = (uid?: string) => sent.filter((r) => r.table !== null && (uid === undefined || r.uid === uid));
  return { client: real, sent, reads, release, userAnsweredAt: () => userAnsweredAt };
}

/**
 * A client whose stored session cannot name anybody (storage that will not be
 * read, the case `speculate` treats as no stored id) while its auth server
 * still answers for Ada.
 */
function withoutStoredId(client: ReturnType<typeof world>["client"]) {
  return {
    from: client.from.bind(client),
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: () => client.auth.getUser(),
    },
  };
}

/** Runs until nothing new has been sent for a few turns of the loop. */
async function settle(w: { sent: Sent[] }) {
  for (let quiet = 0, last = -1; quiet < 6;) {
    await tick(10);
    if (w.sent.length === last) quiet += 1; else { quiet = 0; last = w.sent.length; }
  }
}

/* ------------------------------------------------------------ the tests */

test("with a stored session the five reads leave before the auth server has answered", async () => {
  const w = world();
  const run = dashboard(w.client);
  await settle(w);

  assert.equal(w.userAnsweredAt(), null, "this case needs the auth server still held");
  assert.equal(w.sent.filter((r) => r.path === "/auth/v1/user").length, 1);
  const early = w.reads(ADA.id);
  for (const table of ["packs", "pack_members", "exam_dates", "card_progress", "profiles", "study_sessions"]) {
    assert.ok(early.some((r) => r.table === table),
      `the ${table} read waited for GET /auth/v1/user to come back before it left`);
  }
  const before = w.sent.length;

  w.release();
  const d = await run;
  assert.equal(w.sent.length, before, "the reads were sent a second time once the id was confirmed");
  assert.equal(d.last("setUserId"), ADA.id);
  assert.equal(d.last("setFirstName"), "Ada");
  assert.deepEqual((d.last("setPacks") as { id: number }[]).map((p) => p.id), [1]);
  assert.equal(d.last("setPackTotal"), 1);
  assert.equal(d.last("setPlan"), "free");
  // The loader's one verdict for a run that read everything.
  assert.equal(d.last("setLoadError"), null);
  assert.equal(d.last("setLoading"), false);
});

test("nothing read early is drawn until the auth server has named the same student", async () => {
  const w = world();
  const set: string[] = [];
  const run = dashboard(w.client).then((d) => { set.push(...Object.keys(d.set)); return d; });
  await settle(w);
  assert.ok(w.reads(ADA.id).length >= TABLES.length, "the reads did not start early");
  assert.deepEqual(set, [], "the load finished while the auth server was still held");
  w.release();
  const d = await run;
  assert.equal(d.last("setUserId"), ADA.id);
});

test("another account's id in storage: its rows are never used and the reads run again for the confirmed id", async () => {
  // The stored session says Mallory; the auth server says Ada.
  const w = world({ stored: MALLORY });
  const run = dashboard(w.client);
  await settle(w);
  assert.ok(w.reads(MALLORY.id).length > 0, "this case needs the early reads to have left for the stored id");
  assert.equal(w.reads(ADA.id).length, 0);

  w.release();
  const d = await run;
  const after = w.reads(ADA.id);
  for (const table of TABLES) {
    assert.ok(after.some((r) => r.table === table), `the ${table} read was not made again for the confirmed id`);
  }
  assert.ok(after.every((r) => r.n > (w.userAnsweredAt() ?? Infinity)),
    "a read for the confirmed id left before the auth server had confirmed it");
  assert.equal(d.last("setUserId"), ADA.id);
  assert.equal(d.last("setFirstName"), "Ada", "the greeting came from the stored account's profile");
  assert.deepEqual((d.last("setPacks") as { id: number }[]).map((p) => p.id), [1],
    "another account's pack reached the library");
  for (const [name, calls] of Object.entries(d.set)) {
    assert.ok(!JSON.stringify(calls).includes("mallory"), `${name} was handed the stored account's rows`);
  }
  assert.equal(d.last("setLoadError"), null);
  assert.equal(d.last("setLoading"), false);
});

test("with no stored id the reads start only after the auth server has answered", async () => {
  const w = world();
  const run = dashboard(withoutStoredId(w.client));
  await settle(w);
  assert.equal(w.reads().length, 0, "a read left with no stored id to key it on");

  w.release();
  const d = await run;
  const after = w.reads(ADA.id);
  for (const table of TABLES) assert.ok(after.some((r) => r.table === table), `no ${table} read after the answer`);
  assert.ok(after.every((r) => r.n > (w.userAnsweredAt() ?? Infinity)));
  assert.equal(d.last("setUserId"), ADA.id);
  assert.equal(d.last("setFirstName"), "Ada");
  assert.equal(d.last("setLoading"), false);
});

test("a signed-out browser reads nothing", async () => {
  const w = world({ stored: null });
  w.release();
  const d = await dashboard(w.client);
  await settle(w);
  assert.equal(w.reads().length, 0, "a signed-out load read the database");
  assert.equal(d.last("setUserId"), undefined);
  assert.equal(d.last("setLoadError"), undefined);
  assert.equal(d.last("setLoading"), false);
});

for (const [server, loadError] of [["revoked", undefined], ["outage", "loadFailed"]] as const) {
  test(`a stored session the server answers "${server}" for draws none of the rows read early`, async () => {
    const w = world({ server });
    const run = dashboard(w.client);
    await settle(w);
    assert.ok(w.reads(ADA.id).length > 0, "this case needs the early reads to have left");
    const before = w.sent.length;
    w.release();
    const d = await run;
    await settle(w);
    assert.equal(w.sent.length, before, "the load went on reading after the server refused the session");
    for (const setter of ["setUserId", "setPacks", "setSharedPacks", "setPackTotal", "setExamDates",
      "setCardProgress", "setStreak", "setFirstName", "setPlan", "setUserEmail", "setStudiedDates"]) {
      assert.equal(d.set[setter], undefined, `${setter} was called for a session the server refused`);
    }
    assert.equal(d.last("setLoadError"), loadError);
    assert.equal(d.last("setLoading"), false);
  });
}

test("early reads that fail and are never used do not surface as unhandled rejections", async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown) => { unhandled.push(e); };
  process.on("unhandledRejection", onUnhandled);
  try {
    // Dropped reads behind a revoked session, and behind another account's id.
    for (const opts of [{ server: "revoked", rest: "dropped" }, { stored: MALLORY, rest: "dropped" }] as const) {
      const w = world(opts);
      const run = dashboard(w.client);
      await settle(w);
      assert.ok(w.reads().length > 0, "this case needs the early reads to have left");
      w.release();
      const d = await run;
      await settle(w);
      assert.equal(d.last("setLoading"), false);
    }
    // And reads that reject outright, which a dropped request does not do:
    // supabase-js answers that in `error`. A client that throws does.
    const w = world({ server: "revoked" });
    let asked = 0;
    const run = dashboard({
      auth: w.client.auth,
      from: () => { asked += 1; throw new Error("the client is gone"); },
    });
    await settle(w);
    assert.ok(asked > 0, "this case needs the early reads to have started");
    w.release();
    const d = await run;
    assert.equal(d.last("setLoadError"), undefined, "a read nobody was waiting on reached the error banner");
    assert.equal(d.last("setLoading"), false);
    await tick(20);
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("reads the student is waiting on still fail out loud when the database drops them", async () => {
  const w = world({ rest: "dropped" });
  w.release();
  const d = await dashboard(w.client);
  assert.equal(d.last("setUserId"), ADA.id);
  assert.ok(d.last("setLoadError") === "loadFailed" || d.last("setLoadError") === "loadIncomplete",
    "reads that never landed drew the dashboard as if they had");
  assert.equal(d.last("setLoading"), false);
});

test("the page starts the reads through speculate on the stored id, ahead of the session check", () => {
  const page = withoutComments(src("app/dashboard/page.tsx"));
  const at = page.indexOf("async function loadAll()");
  const body = page.slice(at, page.indexOf("loadAll().catch", at));
  const started = body.indexOf("speculate(storedUserId(supabase),");
  const asked = body.indexOf("await sharedGetUser(supabase)");
  assert.ok(started > 0, "loadAll no longer starts its reads on the stored session's id");
  assert.ok(asked > started, "the session check is awaited before the reads are started");
  assert.equal(body.split("supabase.auth.getUser(").length, 1, "the dashboard asks the auth server itself again");
});
