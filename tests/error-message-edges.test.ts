/**
 * The corners of `apiErrorMessage` nothing asked about: which plan a paywall
 * names, the first status that means "our server", a request that never
 * arrived, and a 5xx that did say something.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readApi, apiErrorMessage } from "../lib/api-response";
import en from "../lib/i18n/dictionaries/en";

const t = (key: string, vars?: Record<string, string | number>) => {
  const value = key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en);
  if (typeof value !== "string") return key;
  return vars ? value.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`)) : value;
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
async function said(res: Response, fallback = "errors.failed") {
  const r = await readApi<unknown>(res);
  assert.equal(r.ok, false);
  return apiErrorMessage(r as Extract<typeof r, { ok: false }>, t, fallback);
}

test("a paywall names the plan that opens it", async () => {
  // Typed, not looked up: "Max" on a Pro feature prices it at twice what it costs.
  const pro = await said(json(403, { error: "Pro plan required", code: "pro_required" }));
  const max = await said(json(403, { error: "Max plan required", code: "max_required" }));
  assert.match(pro, /\bPro\b/);
  assert.doesNotMatch(pro, /\bMax\b/);
  assert.match(max, /\bMax\b/);
  assert.doesNotMatch(max, /\bPro\b/);
});

test("a bare 500 is the server's fault in the server's words, from 500 up", async () => {
  for (const status of [500, 502, 503]) {
    assert.equal(await said(new Response("", { status })), en.errors.serverDown, `${status}`);
  }
  assert.equal(await said(new Response("", { status: 499 })), en.errors.failed, "a 4xx is not the server being down");
});

test("a request that never arrived says so", () => {
  const offline = { ok: false as const, status: 0, error: null, body: null };
  assert.equal(apiErrorMessage(offline, t, "errors.failed"), en.errors.offline);
});

test("a 5xx that explained itself is believed over the status", async () => {
  const sentence = "The transcript service is down for maintenance until 3pm.";
  assert.equal(await said(json(503, { error: sentence })), sentence);
  assert.equal(await said(json(429, { error: sentence })), sentence);
});
