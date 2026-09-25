/**
 * The AI health check, and the alarm built on it.
 *
 * On 2026-09-24 the Anthropic balance ran out and production AI was down for
 * about five hours before anyone knew. The fix has three parts, and this file
 * holds each one to what it promised:
 *
 *  - /api/health/ai answers 200 only when both models answer. It answers 503
 *    otherwise, and the body says nothing but `ok`, because the route is
 *    public and the provider's reasons are about our account.
 *  - It stays cheap for a route with no account behind it. A missing key
 *    makes no call, and one probe answers for 60 seconds.
 *  - .github/workflows/ai-health.yml asks on a schedule and fails loudly.
 *    /api/try logs the provider's body as well as its status, which is what
 *    that day's log was missing.
 *
 * The route is run for real against a stub Anthropic. The clock is a stub
 * too, so "within a minute" is a number this file sets.
 */
import { test, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

import { GET } from "../app/api/health/ai/route";
import { healthVerdict } from "../lib/ai-health";
import { AI_GENERATE_MODEL, AI_MODEL } from "../lib/ai-error";
import { closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** What one model answers: a status and a body, or a connection that drops. */
type Reply = { status: number; body: string } | "drop";

const answered: Reply = {
  status: 200,
  body: JSON.stringify({
    type: "message",
    content: [{ type: "text", text: "Hi" }],
    stop_reason: "max_tokens",
    usage: { input_tokens: 8, output_tokens: 1 },
  }),
};

/** The body production got on 2026-09-24, with padding to prove the log cuts it. */
const outOfCredit: Reply = {
  status: 400,
  body: JSON.stringify({
    type: "error",
    error: {
      type: "invalid_request_error",
      message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing.",
    },
  }) + "x".repeat(1000),
};

const retired: Reply = {
  status: 404,
  body: JSON.stringify({ type: "error", error: { type: "not_found_error", message: "model: claude-retired organization" } }),
};

/** Same list as tests/ai-error.test.ts: provider text about our account. */
const NEVER = ["credit balance", "x-api-key", "organization", "rate limit of", "Overloaded", "invalid_api_key", "billing"];

let replies: Record<string, Reply>;
/** The models asked, in the order they were asked. */
let asked: string[] = [];
/** The `max_tokens` of every request sent. */
let budgets: unknown[] = [];
/** What the route and the probe wrote to the console. */
let logged = "";
/** The time `Date.now()` reports. The memo reads nothing else. */
let clock = 1_800_000_000_000;

const realFetch = globalThis.fetch;

before(() => {
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";
  mock.method(Date, "now", () => clock);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    // Nothing else goes out: a real request from this file is a bug in it.
    if (!url.startsWith("https://api.anthropic.com/")) throw new Error(`unexpected fetch to ${url}`);
    const sent = JSON.parse(String(init?.body ?? "{}")) as { model?: string; max_tokens?: unknown };
    const model = String(sent.model);
    asked.push(model);
    budgets.push(sent.max_tokens);
    const reply = replies[model];
    if (!reply || reply === "drop") throw new TypeError("fetch failed");
    return new Response(reply.body, { status: reply.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  mock.restoreAll();
});

beforeEach(() => {
  asked = [];
  budgets = [];
  logged = "";
  replies = { [AI_GENERATE_MODEL]: answered, [AI_MODEL]: answered };
  // Past any probe an earlier test left in the memo.
  clock += 61_000;
});

/** One request to the route, its logging captured rather than printed. */
async function probe(): Promise<{ status: number; body: Record<string, unknown>; text: string; cache: string | null }> {
  const quiet = { error: console.error, log: console.log };
  const capture = (...args: unknown[]) => { logged += args.map(String).join(" ") + "\n"; };
  console.error = capture;
  console.log = capture;
  try {
    const res = await GET();
    const text = await res.text();
    return { status: res.status, body: JSON.parse(text) as Record<string, unknown>, text, cache: res.headers.get("cache-control") };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
  }
}

// ── The verdict ───────────────────────────────────────────────────────────

test("the verdict is healthy only when every model answered", () => {
  const up = healthVerdict([{ model: AI_GENERATE_MODEL, ok: true }, { model: AI_MODEL, ok: true }]);
  assert.equal(up.status, 200);
  assert.deepEqual(up.body, { ok: true });
  assert.deepEqual(Object.keys(up.body), ["ok"]);
  assert.equal(up.cacheControl, "public, s-maxage=300");

  const cases: [string, boolean, boolean][] = [
    ["the strong model failed", false, true],
    ["the light model failed", true, false],
    ["both failed", false, false],
  ];
  for (const [what, strong, light] of cases) {
    const v = healthVerdict([{ model: AI_GENERATE_MODEL, ok: strong }, { model: AI_MODEL, ok: light }]);
    assert.equal(v.status, 503, `${what}, and the verdict said healthy`);
    assert.deepEqual(v.body, { ok: false }, what);
    assert.deepEqual(Object.keys(v.body), ["ok"], `${what}: the body carries more than ok`);
    assert.equal(v.cacheControl, "public, s-maxage=60", `${what}: a failure is cached like a success`);
  }

  // Nothing asked is not the same as nothing wrong.
  assert.equal(healthVerdict([]).status, 503, "no probe at all read as healthy");
});

// ── The route ─────────────────────────────────────────────────────────────

test("without a key it says down, and asks nobody", async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const r = await probe();
    assert.equal(r.status, 503);
    assert.deepEqual(r.body, { ok: false });
    assert.equal(r.cache, "public, s-maxage=60");
    assert.deepEqual(asked, [], "a request went upstream with no key to send");
    assert.match(logged, /\[health\] ANTHROPIC_API_KEY is not set/);
  } finally {
    process.env.ANTHROPIC_API_KEY = key;
  }
});

test("both models answering is a 200 the CDN may keep for five minutes", async () => {
  const r = await probe();
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, { ok: true });
  assert.deepEqual(Object.keys(r.body), ["ok"]);
  assert.equal(r.cache, "public, s-maxage=300");
  // One call to each model, and each one a single token.
  assert.deepEqual([...asked].sort(), [AI_GENERATE_MODEL, AI_MODEL].sort());
  assert.deepEqual(budgets, [1, 1], "a probe asked for more than one token");
});

test("a request within a minute of a probe is answered by it", async () => {
  await probe();
  assert.equal(asked.length, 2, "the first request didn't probe");

  clock += 59_000;
  const again = await probe();
  assert.equal(again.status, 200);
  assert.equal(asked.length, 2, "a second request 59 seconds later probed again");

  // A burst that arrives together shares one probe too, not one each.
  clock += 2_000;
  await Promise.all([probe(), probe(), probe()]);
  assert.equal(asked.length, 4, `three requests after the minute made ${asked.length - 2} calls, not 2`);
});

test("either model failing is a 503 that says nothing about why", async () => {
  const cases: [string, Record<string, Reply>][] = [
    ["the balance ran out", { [AI_GENERATE_MODEL]: outOfCredit, [AI_MODEL]: outOfCredit }],
    ["the strong model's id was retired", { [AI_GENERATE_MODEL]: retired, [AI_MODEL]: answered }],
    ["the light model's connection dropped", { [AI_GENERATE_MODEL]: answered, [AI_MODEL]: "drop" }],
  ];
  for (const [what, reply] of cases) {
    clock += 61_000;
    replies = reply;
    logged = "";
    const r = await probe();
    assert.equal(r.status, 503, `${what}, and the route said healthy`);
    assert.equal(r.text, '{"ok":false}', `${what}: the body carries more than ok`);
    assert.equal(r.cache, "public, s-maxage=60", what);
    for (const secret of NEVER) {
      assert.ok(!r.text.toLowerCase().includes(secret.toLowerCase()), `${what}: leaked "${secret}"`);
    }
    // The reason goes to the log instead: the model, the status and the body.
    assert.match(logged, /\[health\] anthropic claude-[a-z0-9-]+ (400|404|504):/, `${what}: nothing logged`);
  }
});

test("the log names the failing model, its status and the start of its body", async () => {
  replies = { [AI_GENERATE_MODEL]: outOfCredit, [AI_MODEL]: answered };
  await probe();
  const line = logged.split("\n").find((l) => l.startsWith(`[health] anthropic ${AI_GENERATE_MODEL} 400:`));
  assert.ok(line, `no log line for the failing model in:\n${logged}`);
  assert.match(line, /credit balance is too low/, "the reason was not logged");
  assert.ok(!line.includes("x".repeat(301)), "more than 300 characters of the body were logged");
  assert.ok(!logged.includes(`[health] anthropic ${AI_MODEL} `), "the model that answered was logged as failing");
});

// ── What the source has to keep saying ────────────────────────────────────

test("the route is answered at request time, never from the build", () => {
  // Next 16 treats a GET handler as dynamic by default already, but a handler
  // that reads no request looks static, and a prerendered health check would
  // report the build's answer for ever.
  const code = withoutComments(src("app/api/health/ai/route.ts"));
  assert.match(code, /^export const dynamic = "force-dynamic";$/m);
});

test("the workflow asks on a schedule, retries once, and fails the run", () => {
  // The comments go first: a step described in a comment isn't a step.
  const yml = src(".github/workflows/ai-health.yml")
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");
  assert.match(yml, /^\s*schedule:\s*$/m);
  assert.match(yml, /cron:\s*"17 \*\/2 \* \* \*"/);
  assert.match(yml, /^\s*workflow_dispatch:/m, "no way to run it by hand");

  const steps = yml.split(/^\s*- name:/m).slice(1);
  const ai = steps.find((s) => s.includes("https://stydra.xyz/api/health/ai"));
  assert.ok(ai, "no step asks /api/health/ai");
  assert.match(ai, /--max-time 60/);
  assert.match(ai, /sleep 90/, "no wait before the retry");

  const curling = steps.filter((s) => /\bcurl\b/.test(s));
  assert.equal(curling.length, 2, "the AI check and the homepage check");
  for (const step of curling) {
    const name = step.split("\n")[0].trim();
    const error = step.indexOf("::error title=");
    const exit = step.search(/^\s*exit 1\s*$/m);
    assert.ok(error >= 0, `"${name}" never reports an error`);
    // Without it the run passes, and GitHub emails nobody.
    assert.ok(exit > error, `"${name}" reports an error and then doesn't fail the run`);
  }
});

test("a refusal on /try is logged with the provider's body", () => {
  // The 2026-09-24 line said only `400`. The reason was in the body.
  const code = withoutComments(src("app/api/try/route.ts"));
  const call = 'console.error("[try] anthropic refused:"';
  const at = code.indexOf(call);
  assert.ok(at >= 0, "the refusal log line is gone");
  const args = code.slice(at, closeParen(code, at + "console.error(".length - 1));
  const logs = /anthropicRes\.status,\s*(\w+)\.slice\(0,\s*500\)/.exec(args);
  assert.ok(logs, `the refusal logs no body: ${args}`);
  const read = code.search(new RegExp(String.raw`const ${logs[1]} = await anthropicRes\.text\(\)`));
  assert.ok(read >= 0 && read < at, `${logs[1]} is not the refused response's body`);

  // And the visitor's demo is handed back before the body is waited on.
  const refund = code.lastIndexOf("await refundDemo(claim.attemptId);", read);
  assert.ok(refund >= 0 && code.slice(refund, read).split("\n").length <= 3, "the refund no longer comes first");
});
