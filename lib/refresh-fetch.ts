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
