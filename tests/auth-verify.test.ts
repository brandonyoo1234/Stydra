/**
 * The gate on every authenticated route, and its two different "no".
 *
 * lib/auth-api.ts is what all 38 authenticated API routes run first. It hands
 * the caller's JWT to `supabase.auth.getUser(token)`, and that call reports two
 * unrelated things in one `error`: GoTrue looked at the token and refused it,
 * or we never reached GoTrue at all. Both used to leave as 401
 * `unauthenticated`, which lib/api-response.ts translates to "You've been
 * signed out. Sign in again to pick up where you left off." — told to a student
 * mid-generation because a connection dropped, about a session that is fine.
 *
 * Both branches still return without a user, so which way an unrecognised error
 * falls is a question about wording and never about access. Nothing here can
 * let a request through; what it protects is a sentence.
 *
 * The end-to-end tests below point the client at a closed port. That is the
 * real failure — supabase-js raises AuthRetryableFetchError for it — reproduced
 * without a network, and it is what tells the two rules apart: the predicate
 * could be perfect while the route still answered 401.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  AuthUnknownError,
} from "@supabase/supabase-js";
import { isTokenRejected } from "../lib/supabase-errors";
import { requireAuth, authClient } from "../lib/auth-api";
import { withoutComments } from "./strip-comments";
import { sources, closeParen } from "./source-scan";

// Nothing listens here, so every request fails to connect the way a real outage
// does. Read inside authClient() rather than at import, so setting it here is
// enough — but only once, since that client is built once and kept.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "not-a-real-key";

/** Runs `fn` with console.error captured, and hands back what it was given. */
async function quietly<T>(fn: () => Promise<T>): Promise<{ result: T; logged: string }> {
  const real = console.error;
  let logged = "";
  console.error = (...args: unknown[]) => { logged += args.map(String).join(" ") + "\n"; };
  try {
    return { result: await fn(), logged };
  } finally {
    console.error = real;
  }
}

// ── the predicate ───────────────────────────────────────────────────────────

test("a refusal from the auth server is a verdict on the token", () => {
  // 401 is the everyday one: expired, or signed by another project.
  assert.equal(isTokenRejected(new AuthApiError("invalid JWT", 401, "bad_jwt")), true);
  // 403 is GoTrue answering about the user behind the token — deleted, banned.
  assert.equal(isTokenRejected(new AuthApiError("user not found", 403, "user_not_found")), true);
  // 400, because that is the status supabase-js builds its own
  // AuthSessionMissingError with when GoTrue says `session_not_found`.
  assert.equal(isTokenRejected(new AuthSessionMissingError()), true);
});

test("never reaching the auth server is not a verdict on anything", () => {
  // Status 0 is what supabase-js uses when no response came back at all.
  assert.equal(isTokenRejected(new AuthRetryableFetchError("fetch failed", 0)), false);
  // 502/503/504 and the Cloudflare range arrive as the same class, carrying the
  // status the platform in front of GoTrue sent.
  assert.equal(isTokenRejected(new AuthRetryableFetchError("bad gateway", 502)), false);
  assert.equal(isTokenRejected(new AuthRetryableFetchError("unavailable", 503)), false);
  // A reply supabase-js couldn't parse. No status at all.
  assert.equal(isTokenRejected(new AuthUnknownError("not JSON", new Error("<html>"))), false);
  // An AuthApiError with no status of its own is given 500 by the SDK.
  assert.equal(isTokenRejected(new AuthApiError("boom", 500, undefined)), false);
  // 429 is GoTrue asking us to slow down. It says nothing about the token, and
  // "sign in again" is the one thing that would make it worse.
  assert.equal(isTokenRejected(new AuthApiError("too many requests", 429, "over_request_rate_limit")), false);
});

test("no error is no verdict", () => {
  assert.equal(isTokenRejected(null), false);
  assert.equal(isTokenRejected(undefined), false);
  assert.equal(isTokenRejected({}), false);
});

test("the statuses we key on are the ones supabase-js actually attaches", () => {
  // Read off the SDK's own classes rather than trusted from its docs: if a
  // version bump changes what AuthSessionMissingError carries, the rule above
  // starts calling an ended session an outage and nothing else would notice.
  assert.equal(new AuthSessionMissingError().status, 400);
  assert.equal(new AuthRetryableFetchError("x", 0).status, 0);
  assert.equal(new AuthUnknownError("x", new Error("y")).status, undefined);
});

// ── the route's answer ──────────────────────────────────────────────────────

test("a request with no token is still 401", async () => {
  await quietly(async () => {
    const { user, errorResponse } = await requireAuth(new Request("https://s.test/api/generate"));
    assert.equal(user, null);
    assert.equal(errorResponse.status, 401);
    assert.equal((await errorResponse.json()).code, "unauthenticated");
  });
});

test("an auth server we can't reach is 503, not 'you've been signed out'", async () => {
  const { result, logged } = await quietly(async () => {
    const req = new Request("https://s.test/api/generate", {
      headers: { authorization: "Bearer header.payload.signature" },
    });
    const { user, errorResponse } = await requireAuth(req);
    return { user, status: errorResponse!.status, body: await errorResponse!.json() };
  });

  assert.equal(result.user, null, "an unreachable auth server must never produce a user");
  assert.equal(result.status, 503);
  // `server_error` maps to errors.serverDown — "Stydra couldn't be reached just
  // then. Try again in a moment." — which is true, in all nine languages.
  // `unauthenticated` maps to errors.signedOut, which would not be.
  assert.equal(result.body.code, "server_error");
  assert.notEqual(result.body.code, "unauthenticated");
  assert.match(logged, /\[auth\] couldn't verify the token/,
    "a 503 the student can only retry is a bug report with no evidence unless this is logged");
});

test("the client that does the verifying is built once", () => {
  // Not a style point. supabase-js starts a token-refresh timer per client
  // unless it is told not to, and this one is on the path of every
  // authenticated request into a function that is about to be frozen.
  assert.equal(authClient(), authClient());
});

// ── the options every server-side client needs ──────────────────────────────

/**
 * The one `createClient` that should keep the browser's defaults.
 *
 * lib/supabase.ts is the browser client: persisting the session is the whole
 * point of it, and refreshing the token is what keeps a student signed in.
 */
const BROWSER_CLIENT = "lib/supabase.ts";

/** Every `createClient(…)` call, as the text between its parentheses. */
function clientCalls(files: [string, string][]): { rel: string; call: string }[] {
  const out: { rel: string; call: string }[] = [];
  for (const [rel, code] of files) {
    const bare = withoutComments(code);
    for (const hit of bare.matchAll(/createClient\s*\(/g)) {
      const open = hit.index + hit[0].length - 1;
      out.push({ rel, call: bare.slice(open, closeParen(bare, open)) });
    }
  }
  return out;
}

/** Server-side clients left with the browser's session handling. */
function unconfigured(files: [string, string][]): string[] {
  return clientCalls(files)
    .filter(({ rel }) => rel !== BROWSER_CLIENT)
    .filter(({ call }) => !/persistSession:\s*false/.test(call) || !/autoRefreshToken:\s*false/.test(call))
    .map(({ rel }) => rel);
}

test("the scan reads the whole call, not the first line of it", () => {
  const configured = `const c = createClient(
    process.env.URL!,
    process.env.KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );`;
  const bare = `const c = createClient(process.env.URL!, process.env.KEY!);`;
  const half = `const c = createClient(url, key, { auth: { persistSession: false } });`;
  // A `)` inside a string argument must not end the call early, or a client
  // configured after one would read as configured by nothing.
  const stringy = `const c = createClient(url, "key)with)parens", { auth: { persistSession: false, autoRefreshToken: false } });`;
  assert.deepEqual(unconfigured([["a.ts", configured]]), []);
  assert.deepEqual(unconfigured([["b.ts", bare]]), ["b.ts"]);
  assert.deepEqual(unconfigured([["c.ts", half]]), ["c.ts"], "both options, or the timer is still running");
  assert.deepEqual(unconfigured([["d.ts", stringy]]), []);
  assert.deepEqual(unconfigured([[BROWSER_CLIENT, bare]]), [], "the browser client is meant to persist");
  // The exemption is one file, not a family. lib/supabase-admin.ts sits in the
  // same namespace and holds the service-role key; it is the last client that
  // should be waved through by a name match.
  assert.deepEqual(unconfigured([["lib/supabase-admin.ts", bare]]), ["lib/supabase-admin.ts"]);
});

test("every server-side Supabase client is told there is no session to keep", () => {
  assert.deepEqual(unconfigured(sources()), [],
    "this one starts a refresh timer in a function that is about to be frozen");
});

test("the browser client is still the only exemption, and still exists", () => {
  const files = new Set(clientCalls(sources()).map((c) => c.rel));
  assert.ok(files.has(BROWSER_CLIENT), "exempting a file with no createClient left in it");
  // 5 when this was written, 4 since app/api/share/[share_id]/route.ts stopped
  // building an auth client of its own and started verifying through
  // `authClient()` like everything else. A floor is not a count: it is here so
  // a scan that has stopped resolving can't pass by matching nothing, and one
  // fewer hand-rolled client is the one legitimate reason to move it down.
  assert.ok(files.size >= 4, `only ${files.size} files build a client — did the scan stop matching?`);
});
