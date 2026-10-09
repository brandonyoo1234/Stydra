/**
 * The fetch the browser's Supabase client makes its requests with, which
 * changes one thing: a token refresh that failed for a reason that says
 * nothing about the token — a 5xx supabase-js would not retry, or a 429 — comes
 * back as a 503, which it does retry.
 *
 * Why the SDK needs telling. When a session has expired, `getSession()`
 * refreshes it, and what happens to a failed refresh depends only on the
 * status. auth-js keeps a list of statuses it calls infrastructure (502, 503,
 * 504 and Cloudflare's 520–524 and 530): those it retries for up to 30 seconds
 * and then reports with the session still stored. Every other status is an
 * `AuthApiError`, and on an `AuthApiError` from a refresh the SDK deletes the
 * stored session before it reports. A 500 is on the wrong side of that line,
 * and so is a 429.
 *
 * So one 500 from the auth server signed the student out. It deleted a refresh
 * token the server never looked at: a 500 is the server failing, not the server
 * refusing. lib/shell-session.ts reads a session that disappeared during the
 * read as a real sign-out, because for a 400 or a 401 it is one, so the shell
 * sent the student to /auth. Measured in a browser against a refresh that
 * answered 500 for 75 seconds and then 200: one refresh call, the session
 * deleted, and the student on /auth with a password to type again. The same run
 * with a 503 kept them on /dashboard, and the retry that worked put them back
 * in.
 *
 * A 429 is the same mistake from the other side. It is the server's rate limit
 * answering for the request — too many from this address, this project, this
 * minute — and it says nothing about the token either, which is still good the
 * moment the limit lifts. Shown as a 503 it gets the SDK's backoff (200 ms,
 * 400 ms, 800 ms … inside 30 seconds), the session stays stored if the limit
 * outlasts that, and the next read refreshes again. The SDK's backoff does not
 * read `Retry-After`, with one or without it: its schedule is the only one the
 * SDK has, and a few extra requests into a limit are a far smaller cost than a
 * student typing their password again.
 *
 * Only the refresh. It is the one request whose failure the SDK answers by
 * deleting the session, and a sign-in or sign-up that fails should still fail
 * the way it always has — a 429 on a sign-in is the limit the student has to be
 * told about. Only the 5xx statuses the SDK wouldn't retry: a 502 or a 504
 * keeps its own status for the console. And no 4xx but the 429. 400 and 401 are
 * the server refusing the token (lib/supabase-errors.ts has the list), which is
 * an answer, and they still end the session.
 */

/**
 * The statuses auth-js already retries, copied from its `NETWORK_ERROR_CODES`
 * in lib/fetch.js (it doesn't export them). tests/refresh-fetch.test.ts reads
 * the installed SDK's list and fails if the two drift.
 */
export const SDK_RETRIES: ReadonlySet<number> = new Set([502, 503, 504, 520, 521, 522, 523, 524, 530]);

/** The URL of a refresh: GoTrue's token endpoint with the refresh grant. */
export function isRefreshRequest(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url, "http://localhost");
  } catch {
    return false;
  }
  return parsed.pathname.endsWith("/auth/v1/token") && parsed.searchParams.get("grant_type") === "refresh_token";
}

/** Rate limited: the request, not the token. See the top of this file. */
export const RATE_LIMITED = 429;

/** The status the SDK is shown for a refresh the server answered with `status`. */
export function refreshStatus(status: number): number {
  if (status === RATE_LIMITED) return 503;
  return status >= 500 && status <= 599 && !SDK_RETRIES.has(status) ? 503 : status;
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * `fetch`, except for a refresh that failed with a status the SDK would take
 * for a verdict on the token when it is only the server failing or busy. `base` is for tests. It is looked up on each call rather than
 * captured, so whatever `fetch` is at the time is the one that goes out.
 */
export function keepSessionThroughServerErrors(base?: typeof fetch): typeof fetch {
  return async (input, init) => {
    const response = await (base ?? fetch)(input, init);
    const status = refreshStatus(response.status);
    if (status === response.status || !isRefreshRequest(urlOf(input))) return response;
    // Nobody reads the body of a status the SDK retries. It is passed along
    // anyway, so a tool that does look sees what the server said.
    return new Response(response.body, { status, statusText: "Service Unavailable", headers: response.headers });
  };
}

/**
 * A database write that would go out as nobody, held back.
 *
 * supabase-js signs each request with the session's access token, and when it
 * has no usable session it signs with the publishable key instead: the anon
 * role. That is right for a visitor. It is wrong for a student whose session
 * is stored but could not be refreshed just now, which is the state the fetch
 * above keeps them in through a 429 or a 5xx: signed in on the screen, anon on
 * the wire. Row-level security then answers their UPDATE with "0 rows" and
 * their INSERT with 42501, and both read exactly like the database refusing
 * the student. lib/outbox-flush.ts threw away every queued rating and the
 * queued study day on that answer, and a rating given in the same minutes
 * resolved as saved with nothing written.
 *
 * So a write that carries the publishable key as its bearer while a session
 * sits in storage does not go out. It rejects the way a dropped connection
 * does, which every caller already keeps for later (`worthKeeping` in
 * lib/card-progress.ts: no code, not an abort), and the write goes again once
 * the refresh works.
 *
 * Only writes: an anon read returns nothing and destroys nothing. Only
 * /rest/v1/. Only with a session stored: a visitor's own anon writes pass
 * untouched. The publishable key is read off the request (supabase-js sends it
 * as `apikey` on every one), so there is no second copy of it here to drift.
 *
 * And not an insert the database takes from anyone. `ANON_INSERTS` has those
 * tables, and the reason they are let through is the reason the rest are held:
 * holding is right where anon's answer is a refusal that reads like a verdict,
 * and wrong where anon's answer is the row written.
 */
const REST_WRITES: ReadonlySet<string> = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/**
 * The tables whose insert policy names the anon role, so an insert signed with
 * the publishable key lands. Today that is `feedback` (db/feedback.sql: "anyone
 * can send feedback"), and it matters most in exactly the minutes this guard
 * works in: a student whose refresh is failing is a student with something to
 * report, and /feedback is written so a message from someone it cannot
 * identify still goes in. Held, that insert came back with no status, the page
 * blamed their connection, and it kept failing for as long as the auth server
 * did.
 *
 * Inserts only. Those policies grant nothing else, so an anon UPDATE or DELETE
 * there is still the silent "0 rows" this guard exists for.
 * tests/outbox-anon-guard.test.ts reads db/*.sql and fails if a policy there
 * names anon for a table this set lacks, or the set names a table none does.
 */
export const ANON_INSERTS: ReadonlySet<string> = new Set(["feedback"]);

/** What the rejected write says. It is a TypeError, as a dropped connection is, and not an abort: it is kept. */
export const HELD_WRITE_MESSAGE = "write held: the session could not be refreshed, and the request would have gone out as a visitor";

/**
 * Is a session stored for the project this URL belongs to? The key is the one
 * supabase-js derives from its URL: `sb-<first host label>-auth-token`. Exact,
 * because `-auth-token-code-verifier` sits beside it for a visitor halfway
 * through a password reset, and that is not a session. A storage that refuses
 * to be read answers no, and the request goes out as it would have.
 *
 * Asked of the key names, as lib/auth-hint.ts asks: the value is the SDK's to
 * read, and whether it is there is all this needs.
 */
export function sessionStoredFor(url: string): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    const ref = new URL(url).hostname.split(".")[0];
    return Object.keys(localStorage).includes(`sb-${ref}-auth-token`);
  } catch {
    return false;
  }
}

/** Is this a /rest/v1/ write carrying the publishable key where the student's token belongs, to a table that would refuse it? */
export function isAnonWrite(input: RequestInfo | URL, init?: RequestInit): boolean {
  const request = typeof input === "object" && !(input instanceof URL) ? input : null;
  const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
  if (!REST_WRITES.has(method)) return false;
  let path: string;
  try {
    path = new URL(urlOf(input), "http://localhost").pathname;
  } catch {
    return false;
  }
  const at = path.indexOf("/rest/v1/");
  if (at < 0) return false;
  if (method === "POST" && ANON_INSERTS.has(path.slice(at + "/rest/v1/".length))) return false;
  const headers = new Headers(init?.headers ?? request?.headers);
  const key = headers.get("apikey");
  return !!key && headers.get("authorization") === `Bearer ${key}`;
}

/**
 * `inner`, except that a write which would go out as anon while a session is
 * stored rejects instead. `stored` is for tests.
 */
export function holdWritesSentAsAnon(inner: typeof fetch, stored: (url: string) => boolean = sessionStoredFor): typeof fetch {
  return (input, init) => {
    if (isAnonWrite(input, init) && stored(urlOf(input))) return Promise.reject(new TypeError(HELD_WRITE_MESSAGE));
    return inner(input, init);
  };
}
