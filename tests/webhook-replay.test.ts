/**
 * A retried Lemon Squeezy delivery must not undo a newer one.
 *
 * The bug: the webhook applied whatever arrived, in arrival order. Lemon
 * Squeezy retries a failed delivery by re-sending the payload it already sent,
 * so an expiry that failed an hour ago can land after the resubscription that
 * replaced it — and it sets a paying customer to free, on every screen at once,
 * with nothing to correct it until the next renewal weeks later. An exact
 * re-delivery of a *successful* event does the same thing more quietly.
 *
 * What stands between the two is the subscription's own `updated_at`, recorded
 * on the profile and compared inside the UPDATE's filter. See
 * db/plan-updated-at.sql.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { subscriptionUpdatedAt } from "../lib/subscription";
import { saveProfile, saveProfileIfNewer, PLAN_UPDATED_AT } from "../lib/profile";
import { fakeWriteClient, type Call } from "./fake-write-client";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const ROUTE = "app/api/webhooks/lemonsqueezy/route.ts";

const ROW = [{ id: "p1" }];
const AT = "2026-07-28T12:00:00.000Z";

// ── The ordering key ───────────────────────────────────────────────────────

test("the event carries the moment the subscription changed", () => {
  // Lemon Squeezy sends microseconds; Postgres and Date both round-trip it.
  assert.equal(subscriptionUpdatedAt("2026-07-28T12:00:00.000000Z"), AT);
  assert.equal(subscriptionUpdatedAt("2026-07-28T12:00:00Z"), AT);
});

test("a timestamp that isn't one doesn't become a filter", () => {
  // It is interpolated into a PostgREST expression, so anything that survives
  // parsing has to be a date and nothing else.
  for (const raw of [undefined, null, 42, "", "yesterday", {}, `2026-01-01","x`]) {
    assert.equal(subscriptionUpdatedAt(raw), null, `accepted ${JSON.stringify(raw)}`);
  }
});

test("the ordering key can't carry a quote or a comma out of the payload", () => {
  // The two characters that would end the value early inside `or(...)`.
  const at = subscriptionUpdatedAt("2026-07-28T12:00:00.000000Z");
  assert.ok(at && /^[\d\-T:.]+Z$/.test(at), `not a bare ISO timestamp: ${at}`);
});

// ── The write ──────────────────────────────────────────────────────────────

/** What each statement was, ignoring which rows it was aimed at. */
const steps = (calls: Call[]) => calls.map((c) => c.op);

test("a newer event is applied, and records that it was", () => {
  const { client, calls } = fakeWriteClient([{ data: ROW }]);
  return saveProfileIfNewer(client, "user-1", { plan: "pro" }, AT).then((r) => {
    assert.equal(r.error, null);
    assert.equal(r.skipped, false);
    assert.deepEqual(steps(calls), ["update"]);
    assert.deepEqual(
      calls[0].payload,
      { plan: "pro", [PLAN_UPDATED_AT]: AT },
      "the watermark has to move, or the next stale event passes",
    );
  });
});

test("the comparison happens in the database, not before it", () => {
  // Read-then-write would let two deliveries in flight both decide they were
  // the newer one. The condition travels with the UPDATE instead.
  const { client, calls } = fakeWriteClient([{ data: ROW }]);
  return saveProfileIfNewer(client, "user-1", { plan: "pro" }, AT).then(() => {
    assert.deepEqual(calls[0].or, [`${PLAN_UPDATED_AT}.is.null,${PLAN_UPDATED_AT}.lt."${AT}"`]);
    assert.deepEqual(calls[0].filters, [["user_id", "user-1"]]);
  });
});

test("a retried expiry no longer takes back a plan somebody is paying for", async () => {
  // The whole bug, in the order it happens: the guarded update matches nothing
  // because the row's watermark is already newer, the row is there, and the
  // plan is left alone.
  const { client, calls } = fakeWriteClient([{ data: [] }, { data: ROW }]);
  const r = await saveProfileIfNewer(client, "user-1", { plan: "free" }, AT);

  assert.equal(r.error, null);
  assert.equal(r.skipped, true, "the stale expiry was applied");
  assert.equal(r.created, false);
  assert.deepEqual(steps(calls), ["update", "select"], "nothing may be written after the guard refuses");
});

test("a refused event never inserts a second profile row", async () => {
  // Without db/profiles-unique.sql — it has been run on ours, but this code is
  // written for the table and not for one database — an insert aimed at an
  // existing row succeeds,
  // and a duplicate profile reads as an unsubscribed account everywhere. So the
  // 0-row update asks whether the row is there rather than finding out by
  // inserting.
  const { client, calls } = fakeWriteClient([{ data: [] }, { data: ROW }]);
  await saveProfileIfNewer(client, "user-1", { plan: "free" }, AT);

  assert.equal(calls.filter((c) => c.op === "insert").length, 0);
  assert.deepEqual(calls[1].filters, [["user_id", "user-1"]], "the existence check has to be about this user");
});

test("a first subscription still creates the profile it belongs to", async () => {
  // No row means no watermark, so there is nothing for the event to be stale
  // against — and someone who just paid must not be dropped because their
  // profile row didn't exist yet.
  const { client, calls } = fakeWriteClient([{ data: [] }, { data: [] }, {}]);
  const r = await saveProfileIfNewer(client, "user-1", { plan: "pro" }, AT);

  assert.equal(r.error, null);
  assert.equal(r.created, true);
  assert.equal(r.skipped, false);
  assert.deepEqual(steps(calls), ["update", "select", "insert"]);
  assert.deepEqual(calls[2].payload, { user_id: "user-1", plan: "pro", [PLAN_UPDATED_AT]: AT });
});

test("losing the race to create the row re-runs the check against the winner", async () => {
  // Whoever created the row may have written something newer in the meantime,
  // so the retry is guarded too rather than overwriting blindly.
  const { client, calls } = fakeWriteClient([
    { data: [] },
    { data: [] },
    { error: { code: "23505", message: "duplicate key value violates unique constraint" } },
    { data: [] },
  ]);
  const r = await saveProfileIfNewer(client, "user-1", { plan: "free" }, AT);

  assert.equal(r.error, null);
  assert.equal(r.skipped, true, "the row that won the race was newer");
  assert.deepEqual(steps(calls), ["update", "select", "insert", "update"]);
  assert.deepEqual(calls[3].or, [`${PLAN_UPDATED_AT}.is.null,${PLAN_UPDATED_AT}.lt."${AT}"`]);
});

test("a failed existence check is reported, not read as an empty account", async () => {
  const { client } = fakeWriteClient([
    { data: [] },
    { error: { code: "42501", message: "permission denied" } },
  ]);
  const r = await saveProfileIfNewer(client, "user-1", { plan: "pro" }, AT);

  assert.equal(r.error?.code, "42501");
  assert.equal(r.created, false);
  assert.equal(r.skipped, false);
});

// ── Before the SQL is run ──────────────────────────────────────────────────

for (const code of ["42703", "PGRST204"]) {
  test(`a database without the column still applies the purchase (${code})`, async () => {
    // A deploy can reach production before the migration does. Refusing writes
    // until then would mean everyone who paid in between got the free tier.
    const { client, calls } = fakeWriteClient([
      { error: { code, message: "column profiles.plan_updated_at does not exist" } },
      { data: ROW },
    ]);
    const r = await saveProfileIfNewer(client, "user-1", { plan: "pro" }, AT);

    assert.equal(r.error, null);
    assert.equal(r.ungated, true, "the caller has no way to log what it couldn't check");
    assert.equal(r.skipped, false);
    assert.deepEqual(steps(calls), ["update", "update"]);
    assert.deepEqual(calls[1].payload, { plan: "pro" }, "the column it just refused must not be sent again");
    assert.deepEqual(calls[1].or, [], "and the filter that named it must be gone too");
  });
}

test("a real failure is not mistaken for a missing column", async () => {
  const { client } = fakeWriteClient([{ error: { code: "42501", message: "permission denied" } }]);
  const r = await saveProfileIfNewer(client, "user-1", { plan: "pro" }, AT);

  assert.equal(r.error?.code, "42501");
  assert.equal(r.ungated, false);
});

// ── The unguarded callers are untouched ────────────────────────────────────

test("every other profile write still writes unconditionally", async () => {
  // saveProfile is the settings page, the username save, the avatar save. None
  // of them has an ordering key, and adding a guard to them would silently drop
  // writes.
  const { client, calls } = fakeWriteClient([{ data: [] }, {}]);
  const r = await saveProfile(client, "user-1", { username: "ana" });

  assert.equal(r.created, true);
  assert.deepEqual(steps(calls), ["update", "insert"], "an unguarded write must not read first");
  assert.deepEqual(calls[0].or, []);
});

// ── The webhook uses it ────────────────────────────────────────────────────

test("the webhook orders deliveries by the subscription, not by arrival", () => {
  const code = src(ROUTE);
  assert.match(code, /subscriptionUpdatedAt\(payload\.data\?\.attributes\?\.updated_at\)/);
  assert.match(code, /saveProfileIfNewer\(admin, userId, fields, changedAt, subscription\)/);
});

test("a stale delivery is answered 200, not retried forever", () => {
  // 500 would put it back in Lemon Squeezy's retry queue to be refused again.
  const code = src(ROUTE);
  const stale = code.slice(code.indexOf("if (skipped)"), code.indexOf("if (!changedAt)"));
  assert.notEqual(stale.length, 0, "nothing acts on the skipped result");
  assert.match(stale, /NextResponse\.json\(\{ ok: true, stale: true/);
  assert.doesNotMatch(stale, /status: 500/);
});

test("what the ordering check couldn't do is written down where it happened", () => {
  // Both silent failures: a payload with no timestamp, and a database without
  // the column. Neither shows up anywhere but the webhook log.
  const code = src(ROUTE);
  assert.match(code, /console\.warn\([^)]*no updated_at/);

  // Sliced to the branch, because the comment at the top of the file names the
  // migration too — and a comment is not what somebody reading a production log
  // at 2am has in front of them.
  const missing = code.slice(code.indexOf("if (ungated)"), code.indexOf("if (unlinked)"));
  assert.notEqual(missing.length, 0, "nothing acts on the ungated result");
  assert.match(missing, /db\/plan-updated-at\.sql/, "the warning doesn't say which file to run");
  assert.doesNotMatch(missing, /db\/plan-subscription\.sql/, "that one is a different column");
});
