/**
 * A checkout id that isn't an id must not read as a database outage.
 *
 * The Lemon Squeezy webhook identifies the buyer from
 * `meta.custom_data.user_id`, which our own checkout links put there. That
 * value goes to PostgREST as a filter on a uuid column, and PostgREST hands a
 * malformed one to Postgres, which answers `22P02 invalid input syntax for
 * type uuid`.
 *
 * The route only knew "the write failed". So a purchase that could never be
 * applied produced the same log line as a Supabase blip — `failed to set plan`
 * — and the same 500, which put the delivery back in Lemon Squeezy's retry
 * queue to be re-sent with the identical id and fail identically, while the
 * person who paid us sat on the free plan and nothing said so.
 *
 * The shape is checked before any of that, and the failure is named: no write,
 * no retry loop, and a log line with the buyer's email in it, because applying
 * that purchase by hand is the only thing left that can work.
 *
 * There is no database here, so the route's wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { isUuid, forLog } from "../lib/uuid";

const ROOT = join(import.meta.dirname, "..");

/** The same code with its comments taken out, so prose can't satisfy a guard. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

const ROUTE_PATH = "app/api/webhooks/lemonsqueezy/route.ts";
const ROUTE = withoutComments(readFileSync(join(ROOT, ROUTE_PATH), "utf8"));

/** The source between two markers, asserted non-empty so a rename can't turn a
 *  guard into an assertion about the empty string. */
function between(source: string, from: string, to: string): string {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + 1);
  assert.notEqual(start, -1, `missing: ${from}`);
  assert.ok(end > start, `missing after ${from}: ${to}`);
  return source.slice(start, end);
}

// ── The shape ──────────────────────────────────────────────────────────────

test("a real user id passes in whichever case Postgres gave it back", () => {
  assert.equal(isUuid("3f2504e0-4f89-11d3-9a0c-0305e82c3301"), true);
  assert.equal(isUuid("3F2504E0-4F89-11D3-9A0C-0305E82C3301"), true, "Postgres accepts upper too");
  assert.equal(isUuid("3f2504E0-4f89-11D3-9a0c-0305e82c3301"), true);
});

test("a checkout id that isn't a user id is refused before the database sees it", () => {
  // Everything here reaches Postgres as 22P02 — an error about syntax, logged
  // by a caller that only knows the write didn't land.
  for (const bad of ["", "garbage", "null", "undefined", "user-1", "0", "12345"]) {
    assert.equal(isUuid(bad), false, `accepted ${JSON.stringify(bad)}`);
  }
});

test("a value that isn't even a string is refused rather than stringified", () => {
  // `custom_data` is whatever came over the wire. JSON gives numbers, objects
  // and nulls, and `${null}` is a perfectly good filter value.
  for (const bad of [undefined, null, 42, {}, [], true, ["3f2504e0-4f89-11d3-9a0c-0305e82c3301"]]) {
    assert.equal(isUuid(bad), false, `accepted ${JSON.stringify(bad) ?? "undefined"}`);
  }
});

test("a near miss is a miss, because the database counts the characters", () => {
  const ok = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
  assert.equal(isUuid(ok.slice(0, -1)), false, "one short");
  assert.equal(isUuid(`${ok}0`), false, "one long");
  assert.equal(isUuid(ok.replace("a", "g")), false, "not hex");
  assert.equal(isUuid(ok.replace("-", "")), false, "hyphens in the wrong places");
});

test("the id can't carry a quote or a comma into the filter around it", () => {
  // It is interpolated, not bound. A value that ends the expression early is
  // the difference between a filter on one row and a filter on all of them.
  const ok = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
  for (const bad of [`${ok}","x`, `${ok},plan.eq.max`, `${ok}'`, `"${ok}"`, `${ok} `, ` ${ok}`]) {
    assert.equal(isUuid(bad), false, `accepted ${bad}`);
  }
});

test("the shape is anchored, so a uuid buried in a longer string is still refused", () => {
  const ok = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
  assert.equal(isUuid(`x${ok}`), false);
  assert.equal(isUuid(`${ok}x`), false);
  assert.equal(isUuid(`${ok}\n${ok}`), false);
});

// ── The log line ───────────────────────────────────────────────────────────

test("a newline in the payload can't forge a second log entry", () => {
  // The value is the one thing in that line that came over the wire, and the
  // line exists so a human can find the purchase — a fake entry underneath it
  // is worse than no entry at all.
  assert.equal(forLog("a\nb"), "a b");
  assert.equal(forLog("a\r\n[ls-webhook] all fine"), "a [ls-webhook] all fine");
  assert.doesNotMatch(forLog("x\ny"), /\n/);
});

test("a kilobyte of payload can't bury the rest of the request", () => {
  const long = forLog("z".repeat(500));
  assert.equal(long.length, 61, "60 characters and the mark that says there were more");
  assert.match(long, /…$/);
  assert.equal(forLog("short"), "short", "and a short one is left alone");
});

test("a value that isn't a string still prints as something", () => {
  assert.equal(forLog(undefined), "undefined");
  assert.equal(forLog(42), "42");
});

// ── The route ──────────────────────────────────────────────────────────────

test("the id is checked before anything is written with it", () => {
  const check = ROUTE.indexOf("isUuid(userId)");
  assert.notEqual(check, -1, "the route never checks the id it was sent");
  assert.ok(check < ROUTE.indexOf("saveProfileIfNewer(admin"), "checked after the write it protects");
  assert.ok(check < ROUTE.indexOf('adminClient("ls-webhook")'),
    "a payload we already know we can't apply must not cost a Supabase round trip");
});

test("a purchase that can never be applied is not retried forever", () => {
  // 500 is right for the unmapped-variant case below it: those retries succeed
  // the moment the variant is renamed. Nothing anyone can change makes this
  // payload work, so a 500 would only fill the failed-delivery list with
  // entries that can't be cleared.
  const branch = between(ROUTE, "if (!isUuid(userId))", 'decision.kind === "unmapped"');
  assert.doesNotMatch(branch, /status: 500/);
  assert.match(branch, /NextResponse\.json\(\{ ok: true, unmatched: true, reason: "bad_user_id" \}\)/);
});

test("the money that got stuck says so at error level, with the email", () => {
  const branch = between(ROUTE, "if (!isUuid(userId))", 'decision.kind === "unmapped"');
  assert.match(branch, /console\.error\(/, "console.warn is for the purchase made outside our links");
  assert.match(branch, /PAID BUT NOT MATCHED/);
  assert.match(branch, /email: \$\{buyerEmail\}/, "nothing in the line identifies who paid");
  assert.match(branch, /forLog\(userId\)/, "the id itself goes in the log unsanitised");
});

test("the two unmatched exits are told apart in the body, not only in the log", () => {
  // Both answer 200 and both mean a human has to apply it. One is expected —
  // somebody bought outside our links — and one means our own checkout built a
  // bad id, which is a thing to go and fix.
  const missing = between(ROUTE, "if (!userId)", "if (!isUuid(userId))");
  assert.match(missing, /console\.warn\(/);
  assert.doesNotMatch(missing, /reason: "bad_user_id"/);
  assert.match(missing, /NextResponse\.json\(\{ ok: true, unmatched: true \}\)/);
});

test("the buyer's email is made safe once, for both of those lines", () => {
  assert.match(ROUTE, /const buyerEmail = forLog\(/);
  // And the raw attribute is not read a second time straight into a log.
  assert.doesNotMatch(ROUTE, /email: \$\{payload\.data\?\.attributes\?\.user_email/);
});

// ── One home for the shape ─────────────────────────────────────────────────

/** Every TypeScript file under a directory. */
function tsFiles(dir: string): string[] {
  const found: string[] = [];
  (function walk(rel: string) {
    for (const entry of readdirSync(join(ROOT, rel))) {
      const next = `${rel}/${entry}`;
      if (statSync(join(ROOT, next)).isDirectory()) walk(next);
      else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) found.push(next);
    }
  })(dir);
  return found;
}

test("the uuid shape is written down in one place", () => {
  // It was in delete-account too, guarding its own interpolated `or()`. Two
  // copies of a validator is one edit away from two validators.
  const copies = [...tsFiles("app"), ...tsFiles("lib")]
    .filter((rel) => rel !== "lib/uuid.ts")
    .filter((rel) => /\[0-9a-f\]\{8\}/i.test(readFileSync(join(ROOT, rel), "utf8")));
  assert.deepEqual(copies, []);
});

test("the account deletion still checks the id it interpolates", () => {
  const del = withoutComments(readFileSync(join(ROOT, "app/api/delete-account/route.ts"), "utf8"));
  // The check is still there and is still the same one — it moved behind
  // `eitherSide`, which calls `isUuid` and hands back a filter or nothing. That
  // it refuses everything that isn't a user id is tests/friendship.test.ts's
  // business; what matters here is that this route asks it rather than pasting
  // the id into an `or()` itself, and that it does something when told no.
  assert.match(del, /const mine = eitherSide\(uid\);/);
  assert.match(del, /if \(!mine\) \{[^}]*console\.error\(/);
  assert.match(del, /\.or\(mine\)/);
  assert.doesNotMatch(del, /\.or\(`/, "the filter is written out here again");
});
