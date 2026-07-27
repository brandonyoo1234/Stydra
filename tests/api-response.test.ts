/**
 * readApi / apiErrorMessage — the contract every client fetch goes through.
 *
 * The cases that matter are the ones that aren't our JSON: a platform 413, a
 * gateway's HTML 504, a body that parsed but says nothing. Those used to reach
 * the student as "Unexpected token '<'".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readApi, apiErrorMessage } from "../lib/api-response";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";

/** A stand-in for the app's `t`, with the same interpolation rules. */
function translator(dict: unknown) {
  return (key: string, vars?: Record<string, string | number>) => {
    const value = key
      .split(".")
      .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict);
    if (typeof value !== "string") return key;
    return vars ? value.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`)) : value;
  };
}

const t = translator(en);
const tSi = translator(si);

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const html = (status: number) =>
  new Response("<!DOCTYPE html><html><body>Request Entity Too Large</body></html>", {
    status,
    headers: { "Content-Type": "text/html" },
  });

async function failure(res: Response) {
  const r = await readApi<unknown>(res);
  assert.equal(r.ok, false, "expected a failure");
  return r as Extract<typeof r, { ok: false }>;
}

test("a 2xx JSON body comes back as data", async () => {
  const r = await readApi<{ reply: string }>(json(200, { reply: "hello" }));
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.data.reply, "hello");
});

test("a 2xx that isn't JSON is a failure, not a throw", async () => {
  const r = await readApi(new Response("not json", { status: 200 }));
  assert.equal(r.ok, false);
});

test("an HTML error page never throws and gets a message from its status", async () => {
  const tooLarge = await failure(html(413));
  assert.equal(tooLarge.error, null);
  assert.equal(apiErrorMessage(tooLarge, t, "errors.failed"), en.errors.tooLarge);

  const timeout = await failure(html(504));
  assert.equal(apiErrorMessage(timeout, t, "errors.failed"), en.errors.timeout);
});

test("a known code beats the server's English sentence", async () => {
  const r = await failure(
    json(403, {
      error: "You've used all 5 free problem solves this month.",
      code: "quota_solve_free",
      vars: { quota: 5 },
    })
  );
  const message = apiErrorMessage(r, tSi, "errors.failed");
  assert.notEqual(message, r.error, "should not have used the English sentence");
  assert.equal(message, tSi("errors.quotaSolveFree", { quota: 5 }));
  assert.ok(message.includes("5"), "the quota should be interpolated, not left as {quota}");
  assert.ok(!message.includes("{"), `unsubstituted placeholder in: ${message}`);
});

test("an unknown code falls through to the server's sentence", async () => {
  const r = await failure(json(400, { error: "Paste some notes first.", code: "not_a_real_code" }));
  assert.equal(apiErrorMessage(r, t, "errors.failed"), "Paste some notes first.");
});

test("an uncoded 4xx with no sentence lands on the caller's fallback", async () => {
  const r = await failure(json(400, {}));
  assert.equal(apiErrorMessage(r, t, "upload.errQuotaFree"), en.upload.errQuotaFree);
});

test("status beats the caller's fallback when it knows better", async () => {
  const r = await failure(json(429, {}));
  assert.equal(apiErrorMessage(r, t, "errors.failed"), en.errors.busy);
});

test("vars that aren't strings or numbers are dropped", async () => {
  const r = await failure(
    json(403, { code: "quota_solve_free", vars: { quota: { evil: true }, ok: 7 } })
  );
  assert.deepEqual(r.vars, { ok: 7 });
  // The message still renders — the placeholder just stays visible rather than
  // interpolating an object into the sentence.
  assert.equal(typeof apiErrorMessage(r, t, "errors.failed"), "string");
});

test("a non-object vars is ignored entirely", async () => {
  const r = await failure(json(403, { code: "rate_burst", vars: ["nope"] }));
  assert.equal(r.vars, undefined);
});

test("the raw body survives for routes that answer with more than an error", async () => {
  // /api/share answers 401 with the pack's title so the sign-in gate can name
  // what's behind it.
  const r = await failure(json(401, { requiresAuth: true, title: "Photosynthesis", cardCount: 18 }));
  const body = r.body as { requiresAuth?: boolean; title?: string; cardCount?: number };
  assert.equal(body.requiresAuth, true);
  assert.equal(body.title, "Photosynthesis");
  assert.equal(body.cardCount, 18);
});

test("body is null when there wasn't one to parse", async () => {
  const r = await failure(html(500));
  assert.equal(r.body, null);
});

test("every AI failure code produces a translated sentence, not a code", async () => {
  for (const code of [
    "ai_busy",
    "ai_unavailable",
    "ai_empty",
    "ai_timeout",
    "server_error",
    "pro_required",
  ]) {
    const r = await failure(json(503, { error: "English fallback", code }));
    const message = apiErrorMessage(r, tSi, "errors.failed");
    assert.notEqual(message, "English fallback", `${code} fell through to English`);
    // An unresolved key renders as the key itself — "errors.aiBusy".
    assert.ok(!/^[a-z]+\.[a-zA-Z]+$/.test(message), `${code} rendered a raw key: ${message}`);
  }
});
