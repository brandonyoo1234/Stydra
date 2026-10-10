/**
 * Ratings held while the sign-in refresh was failing go out when it succeeds.
 *
 * `flushOutbox` leaves the box alone while the client would not be sending as
 * the student (tests/outbox-anon-guard.test.ts), and w50 made every write in
 * that state a kept one. What asked again was a mount and `online`. A student
 * whose token expired mid-review while the auth server was failing gets
 * neither when the refresh succeeds a minute later on the same screen: the
 * whole review sat in localStorage, and closing the tab left the ratings and
 * the study day on that device, with the reminder mail and every other device
 * reading the cards as due and the day as unstudied.
 *
 * `flushWhenSessionArrives` (lib/use-outbox-flush.ts) listens to the client's
 * auth events and asks for the same flush on TOKEN_REFRESHED and SIGNED_IN.
 *
 * Two clients here. A stand-in whose auth answers what the test tells it, for
 * which events ask and which do not; and the real supabase-js against a fetch
 * that answers in this process, because the reasons the flush is put off a
 * task (the SDK's auth lock) and the claim that listening costs no request
 * are facts about the SDK and not about a stand-in.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { fakeWriteClient, type Result } from "./fake-write-client";
import { flushOutbox, onFlushed, type FlushResult } from "../lib/outbox-flush";
import { pending, queueRating, queueStudyDay } from "../lib/rating-outbox";
import { keepSessionThroughServerErrors } from "../lib/refresh-fetch";
import { withDeadline } from "../lib/supabase-deadline";
import * as hook from "../lib/use-outbox-flush";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Listen = (client: SupabaseClient, userId: string, flush?: () => void) => () => void;
/** Read off the module so a tree without it fails each test by name, not the file at import. */
const flushWhenSessionArrives: Listen = (...args) => {
  const fn = (hook as { flushWhenSessionArrives?: Listen }).flushWhenSessionArrives;
  assert.equal(typeof fn, "function", "nothing listens for the session coming back: only a mount and `online` ask for a flush");
  return fn!(...args);
};

let n = 0;
const nextUser = () => `token-refresh-user-${++n}`;
const FOUND: Result = { data: [{ user_id: "x" }] };
/** Three ratings found and updated, then the day: looked for, not there, written. */
const DELIVERS: Result[] = [FOUND, FOUND, FOUND, { data: [] }, { data: null }];

function queueReview(userId: string) {
  queueRating({ userId, packId: 7, cardIndex: 0, ease: "easy", reviewCount: 3, nextReview: "2026-10-20" }, 100);
  queueRating({ userId, packId: 7, cardIndex: 1, ease: "hard", reviewCount: 0, nextReview: "2026-10-11" }, 200);
  queueRating({ userId, packId: 9, cardIndex: 4, ease: "medium", reviewCount: 1, nextReview: "2026-10-13" }, 300);
  queueStudyDay(userId, "2026-10-09");
}

type AuthCallback = (event: string, session: { user: { id: string } } | null) => void;

/**
 * A write stand-in with an `auth` the test drives: `session` is what
 * `getSession` answers, `emit` is supabase-js telling its subscribers.
 */
function standIn(answers: Result[] = DELIVERS) {
  const { client: writes, calls } = fakeWriteClient(answers);
  const state = { session: null as { user: { id: string } } | null, reads: 0, subscribed: 0, unsubscribed: 0 };
  const listeners = new Set<AuthCallback>();
  const auth = {
    getSession: async () => {
      state.reads++;
      return { data: { session: state.session }, error: null };
    },
    onAuthStateChange: (cb: AuthCallback) => {
      state.subscribed++;
      listeners.add(cb);
      return { data: { subscription: { unsubscribe: () => {
        state.unsubscribed++;
        listeners.delete(cb);
      } } } };
    },
  };
  const client = Object.assign(writes, { auth }) as unknown as SupabaseClient;
  const emit = (event: string, session: { user: { id: string } } | null) => {
    for (const cb of [...listeners]) cb(event, session);
  };
  return { client, calls, state, emit };
}

const as = (userId: string) => ({ user: { id: userId } });
/** Long enough for a `setTimeout(…, 0)` to have run. */
const aTask = () => new Promise<void>((resolve) => setTimeout(resolve, 5));
/** The next finished flush for this account, whoever started it. */
function nextFlush(userId: string): Promise<FlushResult> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error("no flush finished within 2 s: nothing asked for one"));
    }, 2000);
    const off = onFlushed((who, result) => {
      if (who !== userId) return;
      clearTimeout(timer);
      off();
      resolve(result);
    });
  });
}

test("a review kept while the refresh was failing is delivered when the token is refreshed, with no `online` and no remount", async () => {
  const userId = nextUser();
  queueReview(userId);
  const { client, calls, state, emit } = standIn();
  const off = flushWhenSessionArrives(client, userId);
  try {
    // The mount's flush: no usable session, so the box is left as it is.
    const held = await flushOutbox(client, userId);
    assert.deepEqual({ ratings: held.ratingsLeft, days: held.daysLeft }, { ratings: 3, days: 1 });
    assert.equal(calls.length, 0, "a flush with no session sent requests anyway");

    // A minute later the auth server answers. Nothing else happens on the screen.
    state.session = as(userId);
    const flushed = nextFlush(userId);
    emit("TOKEN_REFRESHED", as(userId));
    const result = await flushed;

    assert.deepEqual(result, { ratingsLeft: 0, daysLeft: 0, daysRecorded: ["2026-10-09"] });
    assert.deepEqual(pending(userId), { ratings: 0, days: 0 });
    const ratings = calls.filter((c) => c.table === "card_progress" && c.op === "update");
    assert.deepEqual(ratings.map((c) => c.payload.ease), ["easy", "hard", "medium"], "the three ratings, oldest first");
    const day = calls.find((c) => c.table === "study_sessions" && c.op === "insert");
    assert.deepEqual(day?.payload, { user_id: userId, studied_at: "2026-10-09" });
  } finally {
    off();
  }
});

test("a sign-in that is recovered or made on the screen asks too", async () => {
  const userId = nextUser();
  const { client, emit } = standIn();
  let asked = 0;
  const off = flushWhenSessionArrives(client, userId, () => void asked++);
  emit("SIGNED_IN", as(userId));
  await aTask();
  assert.equal(asked, 1);
  emit("TOKEN_REFRESHED", as(userId));
  await aTask();
  assert.equal(asked, 2);
  off();
});

test("an event that brings no session of this student's asks for nothing", async () => {
  const userId = nextUser();
  const { client, emit } = standIn();
  let asked = 0;
  const off = flushWhenSessionArrives(client, userId, () => void asked++);
  const quiet: [string, { user: { id: string } } | null][] = [
    ["SIGNED_OUT", null],
    // The mount's own flush has acted on whatever this one says.
    ["INITIAL_SESSION", as(userId)],
    ["INITIAL_SESSION", null],
    ["USER_UPDATED", as(userId)],
    ["PASSWORD_RECOVERY", as(userId)],
    ["MFA_CHALLENGE_VERIFIED", as(userId)],
    // The right event with nobody in it, and with somebody else in it.
    ["TOKEN_REFRESHED", null],
    ["SIGNED_IN", null],
    ["SIGNED_IN", as("somebody-else")],
    ["TOKEN_REFRESHED", as("somebody-else")],
  ];
  for (const [event, session] of quiet) {
    emit(event, session);
    await aTask();
    assert.equal(asked, 0, `${event} with ${session ? session.user.id : "no session"} asked for a flush`);
  }
  off();
});

test("another account signing in on this client does not send this account's box", async () => {
  const userId = nextUser();
  queueReview(userId);
  const { client, calls, state, emit } = standIn();
  const off = flushWhenSessionArrives(client, userId);
  state.session = as("somebody-else");
  emit("SIGNED_IN", as("somebody-else"));
  await aTask();
  await aTask();
  assert.deepEqual(calls, []);
  assert.equal(state.reads, 0, "a flush was started for a box the session is not for");
  assert.deepEqual(pending(userId), { ratings: 3, days: 1 });
  off();
});

test("the flush waits for the next task: supabase-js is holding its auth lock while it tells us", async () => {
  const userId = nextUser();
  const { client, emit } = standIn();
  let asked = 0;
  const off = flushWhenSessionArrives(client, userId, () => void asked++);
  emit("TOKEN_REFRESHED", as(userId));
  assert.equal(asked, 0, "flushed inside the callback, where getSession waits on the lock the caller holds");
  await Promise.resolve();
  assert.equal(asked, 0, "a microtask is still inside the SDK's notify");
  await aTask();
  assert.equal(asked, 1);
  off();
});

test("leaving the screen unsubscribes, calls off a flush not yet started, and hears nothing after", async () => {
  const userId = nextUser();
  const { client, state, emit } = standIn();
  let asked = 0;
  const off = flushWhenSessionArrives(client, userId, () => void asked++);
  assert.equal(state.subscribed, 1);
  emit("TOKEN_REFRESHED", as(userId));
  off();
  assert.equal(state.unsubscribed, 1, "the subscription outlived the screen");
  await aTask();
  assert.equal(asked, 0, "a flush started for a screen that had gone");
  emit("SIGNED_IN", as(userId));
  await aTask();
  assert.equal(asked, 0);
  off();
  assert.equal(state.unsubscribed, 1, "a second cleanup unsubscribed again");
});

test("an empty box costs one local read on a refresh: no session read, no request", async () => {
  const userId = nextUser();
  const { client, calls, state, emit } = standIn();
  const off = flushWhenSessionArrives(client, userId);
  state.session = as(userId);
  const flushed = nextFlush(userId);
  emit("TOKEN_REFRESHED", as(userId));
  assert.deepEqual(await flushed, { ratingsLeft: 0, daysLeft: 0, daysRecorded: [] });
  assert.equal(state.reads, 0);
  assert.deepEqual(calls, []);
  off();
});

test("a client with no auth, or one that cannot be listened to, is left alone without a throw", () => {
  const userId = nextUser();
  const bare = fakeWriteClient([]).client as unknown as SupabaseClient;
  assert.doesNotThrow(() => flushWhenSessionArrives(bare, userId)());
  const noListen = Object.assign(fakeWriteClient([]).client, { auth: { getSession: async () => ({ data: { session: null } }) } }) as unknown as SupabaseClient;
  assert.doesNotThrow(() => flushWhenSessionArrives(noListen, userId)());
  const throws = Object.assign(fakeWriteClient([]).client, { auth: { onAuthStateChange: () => {
    throw new Error("no storage");
  } } }) as unknown as SupabaseClient;
  assert.doesNotThrow(() => flushWhenSessionArrives(throws, userId)());
});

// ── The real supabase-js ─────────────────────────────────────────────────────

const KEY = "sb-db-auth-token";
const ANON = "anon-key";
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
after(() => {
  Date.now = realNow;
});

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function sessionFor(userId: string, expiresInS: number) {
  const exp = Math.floor(Date.now() / 1000) + expiresInS;
  return {
    access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: userId, role: "authenticated", exp })}.sig`,
    refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: exp,
    user: { id: userId, aud: "authenticated", role: "authenticated", email: "a@b.test", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" },
  };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * The real client over a stored session, a token endpoint that fails until
 * told otherwise, and a PostgREST that takes the student's writes. The SDK
 * retries a failed refresh for 30 s by its own clock, so each failure moves
 * `Date.now` past that (as tests/outbox-anon-guard.test.ts does).
 */
function world(userId: string, { expired = true }: { expired?: boolean } = {}) {
  const store = new Map<string, string>([[KEY, JSON.stringify(sessionFor(userId, expired ? -60 : 3600))]]);
  const state = { token: 503 as 503 | 200, refreshes: 0, authRequests: 0 };
  const sent: { method: string; path: string; anon: boolean }[] = [];
  const net = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    assert.ok(url.startsWith("http://db.invalid/"), `a request left for ${url}`);
    const method = init?.method ?? "GET";
    if (url.includes("/auth/v1/")) {
      state.authRequests++;
      if (!url.includes("/auth/v1/token")) return json({ msg: "not here" }, 404);
      state.refreshes++;
      if (state.token === 200) return json(sessionFor(userId, 3600));
      skew += 31_000;
      return json({ msg: "upstream" }, 503);
    }
    const anon = new Headers(init?.headers).get("authorization") === `Bearer ${ANON}`;
    sent.push({ method, path: new URL(url).pathname, anon });
    if (method === "GET") return json([]);
    return json([{ id: 1 }], method === "POST" ? 201 : 200);
  }) as typeof fetch;
  const client = createClient("http://db.invalid", ANON, {
    global: { fetch: withDeadline(keepSessionThroughServerErrors(net)) },
    auth: {
      storageKey: KEY, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
      storage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    },
  });
  return { client, sent, state, store };
}

test("with the real supabase-js: the refresh fails, the box is kept; the refresh succeeds and everything lands as the student, with nothing else asked", async () => {
  const userId = nextUser();
  queueReview(userId);
  const { client, sent, state } = world(userId);
  const off = flushWhenSessionArrives(client, userId);
  try {
    const held = await flushOutbox(client, userId);
    assert.deepEqual({ ratings: held.ratingsLeft, days: held.daysLeft }, { ratings: 3, days: 1 });
    assert.equal(sent.length, 0, "a flush with no usable session sent requests anyway");

    // The auth server is back, and the SDK's own refresh (its ticker, in a
    // browser) gets a session. The test asks for no flush of its own.
    state.token = 200;
    const flushed = nextFlush(userId);
    const { error } = await client.auth.refreshSession();
    assert.equal(error, null);
    const result = await flushed;

    assert.deepEqual(result, { ratingsLeft: 0, daysLeft: 0, daysRecorded: ["2026-10-09"] });
    const writes = sent.filter((s) => s.method !== "GET");
    assert.equal(writes.length, 4, "three ratings and one day");
    assert.ok(sent.every((s) => !s.anon), "a request of the flush went out as the anon role");
  } finally {
    off();
  }
});

test("with the real supabase-js: listening on a signed-in screen sends no request at all", async () => {
  const userId = nextUser();
  const { client, sent, state } = world(userId, { expired: false });
  const off = flushWhenSessionArrives(client, userId);
  await client.auth.getSession();
  await aTask();
  assert.equal(state.authRequests, 0, "subscribing cost an auth request");
  assert.deepEqual(sent, []);
  off();
});

test("with the real supabase-js: while the refresh is failing, listening adds no token request to the ones the flush already makes", async () => {
  const count = async (listen: boolean) => {
    const userId = nextUser();
    queueReview(userId);
    const { client, state } = world(userId);
    const off = listen ? flushWhenSessionArrives(client, userId) : () => {};
    await flushOutbox(client, userId);
    await aTask();
    off();
    return state.refreshes;
  };
  const without = await count(false);
  const withListener = await count(true);
  assert.equal(withListener, without, `the flush alone asked the token endpoint ${without} time(s); with the listener it was ${withListener}`);
});

// ── The hook ────────────────────────────────────────────────────────────────

test("the hook listens for as long as the screen is mounted, for the account it flushes", () => {
  const HOOK = withoutComments(src("lib/use-outbox-flush.ts"));
  const effect = HOOK.slice(HOOK.indexOf("if (!userId) return;"), HOOK.indexOf("}, [client, userId]);"));
  assert.match(effect, /const offSession = flushWhenSessionArrives\(client, userId\);/);
  assert.match(effect, /return \(\) => \{[^}]*offSession\(\);/);
  // The default flush is the one the mount and `online` use: single-flight, per account.
  assert.match(HOOK, /flush: \(\) => void = \(\) => void flushOutbox\(client, userId\)/);
});
