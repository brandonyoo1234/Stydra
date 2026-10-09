/**
 * A refresh the auth server failed is not a refresh it refused.
 *
 * supabase-js deletes the stored session when a refresh fails with any status
 * it won't retry, and it retries only the ones it calls infrastructure (502,
 * 503, 504, Cloudflare's 52x and 530). A 500 is not on that list, and neither
 * is a 429, so one 500 or one rate limit from the auth server signed a student
 * out. lib/refresh-fetch.ts is the fetch the app's client uses, and it shows
 * the SDK a 503 instead. This file holds it to that and to nothing wider: every
 * other request and every other 4xx pass through as they came.
 * tests/refresh-rate-limit.test.ts runs the 429 through a real client. tests/shell-session.test.ts runs a real client against a
 * stand-in GoTrue to show what that does to the shell's verdict.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { handleError } from "@supabase/auth-js/dist/main/lib/fetch.js";

import { SDK_RETRIES, isRefreshRequest, keepSessionThroughServerErrors, refreshStatus } from "../lib/refresh-fetch";
import { withoutComments } from "./strip-comments";

const REFRESH = "https://abc.supabase.co/auth/v1/token?grant_type=refresh_token";

test("the refresh is the token endpoint with the refresh grant, and nothing else is", () => {
  assert.equal(isRefreshRequest(REFRESH), true);
  assert.equal(isRefreshRequest("https://abc.supabase.co/auth/v1/token?foo=1&grant_type=refresh_token"), true);
  for (const other of [
    "https://abc.supabase.co/auth/v1/token?grant_type=password",
    "https://abc.supabase.co/auth/v1/token?grant_type=pkce",
    "https://abc.supabase.co/auth/v1/user",
    "https://abc.supabase.co/rest/v1/profiles?grant_type=refresh_token",
    "https://abc.supabase.co/auth/v1/tokens?grant_type=refresh_token",
    "not a url at all ::",
  ]) {
    assert.equal(isRefreshRequest(other), false, other);
  }
});

test("every 5xx and the 429 a refresh can answer are ones the installed SDK retries, and every other 4xx is left alone", async () => {
  for (const status of [429, ...Array.from({ length: 100 }, (_, k) => 500 + k)]) {
    const shown = refreshStatus(status);
    let thrown: unknown;
    try {
      await handleError(new Response("{}", { status: shown }));
    } catch (e) {
      thrown = e;
    }
    assert.ok(isAuthRetryableFetchError(thrown), `a refresh that answered ${status} reaches the SDK as ${shown}, which it doesn't retry`);
    if (SDK_RETRIES.has(status)) assert.equal(shown, status, `${status} is retried already and keeps its own status`);
  }
  assert.equal(refreshStatus(429), 503, "a rate-limited refresh is not shown to the SDK as a 503");
  for (let status = 400; status <= 499; status++) if (status !== 429) assert.equal(refreshStatus(status), status);
  for (const status of [200, 201, 204, 301, 304]) assert.equal(refreshStatus(status), status);
});

test("the list of statuses the SDK already retries is the installed SDK's", () => {
  // Read out of the SDK's own source because it doesn't export it. If it
  // grows, a status on it would be turned into a 503 for nothing; if it
  // shrinks, the test above fails first.
  const source = readFileSync(join(process.cwd(), "node_modules/@supabase/auth-js/dist/main/lib/fetch.js"), "utf8");
  const listed = /NETWORK_ERROR_CODES\s*=\s*\[([^\]]*)\]/.exec(source)?.[1];
  assert.ok(listed, "auth-js no longer has NETWORK_ERROR_CODES; re-read how it decides what to retry");
  assert.deepEqual(listed.split(",").map((s) => Number(s.trim())).sort(), [...SDK_RETRIES].sort());
});

/** A fetch that answers `status` and remembers what it was asked. */
function answering(status: number, body = '{"code":500,"msg":"boom"}') {
  const asked: Array<[RequestInfo | URL, RequestInit | undefined]> = [];
  const base = (async (input: RequestInfo | URL, init?: RequestInit) => {
    asked.push([input, init]);
    return new Response(body, { status, headers: { "content-type": "application/json", "x-trace": "t1" } });
  }) as typeof fetch;
  return { base, asked };
}

for (const [failed, body] of [[500, '{"code":500,"msg":"boom"}'], [429, '{"code":429,"msg":"Request rate limit reached"}']] as const) test(`a refresh that failed with a ${failed} reaches the SDK as a 503, with the server's body and headers`, async () => {
  const { base, asked } = answering(failed, body);
  const wrapped = keepSessionThroughServerErrors(base);
  const init = { method: "POST", body: "{}" };
  const res = await wrapped(REFRESH, init);
  assert.equal(res.status, 503);
  assert.equal(await res.text(), body);
  assert.equal(res.headers.get("x-trace"), "t1");
  assert.deepEqual(asked, [[REFRESH, init]], "the request went out once, as it was made");

  for (const input of [new URL(REFRESH), new Request(REFRESH, { method: "POST" })]) {
    assert.equal((await keepSessionThroughServerErrors(answering(failed).base)(input)).status, 503, `a ${input.constructor.name} is a refresh too`);
  }
});

test("everything else passes through untouched: other requests, other statuses", async () => {
  const same = async (url: string, status: number) => {
    const { base } = answering(status);
    const res = await keepSessionThroughServerErrors(base)(url, { method: "POST" });
    assert.equal(res.status, status, `${url} answered ${status}`);
  };
  await same("https://abc.supabase.co/auth/v1/token?grant_type=password", 500);
  await same("https://abc.supabase.co/rest/v1/profiles?select=plan", 500);
  await same("https://abc.supabase.co/auth/v1/user", 500);
  // A 429 anywhere but the refresh is the limit the caller has to be told about.
  await same("https://abc.supabase.co/auth/v1/token?grant_type=password", 429);
  await same("https://abc.supabase.co/auth/v1/otp", 429);
  await same("https://abc.supabase.co/rest/v1/profiles?select=plan", 429);
  for (const status of [200, 400, 401, 403, 502, 504]) await same(REFRESH, status);
});

test("with no fetch handed to it, it uses whatever fetch is when the request goes out", async (t) => {
  const wrapped = keepSessionThroughServerErrors();
  t.mock.method(globalThis, "fetch", answering(500).base);
  assert.equal((await wrapped(REFRESH)).status, 503);
});

test("the app's browser client is built with it", () => {
  const code = withoutComments(readFileSync(join(process.cwd(), "lib/supabase.ts"), "utf8"));
  const call = /createClient\(([\s\S]*?)\);/.exec(code)?.[1] ?? "";
  // Directly, or inside lib/supabase-deadline.ts's withDeadline, or inside
  // that inside holdWritesSentAsAnon (tests/outbox-anon-guard.test.ts).
  assert.match(call, /global:\s*\{\s*fetch:\s*(?:holdWritesSentAsAnon\(\s*)?(?:withDeadline\(\s*)?keepSessionThroughServerErrors\(\)\s*\)?\s*\)?\s*\}/,
    "lib/supabase.ts's createClient no longer passes the refresh fetch");
  assert.equal([...code.matchAll(/createClient\(/g)].length, 1, "one browser client, as lib/supabase.ts says");
});
