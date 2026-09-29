/**
 * The shell may send a student to /auth only on an answer.
 *
 * app/loading-wrapper.tsx sits above every page, and its gate replaces a
 * protected route with /auth when `auth` is a verified "out". Its session read
 * used to end in one `.catch` that settled "out" for any throw at all, and the
 * read's `.then` also held the plan read. So a plan read that threw (readProfile
 * reduces its rows, and a 200 whose body is not an array makes that throw) was
 * taken for a sign-out. /auth asked again, found the session, and sent the
 * student straight back. The shell had latched and did not ask again, so the
 * gate bounced again: 74 trips to /auth in 15 seconds on /dashboard, and 82 on
 * /onboarding, measured in a browser against a stubbed plan read.
 *
 * The same `.catch` had a second way in. When a session has expired, getSession
 * refreshes it, and a refresh the platform answers 502/503/504 is retried for
 * up to 30 seconds and then reported with the session still in storage. That
 * read as "out" too.
 *
 * lib/shell-session.ts is the read now, and it never rejects. This file holds
 * it to three answers:
 *
 *  - "in" and "out" come from an answer: a read with no error, or the auth
 *    server refusing the token;
 *  - the one failure that is an answer is the SDK deleting the stored session
 *    during the read, which it does when a refresh fails in a way it won't
 *    retry. A 400 or 401 is that. A 5xx or a 429 is not any more:
 *    lib/refresh-fetch.ts shows the SDK a 503 for one, which it retries;
 *  - everything else is null, and null moves nobody.
 *
 * The refusals and deletions below come from a real supabase-js client talking
 * to a local stand-in for GoTrue, so the errors are the ones the SDK produces.
 * The retried failures take the SDK about 25 seconds to give up on, so those
 * run against stubs shaped like what it returns (the browser run measured the
 * real one: 31 refresh calls, then a session still in storage).
 */
import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { authHintFromKeys, type AuthHint } from "../lib/auth-hint";
import { keepSessionThroughServerErrors } from "../lib/refresh-fetch";
import { readShellSession, sessionVerdict, type SessionReader } from "../lib/shell-session";

/* ------------------------------------------------------------ the verdict */

test("an answer decides, and a failure decides nothing unless the session went with it", () => {
  const signedIn = { hasUser: true, error: null };
  const noSession = { hasUser: false, error: null };
  const refused = { hasUser: false, error: { status: 400 } };
  const unauthorised = { hasUser: false, error: { status: 401 } };
  const unavailable = { hasUser: false, error: { status: 503 } };
  const noStatus = { hasUser: false, error: {} };

  // Answers, whatever storage did.
  for (const [b, a] of [["in", "in"], ["in", "out"], ["out", "out"], ["out", "in"]] as [AuthHint, AuthHint][]) {
    assert.equal(sessionVerdict(signedIn, b, a), "in", `a session is "in" (${b}→${a})`);
    assert.equal(sessionVerdict(noSession, b, a), "out", `no session and no error is "out" (${b}→${a})`);
    assert.equal(sessionVerdict(refused, b, a), "out", `a refused token is "out" (${b}→${a})`);
    assert.equal(sessionVerdict(unauthorised, b, a), "out", `a refused token is "out" (${b}→${a})`);
  }

  // Failures: null unless a stored session disappeared during the read.
  for (const failure of [unavailable, noStatus, null]) {
    const label = failure ? JSON.stringify(failure.error) : "a throw";
    assert.equal(sessionVerdict(failure, "in", "in"), null, `${label} with the session still stored is don't-know`);
    assert.equal(sessionVerdict(failure, "out", "out"), null,
      `${label} with nothing stored either side is don't-know: a memory store looks like this`);
    assert.equal(sessionVerdict(failure, "out", "in"), null, `${label} that stored a session is not a sign-out`);
    assert.equal(sessionVerdict(failure, "in", "out"), "out", `${label} that deleted the session ended it`);
  }
});

/* ---------------------------------------------------- the stand-in GoTrue */

type Refresh =
  | { status: 200 }
  | { status: number; body: "gotrue" | "html" };

let refresh: Refresh = { status: 200 };
/** Answers used, in order, before `refresh`: a failure that then clears. */
let refreshFirst: Refresh[] = [];
let tokenCalls = 0;
let server: Server;
let origin = "";

const USER = {
  id: "22222222-2222-4222-8222-222222222222",
  aud: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2020-01-01T00:00:00.000Z",
};

before(async () => {
  server = createServer((req, res) => {
    if (!req.url?.startsWith("/auth/v1/token")) {
      res.writeHead(404);
      return void res.end();
    }
    tokenCalls++;
    const r = refreshFirst.shift() ?? refresh;
    if (r.status === 200) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return void res.end(JSON.stringify({
        access_token: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIyMjIyIiwiZXhwIjo0MTAyNDQ0ODAwfQ.y",
        refresh_token: "rotated",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: 4102444800,
        user: USER,
      }));
    }
    res.writeHead(r.status, { "Content-Type": "application/json" });
    res.end("body" in r && r.body === "html"
      ? "<html><body>error</body></html>"
      : JSON.stringify({ code: r.status, error_code: "refresh_token_not_found", msg: "no" }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server.close());

/** The key shape lib/auth-hint looks for, so `stored` is the real predicate. */
const KEY = "sb-shellsession-auth-token";

function session(expired: boolean) {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIyMjIyIn0.x",
    refresh_token: "refresh-token",
    token_type: "bearer",
    expires_in: expired ? -3600 : 3600,
    expires_at: expired ? now - 3600 : now + 3600,
    user: USER,
  };
}

/**
 * A browser client and the storage it writes, which the hint reads.
 *
 * Built the way lib/supabase.ts builds the app's, with its fetch, unless
 * `sdkAlone` asks for supabase-js as it ships.
 */
function browser(stored: "none" | "valid" | "expired", { sdkAlone = false } = {}) {
  const store = new Map<string, string>();
  if (stored !== "none") store.set(KEY, JSON.stringify(session(stored === "expired")));
  const client: SupabaseClient = createClient(origin, "anon-key", {
    ...(sdkAlone ? {} : { global: { fetch: keepSessionThroughServerErrors() } }),
    auth: {
      storageKey: KEY,
      storage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return { client, store, hint: () => authHintFromKeys([...store.keys()]) };
}

/* ------------------------------------------------ a real supabase-js client */

test("a live session reads as in, and no session as out", async () => {
  const live = browser("valid");
  const a = await readShellSession(async () => live.client, live.hint);
  assert.equal(a.verdict, "in");
  assert.equal(a.user?.id, USER.id);
  assert.equal(a.client, live.client, "the caller listens on the client it was handed");

  const none = browser("none");
  const b = await readShellSession(async () => none.client, none.hint);
  assert.equal(b.verdict, "out", "a browser with no session is an answer, and the answer is out");
  assert.equal(b.user, null);
});

test("an expired session that refreshes reads as in", async () => {
  refresh = { status: 200 };
  const b = browser("expired");
  const r = await readShellSession(async () => b.client, b.hint);
  assert.equal(r.verdict, "in");
  assert.equal(r.user?.id, USER.id);
});

for (const [label, answer, status] of [
  ["refuses the refresh token (400)", { status: 400, body: "gotrue" }, 400],
  ["refuses it with a 401", { status: 401, body: "gotrue" }, 401],
] as const) {
  test(`an expired session whose auth server ${label} reads as out`, async (t) => {
    // supabase-js prints the refusal it is about to report; the report is what
    // this reads.
    t.mock.method(console, "error", () => {});
    refresh = answer;
    tokenCalls = 0;
    const b = browser("expired");
    const r = await readShellSession(async () => b.client, b.hint);
    assert.equal(tokenCalls, 1, "a failure the SDK won't retry is asked once");
    // The premise: supabase-js deleted the session itself before it reported.
    assert.equal(b.store.has(KEY), false, "the SDK kept a session it would not retry for");
    assert.equal(r.verdict, "out",
      "the session this browser held is gone, and there is nothing left to be signed in with");
    assert.equal(r.user, null);
    const { error } = await browser("expired").client.auth.getSession();
    assert.equal(error?.status, status, "the stand-in answered with something else");
    refresh = { status: 200 };
  });
}

/*
 * PREMISE CHANGED (w22). These two rows used to sit in the table above: a 500
 * on a refresh read as "out", because supabase-js deletes the session on any
 * refresh failure it won't retry and a 500 is one of those. But a 500 is the
 * server failing, not the server refusing the token, and in a browser it sent a
 * signed-in student to /auth with their session deleted. lib/refresh-fetch.ts
 * now shows the SDK a 503 for it, which it retries, so the student stays signed
 * in and the retry that works lets them back in.
 *
 * PREMISE CHANGED (w33): the 429 row went the same way. A rate limit is the
 * server declining the request, not the token, and it used to read as "out".
 */
for (const [label, answer] of [
  ["fails the refresh with a 500", { status: 500, body: "gotrue" }],
  ["answers the refresh with a proxy's HTML 500", { status: 500, body: "html" }],
  ["answers the refresh with a 501", { status: 501, body: "gotrue" }],
  ["rate-limits the refresh (429)", { status: 429, body: "gotrue" }],
] as const) {
  test(`an expired session whose auth server ${label} is retried, and reads as in when the retry works`, async (t) => {
    t.mock.method(console, "error", () => {});
    refresh = { status: 200 };
    refreshFirst = [answer];
    tokenCalls = 0;
    const b = browser("expired");
    const r = await readShellSession(async () => b.client, b.hint);
    assert.equal(tokenCalls, 2, "the SDK asked again after the failure");
    assert.equal(b.store.has(KEY), true, "the session is still stored");
    assert.equal(r.verdict, "in");
    assert.equal(r.user?.id, USER.id);
  });
}

test("the SDK on its own still deletes the session on a 500, which is why the app's fetch exists", async (t) => {
  t.mock.method(console, "error", () => {});
  refresh = { status: 200 };
  refreshFirst = [{ status: 500, body: "gotrue" }];
  tokenCalls = 0;
  const b = browser("expired", { sdkAlone: true });
  const r = await readShellSession(async () => b.client, b.hint);
  assert.equal(tokenCalls, 1, "supabase-js as it ships does not retry a 500");
  assert.equal(b.store.has(KEY), false, "and deletes the session before it reports");
  assert.equal(r.verdict, "out");
  refreshFirst = [];
});

/* ------------------------------------------- the failures the SDK retries */

/** A client whose getSession answers the way supabase-js does after it retried. */
function stub(answer: () => Promise<{ session: { user: { id: string } } | null; status?: number }>): SessionReader {
  return {
    auth: {
      async getSession() {
        const { session, status } = await answer();
        return {
          data: { session },
          error: status === undefined ? null : { status, name: "AuthRetryableFetchError" } as { status?: number },
        };
      },
    },
  };
}

test("a refresh the platform kept failing leaves the student where they are", async () => {
  // 502/503/504, or a dropped socket (no status at all): supabase-js retries
  // for up to 30 seconds and then reports the error with the session still
  // stored, so a hint that said "in" still says "in".
  for (const status of [502, 503, 504, 0]) {
    const client = stub(async () => ({ session: null, status }));
    const r = await readShellSession(async () => client, () => "in");
    assert.equal(r.verdict, null, `a ${status || "dropped socket"} refresh is not a sign-out`);
    assert.equal(r.user, null);
    assert.equal(r.client, client, "the caller still gets the client, to hear the retry that works");
    assert.ok(r.error, "and the reason, for the console");
  }
});

test("a read that throws, or an SDK that never arrives, is don't-know", async () => {
  const chunk = await readShellSession<SessionReader>(
    async () => { throw new TypeError("Failed to fetch dynamically imported module"); },
    () => "in",
  );
  assert.equal(chunk.verdict, null, "a chunk that didn't load says nothing about the session");
  assert.equal(chunk.client, null);
  assert.match(String(chunk.error), /dynamically imported/);

  const throwing = stub(async () => { throw new TypeError("rows.reduce is not a function"); });
  const read = await readShellSession(async () => throwing, () => "in");
  assert.equal(read.verdict, null, "a throw is not an answer");
  assert.equal(read.client, throwing);

  // The hint said "out" and the read threw. A guess plus a failure is still a
  // guess, and the gate waits for a verified "out".
  const cold = await readShellSession<SessionReader>(async () => { throw new Error("offline"); }, () => "out");
  assert.equal(cold.verdict, null);
});

test("a session kept in memory is read as the session it is", async () => {
  // When localStorage won't take a write, supabase-js keeps the session in
  // memory, and the hint says "out" before and after every read. A live
  // session is still "in"; a failure is still don't-know, not "out".
  const live = stub(async () => ({ session: { user: { id: USER.id } } }));
  assert.equal((await readShellSession(async () => live, () => "out")).verdict, "in");
  const failing = stub(async () => ({ session: null, status: 503 }));
  assert.equal((await readShellSession(async () => failing, () => "out")).verdict, null,
    "a token that was never in storage cannot be seen leaving it");
});

test("the read never rejects", async () => {
  // A rejection is what the shell's old `.catch` caught, and that `.catch` had
  // one thing to say.
  const cases: Array<() => Promise<SessionReader>> = [
    async () => { throw new Error("load"); },
    async () => stub(async () => { throw new Error("getSession"); }),
    async () => ({ auth: { getSession: () => { throw new Error("sync throw"); } } }) as unknown as SessionReader,
  ];
  for (const load of cases) {
    await assert.doesNotReject(readShellSession(load, () => "in"));
  }
});
