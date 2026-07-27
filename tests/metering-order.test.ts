/**
 * Where the usage counter moves, relative to everything a route can refuse.
 *
 * Every metered route used to meter first and validate second: an oversize
 * paste, an unsupported image format, a malformed body, a missing API key —
 * all of them spent an attempt and returned an error. On the free plan that is
 * one of three packs a month.
 *
 * This is a structural property, not a behavioural one, so it's checked
 * structurally. That has an obvious weakness — it reads source text, so it can
 * be fooled — but the failure it guards against is someone adding a route by
 * copying the shape of an existing one, and the shape is exactly what it reads.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const API = join(import.meta.dirname, "..", "app", "api");

/** Every route file under app/api, as { name, source }. */
function routes(): { name: string; src: string }[] {
  return readdirSync(API, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ name: e.name, path: join(API, e.name, "route.ts") }))
    .filter((r) => {
      try {
        readFileSync(r.path);
        return true;
      } catch {
        return false;
      }
    })
    .map((r) => ({ name: r.name, src: readFileSync(r.path, "utf8") }));
}

const metered = () => routes().filter((r) => r.src.includes("enforceRateLimit("));

/** Position of the first match, or -1. Comments are stripped so prose about
 *  the limiter doesn't read as a call to it. */
function at(src: string, needle: string | RegExp): number {
  const code = src.replace(/^\s*(\/\/.*|\*.*|\/\*.*)$/gm, "");
  return typeof needle === "string" ? code.indexOf(needle) : (code.search(needle) ?? -1);
}

test("there are metered routes to check", () => {
  // Guards the whole file: a rename that made routes() return nothing would
  // otherwise turn every assertion below into a vacuous pass.
  assert.ok(metered().length >= 10, `only found ${metered().length} metered routes`);
});

test("the body is parsed before the attempt is counted", () => {
  const wrong = metered()
    .filter((r) => /await re(q|quest)\.json\(\)/.test(r.src))
    .filter((r) => at(r.src, /await re(q|quest)\.json\(\)/) > at(r.src, "enforceRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these count an attempt before they can read the request");
});

test("the API key is checked before the attempt is counted", () => {
  const wrong = metered()
    .filter((r) => r.src.includes("ANTHROPIC_API_KEY"))
    .filter((r) => at(r.src, "ANTHROPIC_API_KEY") > at(r.src, "enforceRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these charge a student for our own missing key");
});

test("no route asserts the API key is present with `!`", () => {
  // `process.env.ANTHROPIC_API_KEY!` sends the header as the string "undefined"
  // and comes back a 401, which reads to the student as "retry" — into a wall.
  const wrong = routes()
    .filter((r) => r.src.includes("ANTHROPIC_API_KEY!"))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "use aiNotConfigured() instead");
});

test("every route that spends money upstream can hand the attempt back", () => {
  // The counter has to move before the expensive call — concurrent requests
  // would otherwise both read a count that hasn't caught up — so a route that
  // can fail after that point needs a way to undo it.
  const exempt = new Set([
    // No model call at all: local ZIP+XML parsing, so its cap is a burst guard
    // on function time. Nothing downstream of the counter can fail expensively.
    "extract-doc",
  ]);
  const wrong = metered()
    .filter((r) => !exempt.has(r.name))
    .filter((r) => !r.src.includes("refundRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these can fail after charging, with no refund");
});

test("no route trusts the model's reply to be text", () => {
  // `data.content?.[0]?.text` is a field out of JSON.parse. Annotating it
  // `: string` convinced TypeScript and nothing else; a non-string reaching
  // React is a thrown error, not a bad render. displayText() is the check.
  const wrong = routes()
    .filter((r) => /content\?\.\[0\]\?\.text/.test(r.src))
    .filter((r) => !r.src.includes("displayText("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these hand the model's reply straight to the client");
});

test("a refund never runs before the charge it undoes", () => {
  const wrong = metered()
    .filter((r) => r.src.includes("refundRateLimit("))
    .filter((r) => at(r.src, "refundRateLimit(") < at(r.src, "enforceRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these refund on a path that was never charged");
});
