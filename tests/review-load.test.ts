/**
 * /review's own load, lifted out of app/review/page.tsx and run for real
 * against a supabase-js client over a stub `fetch`.
 *
 * /review is where every push reminder, every calendar event and the
 * dashboard's Daily Review button land. Its load asked the auth server itself
 * (`supabase.auth.getUser()`) while the language provider, mounted in the same
 * commit with the same token, asked through `sharedGetUser`: two
 * GET /auth/v1/user on a hard load. And it awaited that answer before the
 * packs, the ratings or the exam dates left: one whole round trip in a row
 * before the first due card could be on its way.
 *
 * Now it does what the dashboard does (tests/dashboard-asks-auth-once.test.ts,
 * tests/dashboard-parallel-reads.test.ts): one shared user call, and the three
 * reads started beside it on the id the stored session holds
 * (lib/pack-load.ts `speculate`), used only once the server has named the same
 * id.
 *
 * The stub holds the auth server's answer until the test lets it go, which is
 * how "before getUser resolved" is a fact and not a timing guess. It answers
 * GET /auth/v1/user by the bearer token it is sent and each table by the
 * `user_id` asked for, so another account's rows can be told from this
 * student's, and a sign-in as somebody else is somebody else to the server.
 *
 * What must not move: signed out reads nothing and says nothing (the gate
 * redirects), an outage says "couldn't load" and not "all caught up", and a
 * row read early for anybody but the confirmed student never reaches the
 * queue.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";

import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { sharedGetUser, SHARED_USER_KEEP_MS } from "../lib/shared-user";
import { speculate, storedUserId } from "../lib/pack-load";
import { isSessionOutage } from "../lib/supabase-errors";
import { readStudyPacks } from "../lib/study-packs";
import { readExamDatesResult } from "../lib/exam-dates";
import { fetchAllRows } from "../lib/paged";
import { buildReviewQueue, sameCards, studyableCards, unseenBeyond, withRatedHere } from "../lib/review-queue";
import { localDateKey } from "../lib/dates";
import { dropRating, pending, queueRating, readOutbox, withQueuedRatings } from "../lib/rating-outbox";
import { scheduledElsewhereOf } from "../lib/finish-next-review";
import { reviewEmptyOf } from "../lib/review-empty";
import { toEase } from "../lib/spaced-repetition";
import { readPlan } from "../lib/profile";

const HOST = "https://review-load.supabase.co";
const AUTH_KEY = "sb-reviewload-auth-token";
const mkUser = (id: string, email: string) => ({
  id, aud: "authenticated", role: "authenticated", email,
  app_metadata: {}, user_metadata: {}, created_at: "2025-01-02T00:00:00Z",
});
const ADA = mkUser("aaaaaaaa-0000-4000-8000-00000000000a", "ada@example.com");
const MALLORY = mkUser("bbbbbbbb-0000-4000-8000-00000000000b", "mallory@example.com");
const TOKEN = { ada: "header.ada.signature", mallory: "header.mallory.signature" };

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** The tables /review reads: packs and memberships (readStudyPacks), ratings, exam dates. */
const TABLES = ["packs", "pack_members", "card_progress", "exam_dates"];

/**
 * `depth` is how many round trips in a row the request sits behind: 1 when
 * nothing had come back before it left, otherwise one more than the deepest
 * request that had. It is the waterfall a network panel draws, counted, and it
 * does not move with how busy the machine running the test is.
 */
type Sent = { method: string; path: string; table: string | null; uid: string | null; n: number; depth: number };

function bearer(input: RequestInfo | URL, init?: RequestInit): string {
  const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  return (h.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
}

/**
 * A browser, its auth server and its database.
 *
 * `stored` is whose session the browser holds (or nobody's) and `token` is the
 * access token in it. `server` is what GET /auth/v1/user answers: "token", the
 * user the bearer token names; or a session it no longer honours; or a token
 * it cannot verify. With `hold`, that answer waits for `release()`. `rest` is
 * what the database does: answer, or drop every read. `deck` is a pack of
 * that many cards with no rating on any of them, in place of the two-card
 * pack with one card due. `cleared` is that two-card pack after another
 * device has rated both: a row for each, neither due for years.
 */
function world({
  deck = 0,
  stored = ADA as typeof ADA | null,
  token = TOKEN.ada,
  server = "token" as "token" | "revoked" | "outage",
  rest = "ok" as "ok" | "dropped",
  hold = false,
  cleared = false,
} = {}) {
  const sent: Sent[] = [];
  const state = { server };
  let n = 0;
  let userAnsweredAt: number | null = null;
  let release: () => void = () => {};
  const held = hold ? new Promise<void>((r) => { release = r; }) : Promise.resolve();

  const session = (user: typeof ADA, access: string) => {
    const now = Math.floor(Date.now() / 1000);
    return {
      access_token: access, refresh_token: "refresh", token_type: "bearer",
      expires_in: 3600, expires_at: now + 3600, user,
    };
  };

  let deepestBack = 0;
  const answer = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const table = url.pathname.startsWith("/rest/v1/") ? url.pathname.slice("/rest/v1/".length) : null;
    const uid = (url.searchParams.get("user_id") ?? "").replace(/^eq\./, "") || null;
    const method = (init?.method ?? "GET").toUpperCase();
    sent.push({ method, path: url.pathname, table, uid, n: ++n, depth: deepestBack + 1 });
    if (url.pathname === "/auth/v1/user") {
      const who = bearer(input, init);
      await held;
      await tick(5);
      userAnsweredAt = ++n;
      if (state.server === "revoked") {
        return json(403, { code: 403, error_code: "session_not_found", msg: "Session from session_id claim in JWT does not exist" });
      }
      if (state.server === "outage") return json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
      return json(200, who === TOKEN.mallory ? MALLORY : ADA);
    }
    await tick(5);
    if (url.pathname === "/auth/v1/logout") return new Response(null, { status: 204 });
    if (url.pathname === "/auth/v1/token") return json(200, session(MALLORY, TOKEN.mallory));
    if (table === null) return json(200, {});
    if (rest === "dropped") throw new TypeError("Failed to fetch");
    const whose = uid === MALLORY.id ? "mallory" : "ada";
    const packId = whose === "mallory" ? 666 : 1;
    if (table === "packs") {
      return json(200, [{
        id: packId, title: `${whose}'s pack`, created_at: "2026-01-01T00:00:00Z",
        flashcards: deck > 0
          ? Array.from({ length: deck }, (_, i) => ({ question: `${whose} q${i + 1}`, answer: `${whose} a${i + 1}` }))
          : [
            { question: `${whose} q1`, answer: `${whose} a1` },
            { question: `${whose} q2`, answer: `${whose} a2` },
          ],
      }], { "Content-Range": "0-0/*" });
    }
    if (table === "card_progress") {
      if (deck > 0) return json(200, [], { "Content-Range": "*/0" });
      if (cleared) {
        return json(200, [0, 1].map((i) => ({ id: i + 1, pack_id: packId, card_index: i, review_count: 2, next_review: "2099-01-01" })),
          { "Content-Range": "0-1/*" });
      }
      return json(200, [{ id: 1, pack_id: packId, card_index: 0, review_count: 3, next_review: "2020-01-01" }],
        { "Content-Range": "0-0/*" });
    }
    if (table === "exam_dates") {
      return json(200, [{ id: 1, pack_id: packId, exam_date: "2099-06-01" }], { "Content-Range": "0-0/*" });
    }
    return json(200, [], { "Content-Range": "*/0" });
  };
  const fetchStub = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const mine = sent.length;
    try {
      return await answer(input, init);
    } finally {
      deepestBack = Math.max(deepestBack, sent[mine].depth);
    }
  };

  const seed = new Map<string, string>(stored ? [[AUTH_KEY, JSON.stringify(session(stored, token))]] : []);
  const storage = {
    getItem: (k: string) => seed.get(k) ?? null,
    setItem: (k: string, v: string) => { seed.set(k, v); },
    removeItem: (k: string) => { seed.delete(k); },
  };
  const client = createClient(HOST, "anon-key", {
    auth: { storage, storageKey: AUTH_KEY, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false },
    global: { fetch: fetchStub as unknown as typeof fetch },
  });
  const reads = (uid?: string) => sent.filter((r) => r.table !== null && (uid === undefined || r.uid === uid));
  const userRequests = () => sent.filter((r) => r.path === "/auth/v1/user").length;
  return { client, sent, state, reads, userRequests, release: () => release(), userAnsweredAt: () => userAnsweredAt };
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

/* ---------------------------------------------------------------- lifting */

const PAGE = withoutComments(src("app/review/page.tsx"));

/** `async function load() { ... }`, exactly as the page's effect declares it. */
const LOAD = (() => {
  const at = PAGE.indexOf("async function load()");
  assert.ok(at > 0, "/review no longer has a load");
  return `async function load() ${block(PAGE, PAGE.indexOf("{", at))}`;
})();

const SETTERS = ["setQueue", "setLoading", "setLoadFailed", "setUserId", "setExamDates", "setStudyPack", "setMoreNew", "setElsewhere", "setCaughtUp", "setDealKey", "setEmail", "setPlan"];
const NAMES = [
  "alive", "supabase", "MOCK_QUEUE", "sharedGetUser", "speculate", "storedUserId", "isSessionOutage", "console",
  "readStudyPacks", "fetchAllRows", "readExamDatesResult", "studyableCards", "buildReviewQueue", "localDateKey",
  // The count of new cards the queue held back, and the cards an earlier
  // session on this screen already dealt (none: every run here is a first load).
  "unseenBeyond", "withRatedHere", "ratedHere",
  // The ratings a review done offline has not sent yet, laid over the rows
  // before the deal (lib/rating-outbox.ts). The real box: with no window it
  // lives in the module's own memory, which is where the tests below put it.
  "readOutbox", "withQueuedRatings",
  // The rest of the schedule, for the finish to name its day over
  // (lib/finish-next-review.ts).
  "scheduledElsewhereOf",
  // What the caught-up screen says about the schedule, folded from the same
  // rows with their rating narrowed on the way in (lib/review-empty.ts).
  "reviewEmptyOf", "toEase",
  // A same-day return's run (the tests at the foot of this file): whether
  // this is one, the deal on screen for it to compare with, and whether a
  // card of that deal has been rated.
  "quietRun", "shown", "touched", "sameCards",
  // The exam dates under the deal on screen, which a quiet run falls back to
  // when its own exam read fails (tests/review-quiet-exam-dates.test.ts).
  "heldExams",
  // The plan, read beside the rest for the finish's one offer (lib/profile.ts).
  "readPlan",
  ...SETTERS,
];

const makeLoad = (() => {
  const js = ts.transpileModule(`exports.make = (${NAMES.join(", ")}) => ${LOAD};`, {
    fileName: "review-load.tsx",
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", "load didn't compile");
  return exported.make as (...v: unknown[]) => () => Promise<void>;
})();

type Queued = { packId: number; packTitle: string; question: string; cardIndex: number; isNew: boolean };

/**
 * One run of /review's load over `client`, recording every setter it calls.
 * A throw is caught the way the page's own `load().catch` catches it.
 *
 * `quiet` makes it the run a same-day return starts, over `shown` (the deal
 * on screen) and `touched` (the page's ref, raised by the first rating).
 */
async function review(
  client: unknown,
  clock: () => number = Date.now,
  { quiet = false, shown = [] as Queued[], touched = { current: false } } = {},
) {
  const set: Record<string, unknown[]> = {};
  const errors: unknown[][] = [];
  const values: Record<string, unknown> = {
    alive: true, supabase: client, MOCK_QUEUE: [],
    sharedGetUser: (c: Parameters<typeof sharedGetUser>[0]) => sharedGetUser(c, clock),
    speculate, storedUserId, isSessionOutage, readStudyPacks, fetchAllRows, readExamDatesResult, studyableCards,
    buildReviewQueue, localDateKey,
    unseenBeyond, withRatedHere, ratedHere: { current: [] },
    readOutbox, withQueuedRatings, scheduledElsewhereOf, reviewEmptyOf, toEase,
    quietRun: quiet, shown: { current: shown }, touched, sameCards, heldExams: { current: new Map() }, readPlan,
    console: { error: (...a: unknown[]) => { errors.push(a); } },
  };
  for (const s of SETTERS) values[s] = (v: unknown) => { (set[s] ??= []).push(v); };
  for (const name of NAMES) assert.ok(name in values, `nothing supplied for ${name}`);
  let threw: unknown;
  try {
    await makeLoad(...NAMES.map((name) => values[name]))();
  } catch (e) {
    threw = e;
    // `if (!alive || quietRun) return;` in the page's catch, which
    // tests/review-quiet-return.test.ts holds to the source.
    if (!quiet) {
      (set.setLoadFailed ??= []).push(true);
      (set.setLoading ??= []).push(false);
    }
  }
  assert.ok(!(threw instanceof ReferenceError), `the lifted load threw: ${String(threw)}`);
  const last = (s: string) => set[s]?.at(-1);
  const queue = () => (last("setQueue") as Queued[] | undefined) ?? [];
  return { set, errors, threw, last, queue, shown: values.shown as { current: Queued[] }, touched };
}

const ROW_SETTERS = ["setUserId", "setQueue", "setExamDates", "setStudyPack"];

/* ------------------------------------------------------------ the tests */

test("a hard load of /review asks the auth server once, with the language provider asking beside it", async () => {
  const w = world();
  // The provider's profile sync, which mounts in the same commit as the page.
  const provider = sharedGetUser(w.client);
  const r = await review(w.client);
  await provider;
  assert.equal(w.userRequests(), 1, "/review sent its own GET /auth/v1/user beside the provider's");
  assert.equal(r.last("setUserId"), ADA.id);
  assert.deepEqual(r.queue().map((c) => c.question), ["ada q1", "ada q2"]);
  assert.deepEqual(r.last("setStudyPack"), r.last("setStudyPack") && { ...(r.last("setStudyPack") as object), id: 1 });
  assert.equal((r.last("setExamDates") as Map<number, string>).get(1), "2099-06-01");
  assert.equal(r.last("setLoadFailed"), false);
  assert.equal(r.last("setLoading"), false);
});

test("with a stored session the packs, the ratings and the exam dates leave before the auth server has answered", async () => {
  const w = world({ hold: true });
  const run = review(w.client);
  await settle(w);

  assert.equal(w.userAnsweredAt(), null, "this case needs the auth server still held");
  assert.equal(w.userRequests(), 1);
  const early = w.reads(ADA.id);
  for (const table of TABLES) {
    assert.ok(early.some((x) => x.table === table),
      `the ${table} read waited for GET /auth/v1/user to come back before it left`);
  }
  const before = w.sent.length;

  w.release();
  const r = await run;
  assert.equal(w.sent.length, before, "the reads were sent a second time once the id was confirmed");
  assert.equal(r.last("setUserId"), ADA.id);
  assert.deepEqual(r.queue().map((c) => c.question), ["ada q1", "ada q2"]);
  assert.equal(r.last("setLoadFailed"), false);
  assert.equal(r.last("setLoading"), false);
});

/**
 * The size of what this change buys, as a count and not as a stopwatch reading.
 *
 * A cold /review was two round trips in a row before the queue could be built:
 * the session check, then the reads. With a stored session it is now one. That
 * one round trip is the whole saving, and how long it is belongs to the
 * network: measured with the old and the new build served side by side and
 * run in turn (4x CPU, fake Supabase), the session check to a pressable Show
 * answer came about 0.3 s sooner on Fast 4G (medians 760 ms -> 440 ms over six
 * pairs) and about 1.0-1.4 s sooner on Slow 4G (two pairs). An earlier figure
 * of 0.9 s on Fast 4G came from a before batch and an after batch run twenty
 * minutes apart on a machine under different load, and did not reproduce.
 *
 * So nothing here times anything. The claim that can be held is the depth.
 */
test("a cold /review with a stored session is one round trip deep; without one it is the two it always was", async () => {
  const deepest = (w: { sent: Sent[] }) => Math.max(...w.sent.map((x) => x.depth));
  const user = (w: { sent: Sent[] }) => w.sent.find((x) => x.path === "/auth/v1/user")!;

  const stored = world();
  const r = await review(stored.client);
  assert.deepEqual(r.queue().map((c) => c.question), ["ada q1", "ada q2"]);
  assert.equal(user(stored).depth, 1);
  for (const table of TABLES) {
    const read = stored.reads(ADA.id).find((x) => x.table === table);
    assert.ok(read, `no ${table} read`);
    assert.equal(read.depth, 1, `the ${table} read left behind another request's answer instead of beside the session check`);
  }
  assert.equal(deepest(stored), 1, "a cold /review with a stored session waits on more than one round trip in a row");

  // No stored id: nothing can be started early, and the load is as deep as it
  // was before: the reads one round trip behind the session check. The gap
  // between the two cases is the saving, and it is exactly one.
  const bare = world();
  const r2 = await review(withoutStoredId(bare.client));
  assert.equal(r2.queue().length, 2);
  assert.equal(user(bare).depth, 1);
  for (const read of bare.reads(ADA.id)) assert.equal(read.depth, 2, `the ${read.table} read left before the id was known`);
  assert.equal(deepest(bare) - deepest(stored), 1, "the stored session saves something other than one round trip");
});

test("nothing read early is drawn until the auth server has named the same student", async () => {
  const w = world({ hold: true });
  const set: string[] = [];
  const run = review(w.client).then((r) => { set.push(...Object.keys(r.set)); return r; });
  await settle(w);
  assert.ok(w.reads(ADA.id).length >= TABLES.length, "the reads did not start early");
  assert.deepEqual(set, [], "the load finished while the auth server was still held");
  w.release();
  const r = await run;
  assert.equal(r.last("setUserId"), ADA.id);
});

test("another account's id in storage: none of its cards are queued and the reads run again for the confirmed id", async () => {
  // The stored session says Mallory; the auth server says Ada.
  const w = world({ stored: MALLORY, hold: true });
  const run = review(w.client);
  await settle(w);
  assert.ok(w.reads(MALLORY.id).length > 0, "this case needs the early reads to have left for the stored id");
  assert.equal(w.reads(ADA.id).length, 0);

  w.release();
  const r = await run;
  const after = w.reads(ADA.id);
  for (const table of TABLES) {
    assert.ok(after.some((x) => x.table === table), `the ${table} read was not made again for the confirmed id`);
  }
  assert.ok(after.every((x) => x.n > (w.userAnsweredAt() ?? Infinity)),
    "a read for the confirmed id left before the auth server had confirmed it");
  assert.equal(r.last("setUserId"), ADA.id);
  assert.deepEqual(r.queue().map((c) => c.packId), [1, 1], "another account's cards reached the queue");
  assert.deepEqual([...(r.last("setExamDates") as Map<number, string>).keys()], [1]);
  for (const [name, calls] of Object.entries(r.set)) {
    const drawn = JSON.stringify(calls, (_k, v) => (v instanceof Map ? [...v] : v));
    assert.ok(!drawn.includes("mallory") && !drawn.includes("666"), `${name} was handed the stored account's rows`);
  }
  assert.equal(r.last("setLoadFailed"), false);
  assert.equal(r.last("setLoading"), false);
});

test("with no stored id the reads start only after the auth server has answered", async () => {
  const w = world({ hold: true });
  const run = review(withoutStoredId(w.client));
  await settle(w);
  assert.equal(w.reads().length, 0, "a read left with no stored id to key it on");

  w.release();
  const r = await run;
  const after = w.reads(ADA.id);
  for (const table of TABLES) assert.ok(after.some((x) => x.table === table), `no ${table} read after the answer`);
  assert.ok(after.every((x) => x.n > (w.userAnsweredAt() ?? Infinity)));
  assert.equal(r.last("setUserId"), ADA.id);
  assert.equal(r.queue().length, 2);
  assert.equal(r.last("setLoading"), false);
});

test("a signed-out browser reads nothing and is told nothing, for the gate's redirect to handle", async () => {
  const w = world({ stored: null });
  const r = await review(w.client);
  await settle(w);
  assert.equal(w.reads().length, 0, "a signed-out load read the database");
  for (const setter of ROW_SETTERS) assert.equal(r.set[setter], undefined, `${setter} was called signed out`);
  assert.equal(r.last("setLoadFailed"), undefined, "a signed-out visitor was told the review failed");
  assert.equal(r.last("setLoading"), false, "/review was left on its spinner");
});

for (const [server, failed] of [["revoked", undefined], ["outage", true]] as const) {
  test(`a stored session the server answers "${server}" for queues none of the cards read early`, async () => {
    const w = world({ server, hold: true });
    const run = review(w.client);
    await settle(w);
    assert.ok(w.reads(ADA.id).length > 0, "this case needs the early reads to have left");
    const before = w.sent.length;
    w.release();
    const r = await run;
    await settle(w);
    assert.equal(w.sent.length, before, "the load went on reading after the server refused the session");
    for (const setter of ROW_SETTERS) {
      assert.equal(r.set[setter], undefined, `${setter} was called for a session the server refused`);
    }
    assert.equal(r.last("setLoadFailed"), failed);
    assert.equal(r.last("setLoading"), false);
  });
}

test("an auth server that answers with a failure is not remembered: Try again really asks again", async () => {
  const w = world({ server: "outage" });
  const first = await review(w.client);
  assert.equal(first.last("setLoadFailed"), true);
  assert.equal(first.errors.length, 1, "the failure was not logged");
  assert.equal(w.userRequests(), 1);
  w.state.server = "token";
  const retry = await review(w.client);
  assert.equal(w.userRequests(), 2, "Try again was handed the failure it had already shown");
  assert.equal(retry.last("setUserId"), ADA.id);
  assert.equal(retry.last("setLoadFailed"), false);
  assert.equal(retry.queue().length, 2);
});

test("sign out, then sign in as somebody else inside the keep window: /review asks again and queues only their cards", async () => {
  const w = world();
  const t = 1_000_000;
  const clock = () => t; // no time passes at all: the tightest case for a kept answer
  assert.ok(SHARED_USER_KEEP_MS > 0);
  const ada = await review(w.client, clock);
  assert.equal(ada.last("setUserId"), ADA.id);
  assert.equal(w.userRequests(), 1);

  const out = await w.client.auth.signOut();
  assert.equal(out.error, null);
  const signedOut = await review(w.client, clock);
  for (const setter of ROW_SETTERS) {
    assert.equal(signedOut.set[setter], undefined, `${setter} was called after signing out, from the answer kept for Ada`);
  }
  assert.equal(signedOut.last("setLoading"), false);

  const readsBefore = w.reads(ADA.id).length;
  const signIn = await w.client.auth.signInWithPassword({ email: MALLORY.email, password: "not-a-real-password" });
  assert.equal(signIn.error, null);
  const asked = w.userRequests();
  const mallory = await review(w.client, clock);
  assert.equal(w.userRequests(), asked + 1, "the new session was answered from the last student's kept answer");
  assert.equal(mallory.last("setUserId"), MALLORY.id);
  assert.deepEqual(mallory.queue().map((c) => c.question), ["mallory q1", "mallory q2"]);
  assert.deepEqual([...(mallory.last("setExamDates") as Map<number, string>).keys()], [666]);
  assert.equal(w.reads(ADA.id).length, readsBefore, "a read went out for the student who signed out");
  for (const [name, calls] of Object.entries(mallory.set)) {
    const drawn = JSON.stringify(calls, (_k, v) => (v instanceof Map ? [...v] : v));
    assert.ok(!drawn.includes("ada q") && !drawn.includes(ADA.id), `${name} was handed the last student's rows`);
  }
});

test("early reads that fail and are never used do not surface as unhandled rejections", async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown) => { unhandled.push(e); };
  process.on("unhandledRejection", onUnhandled);
  try {
    for (const opts of [
      { server: "revoked", rest: "dropped", hold: true },
      { stored: MALLORY, rest: "dropped", hold: true },
    ] as const) {
      const w = world(opts);
      const run = review(w.client);
      await settle(w);
      assert.ok(w.reads().length > 0, "this case needs the early reads to have left");
      w.release();
      const r = await run;
      await settle(w);
      assert.equal(r.last("setLoading"), false);
    }
    // And reads that reject outright, which a dropped request does not do:
    // supabase-js answers that in `error`. A client that throws does.
    const w = world({ server: "revoked", hold: true });
    let asked = 0;
    const run = review({
      auth: w.client.auth,
      from: () => { asked += 1; throw new Error("the client is gone"); },
    });
    await settle(w);
    assert.ok(asked > 0, "this case needs the early reads to have started");
    w.release();
    const r = await run;
    assert.equal(r.threw, undefined, "a read nobody was waiting on reached the page's catch");
    assert.equal(r.last("setLoadFailed"), undefined, "a read nobody was waiting on reached the error banner");
    assert.equal(r.last("setLoading"), false);
    await tick(20);
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("reads the student is waiting on still fail out loud: dropped by the database, or a client that throws", async () => {
  const w = world({ rest: "dropped" });
  const r = await review(w.client);
  assert.equal(r.last("setUserId"), ADA.id);
  assert.equal(r.last("setLoadFailed"), true, "reads that never landed drew \"All caught up\" as if they had");
  assert.equal(r.last("setLoading"), false);

  // A throw inside the reads must still reach the page's `load().catch`, early
  // start or not: tests/loader-crash.test.ts is about that catch existing.
  const w2 = world();
  const crashed = await review({ auth: w2.client.auth, from: () => { throw new Error("the client is gone"); } });
  assert.ok(crashed.threw instanceof Error, "a throw in a read the student was waiting on was swallowed");
  assert.equal(crashed.last("setLoadFailed"), true);
});

test("the page starts its reads through speculate on the stored id, ahead of the one shared session check", () => {
  const at = PAGE.indexOf("async function load()");
  const body = PAGE.slice(at, PAGE.indexOf("load().catch", at));
  const started = body.indexOf("speculate(storedUserId(supabase),");
  const asked = body.indexOf("await sharedGetUser(supabase)");
  const used = body.indexOf("await reads(userData.user.id)");
  assert.ok(started > 0, "load no longer starts its reads on the stored session's id");
  assert.ok(asked > started, "the session check is awaited before the reads are started");
  assert.ok(used > asked, "the reads are consumed before the session check has named the student");
  assert.equal(PAGE.split("auth.getUser(").length, 1, "/review asks the auth server itself again");
  // No read is written straight into the load any more, where it could be
  // awaited on an id nobody confirmed: all three live inside the function
  // `speculate` is handed, and are reached only through `reads(confirmedId)`.
  const afterCheck = body.slice(asked);
  for (const read of ["readStudyPacks(", "fetchAllRows", "readExamDatesResult("]) {
    assert.ok(body.includes(read), `/review no longer calls ${read}`);
    assert.ok(!afterCheck.includes(read), `${read} is called after the session check, outside the speculated reads`);
  }
  // From where the reads start: the dev-only `?mock` preview above it sets a
  // queue of its own and returns, with no account and no read involved.
  for (const setter of ROW_SETTERS) {
    const first = body.indexOf(`${setter}(`, started);
    assert.ok(first > asked, `${setter} is called before the session check has answered`);
    if (setter !== "setUserId") assert.ok(first > used, `${setter} is called before the confirmed id's reads are in hand`);
  }
});

/* ------------------------------------------------- the deal and the outbox */

/** Queue a rating that is not due again for years, as a review done offline leaves it. */
const rateOffline = (userId: string, packId: number, cardIndex: number) =>
  queueRating({ userId, packId, cardIndex, ease: "medium", reviewCount: 1, nextReview: "2099-01-01" }, 1000 + cardIndex);
const emptyBox = (userId: string, packId: number, upTo: number) => {
  for (let i = 0; i < upTo; i++) dropRating(userId, packId, i);
  assert.deepEqual(pending(userId), { ratings: 0, days: 0 }, "a box left behind would leak into the next test");
};
const indices = (cards: Queued[]) => cards.map((c) => c.cardIndex).sort((a, b) => a - b);
const LAST_TEN = [20, 21, 22, 23, 24, 25, 26, 27, 28, 29];

test("twenty new cards rated offline are not dealt, and the ten behind them are", async () => {
  // A session introduces twenty new cards at most. The student rated a whole
  // session of them in a tunnel: nothing reached the table, so the table still
  // has no row for any card of this thirty-card pack. Dealt from the table
  // alone, the twenty came out again, the page's filter took all twenty away,
  // and "all caught up" stood over ten cards nobody had been shown.
  for (let i = 0; i < 20; i++) rateOffline(ADA.id, 1, i);
  try {
    const w = world({ deck: 30 });
    const r = await review(w.client);
    assert.deepEqual(indices(r.queue()), LAST_TEN,
      "the deal spent its twenty new cards on the ones the outbox has already answered");
    assert.ok(r.queue().every((c) => c.isNew));
    assert.equal(r.last("setMoreNew"), 0, "the summary would offer cards that are rated or already in this session");
    assert.equal(r.last("setLoadFailed"), false);
    assert.equal(w.sent.filter((x) => x.method !== "GET" && x.method !== "HEAD").length, 0, "the load wrote something");
  } finally {
    emptyBox(ADA.id, 1, 20);
  }
});

test("with nothing in the box the same pack deals its first twenty and holds ten back, on the same requests", async () => {
  const empty = world({ deck: 30 });
  const r = await review(empty.client);
  assert.equal(r.queue().length, 20);
  assert.equal(r.last("setMoreNew"), 10);

  for (let i = 0; i < 20; i++) rateOffline(ADA.id, 1, i);
  try {
    const seeded = world({ deck: 30 });
    await review(seeded.client);
    const shape = (w: { sent: Sent[] }) => w.sent.map((x) => `${x.method} ${x.path}`).sort();
    assert.deepEqual(shape(seeded), shape(empty), "reading the box cost a request");
  } finally {
    emptyBox(ADA.id, 1, 20);
  }
});

test("a rating a flush sent after the rows were asked for still counts at the deal", async () => {
  // The dashboard's flush can still be running when its link to /review is
  // pressed: it writes a rating and empties the entry after this screen asked
  // for its rows, and the rows it deals from are the ones from before the
  // write. The box as it stood when the reads left is what covers that card.
  // (What is held here is the auth server's answer, so the box is emptied
  // between the reads being started and the deal; that the first read of the
  // box sits before the requests and not after them is pinned on the source in
  // tests/outbox-arrival.test.ts.)
  for (let i = 0; i < 20; i++) rateOffline(ADA.id, 1, i);
  try {
    const w = world({ deck: 30, hold: true });
    const run = review(w.client);
    await settle(w);
    assert.ok(w.reads(ADA.id).some((x) => x.table === "card_progress"), "this case needs the rows already asked for");
    emptyBox(ADA.id, 1, 20);
    w.release();
    const r = await run;
    assert.deepEqual(indices(r.queue()), LAST_TEN,
      "a card whose rating landed after the read was started was dealt again from the older row");
  } finally {
    emptyBox(ADA.id, 1, 20);
  }
});

test("a rating queued after the rows were asked for counts too", async () => {
  // The other half of reading the box twice: an entry that was not there when
  // the reads left and is there when the deal is made.
  const w = world({ deck: 30, hold: true });
  try {
    const run = review(w.client);
    await settle(w);
    for (let i = 0; i < 20; i++) rateOffline(ADA.id, 1, i);
    w.release();
    const r = await run;
    assert.deepEqual(indices(r.queue()), LAST_TEN);
  } finally {
    emptyBox(ADA.id, 1, 20);
  }
});

test("another account's box on the same browser changes nothing about this deal", async () => {
  // Pack 1 is Ada's; these are entries under Mallory's key that happen to
  // name it, which is what a shared computer could hold.
  for (let i = 0; i < 20; i++) rateOffline(MALLORY.id, 1, i);
  try {
    const w = world({ deck: 30 });
    const r = await review(w.client);
    assert.deepEqual(indices(r.queue()), Array.from({ length: 20 }, (_, i) => i));
    assert.equal(r.last("setMoreNew"), 10);
  } finally {
    emptyBox(MALLORY.id, 1, 20);
  }
});

test("a due card rated offline is not dealt, and the never-seen card beside it still is", async () => {
  // The two-card pack: card 0 has a row that says due, card 1 has none.
  rateOffline(ADA.id, 1, 0);
  try {
    const r = await review(world().client);
    assert.deepEqual(r.queue().map((c) => c.question), ["ada q2"]);
  } finally {
    emptyBox(ADA.id, 1, 1);
  }
});

/* ----------------------------------------------- a same-day return, read quietly */

// A tab left for half a minute and come back to on the same day reads again.
// Until w54 that read was the first load over again: the spinner went up,
// the session was unmounted, and a student who had turned a card over and
// glanced at their notes came back to card 1 face down, their tap landing on
// nothing. Now the read happens under the session, and the session is only
// replaced when the read deals different cards.

/** What the two-card pack deals on a first load: the deal a return finds on screen. */
async function onScreen() {
  const first = await review(world().client);
  assert.deepEqual(first.queue().map((c) => c.question), ["ada q1", "ada q2"]);
  return first.queue();
}

/** The setters that would take the card off the screen or put a spinner over it. */
const SCREEN_SETTERS = ["setQueue", "setLoading", "setDealKey"];

test("a quiet read that deals the cards already on screen leaves the session and the spinner alone", async () => {
  const shown = await onScreen();
  const r = await review(world().client, Date.now, { quiet: true, shown });
  for (const s of SCREEN_SETTERS) {
    assert.equal(r.set[s], undefined, `${s} was called for a deal that changed nothing: ${JSON.stringify(r.set[s])}`);
  }
  assert.notEqual(r.last("setLoadFailed"), true);
  assert.equal(r.shown.current, shown, "the deal on screen was swapped for an equal one");
});

test("a quiet read that finds the queue cleared on another device replaces it, with a new session to hold it", async () => {
  const shown = await onScreen();
  const touched = { current: false };
  const r = await review(world({ cleared: true }).client, Date.now, { quiet: true, shown, touched });
  assert.deepEqual(r.set.setQueue, [[]], "the cards rated elsewhere are still being asked");
  assert.equal(r.set.setDealKey?.length, 1, "the queue changed under a session that was not replaced");
  const bump = r.set.setDealKey[0] as (k: number) => number;
  assert.equal(bump(4), 5);
  assert.deepEqual(r.shown.current, []);
  assert.equal(touched.current, false);
  assert.equal(r.set.setLoading, undefined, "a quiet read touched the spinner");
  // And what the caught-up screen says comes from the same read.
  assert.equal(r.set.setCaughtUp?.length, 1);
});

test("a first load never asks for a new session, whatever it deals", async () => {
  for (const opts of [{}, { cleared: true }, { deck: 30 }]) {
    const r = await review(world(opts).client);
    assert.equal(r.set.setDealKey, undefined);
    assert.equal(r.last("setLoading"), false);
    assert.equal(r.shown.current, r.queue(), "a first load did not remember what it dealt");
  }
});

test("a quiet read that fails changes nothing on the screen", async () => {
  const shown = await onScreen();
  // The database drops the reads; the session cannot be confirmed; the
  // client itself throws. None of them is the student's problem while a
  // working queue is in front of them.
  for (const opts of [{ rest: "dropped" }, { server: "revoked" }, { server: "outage" }] as const) {
    const w = world(opts);
    const r = await review(w.client, Date.now, { quiet: true, shown });
    assert.deepEqual(r.set, {}, `${JSON.stringify(opts)}: a quiet read that failed called ${Object.keys(r.set).join(", ")}`);
    assert.equal(r.shown.current, shown);
  }
  const w = world();
  const r = await review(
    { auth: w.client.auth, from: () => { throw new Error("the client is gone"); } },
    Date.now, { quiet: true, shown },
  );
  assert.deepEqual(r.set, {}, `a quiet read whose client threw called ${Object.keys(r.set).join(", ")}`);
});

test("the same failures on a first load are still said out loud", async () => {
  const r = await review(world({ rest: "dropped" }).client);
  assert.equal(r.last("setLoadFailed"), true);
  assert.equal(r.last("setLoading"), false);
});

test("a card rated while the quiet read was out keeps the session it was rated in", async () => {
  const shown = await onScreen();
  const touched = { current: false };
  // The rows that come back would deal something else entirely.
  const w = world({ cleared: true, hold: true });
  const run = review(w.client, Date.now, { quiet: true, shown, touched });
  await settle(w);
  touched.current = true;
  w.release();
  const r = await run;
  assert.deepEqual(r.set, {}, `a read that landed after a rating called ${Object.keys(r.set).join(", ")}`);
  assert.equal(touched.current, true, "the quiet read forgot the rating");
  assert.equal(r.shown.current, shown);
});

test("the same cards in another order are the same deal", async () => {
  const shown = await onScreen();
  const r = await review(world().client, Date.now, { quiet: true, shown: [...shown].reverse() });
  for (const s of SCREEN_SETTERS) assert.equal(r.set[s], undefined, `${s} was called for a reshuffle`);
});
