/**
 * The cron secret is compared in constant time.
 *
 * `auth !== \`Bearer ${secret}\`` is correct and still leaks: a string compare
 * stops at the first differing character, so the time a wrong guess takes is a
 * measure of how much of it was right. `sameSecret` hashes both sides first, so
 * `timingSafeEqual` always sees two 32-byte buffers — no length check to leak
 * the length, and no throw on a header of the wrong size.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sameSecret } from "../lib/secret-compare";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

test("sameSecret accepts the exact value and nothing else", () => {
  assert.equal(sameSecret("Bearer s3cret", "Bearer s3cret"), true);
  assert.equal(sameSecret("Bearer s3creT", "Bearer s3cret"), false);
  assert.equal(sameSecret("Bearer s3cret ", "Bearer s3cret"), false);
  assert.equal(sameSecret("Bearer ", "Bearer s3cret"), false);
});

test("sameSecret answers false, not a throw, for a missing or odd-length header", () => {
  // timingSafeEqual throws on unequal lengths; a throw here would be a 500
  // that tells the caller their guess was the wrong length.
  assert.equal(sameSecret(null, "Bearer s3cret"), false);
  assert.equal(sameSecret(undefined, "Bearer s3cret"), false);
  assert.equal(sameSecret("", "Bearer s3cret"), false);
  assert.equal(sameSecret("x".repeat(10_000), "Bearer s3cret"), false);
});

test("the reminder cron checks its bearer with sameSecret, not a string compare", () => {
  const s = withoutComments(src("app/api/cron/reminders/route.ts"));
  assert.match(s, /sameSecret\(\s*req\.headers\.get\("authorization"\)\s*,\s*`Bearer \$\{secret\}`\s*\)/);
  assert.doesNotMatch(s, /[!=]==?\s*`Bearer \$\{/, "a plain compare against the bearer string is back");
});
