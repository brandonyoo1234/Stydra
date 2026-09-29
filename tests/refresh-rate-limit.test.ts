/**
 * A refresh the auth server rate-limited is not a refresh it refused.
 *
 * A 429 says "not now", about the request, not about the token. supabase-js
 * does not know that: it retries only the statuses it calls infrastructure,
 * and for every other failed refresh it deletes the stored session before it
 * reports. So one 429 on the token refresh signed a student out — the shell
 * read the missing session as a sign-out and sent them to /auth with a
 * password to type, over a token the server never looked at.
 * lib/refresh-fetch.ts shows the SDK a 503 for it, as it does for a 500, and
 * the SDK retries.
 *
 * Run for real: a real supabase-js client, built with the app's fetch the way
 * lib/supabase.ts builds it, against a local stand-in for GoTrue that answers
 * the refresh the way the test says. Only the server is ours. The one case
 * that has to outlast the SDK's 30-second retry window moves the clock rather
 * than waiting for it: the SDK decides whether to try again from `Date.now()`,
 * so the stand-in advances a mocked `Date` by ten seconds on every answer and
 * the SDK gives up after three.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { keepSessionThroughServerErrors } from "../lib/refresh-fetch";

type Answer = { status: number; retryAfter?: string; code?: string };

/** Answers for the refresh, in order; once they run out, every refresh works. */
let answers: Answer[] = [];
let tokenCalls = 0;
/** Called as each refresh is answered, before the answer goes out. */
let onAnswer: () => void = () => {};
let server: Server;
let origin = "";

const USER = {
  id: "44444444-4444-4444-8444-444444444444",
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
    onAnswer();
    const a = answers.shift();
    if (!a) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return void res.end(JSON.stringify({
        access_token: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0NDQ0IiwiZXhwIjo0MTAyNDQ0ODAwfQ.y",
        refresh_token: "rotated",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: 4102444800,
        user: USER,
      }));
    }
    res.writeHead(a.status, {
      "Content-Type": "application/json",
      ...(a.retryAfter === undefined ? {} : { "Retry-After": a.retryAfter }),
    });
    res.end(JSON.stringify(a.status === 429
      ? { code: 429, error_code: a.code ?? "over_request_rate_limit", msg: "Request rate limit reached" }
      : { code: a.status, error_code: a.code ?? "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server.close());

const KEY = "sb-ratelimit-auth-token";

/** A browser holding an expired session, and the client lib/supabase.ts would build over it. */
function browser() {
  const now = Math.floor(Date.now() / 1000);
  const store = new Map<string, string>([[KEY, JSON.stringify({
    access_token: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0NDQ0In0.x",
    refresh_token: "refresh-token",
    token_type: "bearer",
    expires_in: -3600,
    expires_at: now - 3600,
    user: USER,
  })]]);
  const client: SupabaseClient = createClient(origin, "anon-key", {
    global: { fetch: keepSessionThroughServerErrors() },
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
  return { client, store };
}

function reset(list: Answer[]): void {
  answers = list;
  tokenCalls = 0;
  onAnswer = () => {};
}

for (const [label, first] of [
  ["a 429", { status: 429 }],
  ["a 429 with Retry-After", { status: 429, retryAfter: "2" }],
] as const) {
  test(`${label} on the refresh keeps the student signed in, and the retry lets them back in`, async (t) => {
    t.mock.method(console, "error", () => {});
    reset([first]);
    const b = browser();
    const { data, error } = await b.client.auth.getSession();
    assert.equal(tokenCalls, 2, "the SDK did not ask again after the 429");
    assert.equal(error, null);
    assert.equal(data.session?.user.id, USER.id, "the retry's session is not the one the student got");
    assert.equal(JSON.parse(b.store.get(KEY) ?? "{}").refresh_token, "rotated", "the stored session is not the refreshed one");
  });
}

test("a refresh rate-limited for longer than the SDK retries leaves the session stored, and the next refresh tries again", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  // Every answer is a 429 and costs ten seconds of the SDK's thirty.
  reset(Array.from({ length: 10 }, () => ({ status: 429, retryAfter: "60" })));
  onAnswer = () => t.mock.timers.tick(10_000);
  const b = browser();

  const first = await b.client.auth.getSession();
  assert.equal(tokenCalls, 3, "the SDK stopped retrying somewhere other than the end of its window");
  assert.equal(first.data.session, null);
  assert.equal(first.error?.name, "AuthRetryableFetchError", "the SDK was shown something it takes for a verdict");
  assert.equal(b.store.has(KEY), true, "a rate limit deleted the student's session");

  // The limit lifts. The next read refreshes the same stored token.
  answers = [];
  onAnswer = () => {};
  const next = await b.client.auth.getSession();
  assert.equal(tokenCalls, 4, "the next read did not try the refresh again");
  assert.equal(next.error, null);
  assert.equal(next.data.session?.user.id, USER.id);
});

for (const status of [400, 401]) {
  test(`a ${status} invalid_grant still signs the student out`, async (t) => {
    t.mock.method(console, "error", () => {});
    reset([{ status, code: "refresh_token_not_found" }]);
    const b = browser();
    const { data, error } = await b.client.auth.getSession();
    assert.equal(tokenCalls, 1, `a ${status} was retried: it is the server refusing the token, not failing`);
    assert.equal(data.session, null);
    assert.equal(error?.status, status);
    assert.equal(b.store.has(KEY), false, "the SDK kept a session the server refused");
  });
}
