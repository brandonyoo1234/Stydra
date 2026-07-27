/**
 * Nothing the AI provider says about our account may reach a student.
 *
 * The routes used to forward the provider's own error text — /api/generate sent
 * the whole raw body. Those strings name our billing state, whether our key is
 * valid, and our organization's rate limits. The bodies below are the real
 * shapes Anthropic returns.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { aiUpstreamFailure, aiEmptyResponse } from "../lib/ai-error";

/** Substrings that would mean we leaked something about our own account. */
const NEVER = [
  "credit balance",
  "x-api-key",
  "organization",
  "rate limit of",
  "Overloaded",
  "invalid_api_key",
  "billing",
];

const upstream = (status: number, body: string) =>
  new Response(body, { status, headers: { "Content-Type": "application/json" } });

const CASES: [string, number, string][] = [
  [
    "expired key",
    401,
    '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
  ],
  [
    "no credit",
    400,
    '{"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."}}',
  ],
  [
    "org rate limit",
    429,
    '{"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed your organization\'s rate limit of 400,000 input tokens per minute."}}',
  ],
  ["overloaded", 529, '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'],
  ["upstream 503", 503, '{"type":"error","error":{"type":"api_error","message":"Internal server error"}}'],
  ["html gateway page", 502, "<html><body>502 Bad Gateway</body></html>"],
];

for (const [name, status, body] of CASES) {
  test(`${name}: nothing about our account reaches the client`, async () => {
    const res = await aiUpstreamFailure("test", upstream(status, body));
    const text = JSON.stringify(await res.json());
    for (const secret of NEVER) {
      assert.ok(
        !text.toLowerCase().includes(secret.toLowerCase()),
        `leaked "${secret}" in: ${text}`
      );
    }
  });
}

test("capacity failures say to retry; the rest admit fault", async () => {
  for (const status of [429, 503, 529]) {
    const res = await aiUpstreamFailure("test", upstream(status, "{}"));
    assert.equal(res.status, 503, `upstream ${status} should read as capacity`);
    assert.equal((await res.json()).code, "ai_busy");
  }
  // Telling someone to come back in a minute is a lie when the key is expired.
  for (const status of [400, 401, 403, 404, 500]) {
    const res = await aiUpstreamFailure("test", upstream(status, "{}"));
    assert.equal(res.status, 502, `upstream ${status} should not read as capacity`);
    assert.equal((await res.json()).code, "ai_unavailable");
  }
});

test("an unreadable upstream body doesn't turn a 502 into a crash", async () => {
  const broken = new Response(
    new ReadableStream({
      start(controller) {
        controller.error(new Error("connection reset mid-body"));
      },
    }),
    { status: 502 }
  );
  const res = await aiUpstreamFailure("test", broken);
  assert.equal(res.status, 502);
  assert.equal((await res.json()).code, "ai_unavailable");
});

test("an empty completion is its own code, and says retrying works", async () => {
  const res = aiEmptyResponse("test");
  const body = await res.json();
  assert.equal(res.status, 502);
  assert.equal(body.code, "ai_empty");
  assert.ok(body.error.length > 10);
});
