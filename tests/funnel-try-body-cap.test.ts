/**
 * The demo's body cap: refused for the price of a header, before a byte is
 * parsed.
 *
 * /try is the one route a stranger can reach without an account, straight
 * from an advert, and app/try/page.tsx sends the whole textarea as JSON —
 * whatever was pasted, unsliced. The route trims the notes to TRY_MAX_CHARS
 * once it has them, but "once it has them" means `request.json()` has already
 * buffered and parsed the lot, and a paste of a few megabytes costs that
 * parse on every attempt. `MAX_BODY_BYTES` is read off `content-length`
 * instead: a body declared past it is answered 413 with the
 * `payload_too_large` code without the body being read at all.
 *
 * The bound is loose on purpose — a multiple of TRY_MAX_CHARS, since a
 * character can weigh four bytes in UTF-8 and JSON escaping adds more — and
 * a missing or unreadable header is not "oversized": a browser that streams
 * the body sends no length, and the parse-then-trim path still applies.
 *
 * tests/demo-limits.test.ts holds the trim and the six-card shape; this file
 * holds the refusal that happens before either, and that the refusal is one
 * the page can say in every locale.
 */
// First, so the routes below load into the unconfigured state on any machine.
import { refusedRequests } from "./unconfigured";
import { test } from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/try/route";
import { TRY_MAX_CHARS } from "../lib/demo-limits";
import { apiErrorMessage, readApi } from "../lib/api-response";
import en from "../lib/i18n/dictionaries/en";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * The bound as the route computes it, read from the source rather than
 * exported: a literal here would drift the day TRY_MAX_CHARS or the multiple
 * changed, and the test would then be checking a number nothing enforces.
 */
function maxBodyBytes(): number {
  const route = withoutComments(src("app/api/try/route.ts"));
  const match = route.match(/const MAX_BODY_BYTES = TRY_MAX_CHARS \* (\d+);/);
  assert.ok(match, "MAX_BODY_BYTES is no longer TRY_MAX_CHARS times a literal; update this test's reading of it");
  return TRY_MAX_CHARS * Number(match[1]);
}

/**
 * A request whose body is not JSON: if the route reads it, `request.json()`
 * throws and the answer is 400 `demo_empty`, so the 413 below can only have
 * come from the header. `content-length` is set by hand — undici does not
 * derive one from a string body — and left off when `declared` is undefined.
 */
function tryRequest(declared: string | undefined): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (declared !== undefined) headers["Content-Length"] = declared;
  return new Request("http://localhost/api/try", { method: "POST", headers, body: "not json" });
}

function translator(dict: unknown) {
  return (key: string, vars?: Record<string, string | number>) => {
    const value = key
      .split(".")
      .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict);
    if (typeof value !== "string") return key;
    return vars ? value.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`)) : value;
  };
}

test("a body declared past the bound is refused before it is read", async () => {
  // Without Supabase configured the demo fails closed at `claimDemo` with a
  // 503, and a parse failure is a 400: the 413 is the only status that means
  // the header check ran first, before either.
  const bound = maxBodyBytes();
  for (const declared of [String(bound + 1), String(bound * 50), "999999999999"]) {
    const request = tryRequest(declared);
    const res = await POST(request);
    assert.equal(res.status, 413, `content-length ${declared} was not refused`);
    const body = (await res.json()) as { error?: unknown; code?: unknown };
    assert.equal(body.code, "payload_too_large");
    assert.equal(typeof body.error, "string");
    assert.ok((body.error as string).length > 0, "the English sentence for logs is missing");
    assert.equal(request.bodyUsed, false, `the body was read for content-length ${declared}`);
  }
  assert.deepEqual(refusedRequests, [], "the route reached for a backend before refusing");
});

test("the bound is a bound: at it, and without a header, the body is read as before", async () => {
  const bound = maxBodyBytes();
  // Exactly at the bound is under it — the comparison is strict — and the
  // route goes on to parse, which this non-JSON body turns into the 400 the
  // page already knows how to say.
  for (const declared of [String(bound), "5", undefined, "lots", "-1", ""]) {
    const request = tryRequest(declared);
    const res = await POST(request);
    assert.notEqual(res.status, 413, `content-length ${JSON.stringify(declared)} was refused as oversized`);
    assert.equal(res.status, 400, `content-length ${JSON.stringify(declared)} did not reach the parse`);
    const body = (await res.json()) as { code?: unknown };
    assert.equal(body.code, "demo_empty");
    assert.equal(request.bodyUsed, true, `the body was not read for content-length ${JSON.stringify(declared)}`);
  }
});

test("the refusal is one the page can say in every locale", async () => {
  // The exact client path: app/try/page.tsx reads the response with `readApi`
  // and renders `apiErrorMessage(failure, t, "growth.try.failed")`. A code
  // without a CODE_KEYS entry would fall through to the generic "failed" line
  // and tell the student nothing about what to do.
  const res = await POST(tryRequest(String(maxBodyBytes() + 1)));
  const failure = await readApi<unknown>(res);
  assert.equal(failure.ok, false);
  if (failure.ok) return;
  assert.equal(failure.code, "payload_too_large");
  assert.equal(apiErrorMessage(failure, translator(en), "growth.try.failed"), en.errors.tooLarge);
  assert.notEqual(en.errors.tooLarge, en.growth.try.failed, "the cap's message is the generic failure line");

  // And the SENT_VARS row, which is what keeps every locale's placeholders in
  // step with what the route actually sends — nothing, for this code.
  const table = src("tests/i18n.test.ts");
  const start = table.indexOf("const SENT_VARS");
  assert.ok(start !== -1, "SENT_VARS moved out of tests/i18n.test.ts");
  const rows = table.slice(start, table.indexOf("\n};", start));
  assert.match(rows, /\bpayload_too_large:\s*\[\s*\]/, "payload_too_large has no SENT_VARS row");
});
