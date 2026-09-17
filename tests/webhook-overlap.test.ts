/**
 * One subscription expiring must not cancel a plan another one is paying for.
 *
 * db/plan-updated-at.sql made the webhook apply events in the order the
 * subscription changed rather than the order they arrived. That is the right
 * rule for one subscription and exactly the wrong rule for two, and a student
 * ends up with two by doing something perfectly ordinary:
 *
 *   1. They are on Pro — subscription A.
 *   2. They hit a Max feature and buy Max from the upgrade wall. That is a
 *      fresh checkout, so Lemon Squeezy creates subscription B, and B's event
 *      is the newest thing on the row, so it applies. plan = max.
 *   3. They cancel Pro, because nobody wants to pay for two.
 *   4. A's grace period ends. subscription_expired arrives for A carrying a
 *      timestamp genuinely later than B's creation, because it happened later.
 *      It clears the watermark. A Max customer is set to free.
 *
 * A renewal does the same thing more quietly: A merely renewing sends
 * subscription_updated with status active and the Pro variant, and demotes them
 * a tier without anyone cancelling anything.
 *
 * Time can't tell those apart, because time is not what's wrong — the event is
 * about a subscription that is no longer the one paying for this account. So
 * the id of the subscription that granted the plan is recorded alongside it,
 * and an event from a different one may not lower the plan. Events that grant
 * the same tier or better are never checked, so an upgrade is never held back
 * by the subscription it replaces. See db/plan-subscription.sql.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { subscriptionRef } from "../lib/subscription";
import { saveProfileIfNewer, PLAN_UPDATED_AT, PLAN_SUBSCRIPTION_ID } from "../lib/profile";
import { fakeWriteClient, type Call } from "./fake-write-client";

const ROOT = join(import.meta.dirname, "..");
const ROUTE = "app/api/webhooks/lemonsqueezy/route.ts";
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const ROW = [{ id: "p1" }];
const AT = "2026-07-28T12:00:00.000Z";
/** The Pro subscription, and the Max one that replaced it. */
const A = "111111";
const B = "222222";

const NEWER = `${PLAN_UPDATED_AT}.is.null,${PLAN_UPDATED_AT}.lt."${AT}"`;
const steps = (calls: Call[]) => calls.map((c) => c.op);

/** The ownership expression the guarded UPDATE carried, or undefined. */
function owns(calls: Call[], i = 0): string | undefined {
  return calls[i].or[1];
}

// ── Which subscription the event is about ──────────────────────────────────

test("the id travels with the event, because the timestamp can't identify it", () => {
  assert.equal(subscriptionRef("123456"), "123456");
  assert.equal(subscriptionRef("sub_9aF-3"), "sub_9aF-3", "not every id has to be digits");
});

test("a subscription id that isn't one means no check, not a refusal", () => {
  // A payload we can't read the id from must not cost somebody their upgrade.
  for (const raw of [undefined, null, 42, "", {}, ["1"]]) {
    assert.equal(subscriptionRef(raw), null, `accepted ${JSON.stringify(raw) ?? "undefined"}`);
  }
});

test("the id can't carry a quote or a comma into the filter around it", () => {
  // It is interpolated into a PostgREST or() expression, where either one ends
  // the value early and changes which rows the UPDATE is aimed at.
  for (const raw of ['1","x', "1,plan.eq.max", '1"', "1 2", "a".repeat(65), "a.b"]) {
    assert.equal(subscriptionRef(raw), null, `accepted ${raw}`);
  }
});

// ── The guard ──────────────────────────────────────────────────────────────

test("an expiry may only clear the plan the same subscription granted", async () => {
  const { client, calls } = fakeWriteClient([{ data: ROW }]);
  await saveProfileIfNewer(client, "user-1", { plan: "free" }, AT, A);

  const filter = owns(calls);
  assert.ok(filter, "the write carried no ownership condition at all");
  assert.match(filter, new RegExp(`${PLAN_SUBSCRIPTION_ID}\\.eq\\."${A}"`));
  // Only free — a row on pro or max is a row this expiry doesn't speak for.
  assert.match(filter, /plan\.in\.\("free"\)/);
});

test("a plan that doesn't know which subscription paid still lets go of it", async () => {
  // Every row predating db/plan-subscription.sql, and anything set by hand.
  // Refusing those would keep cancelled accounts on a paid tier forever.
  const { client, calls } = fakeWriteClient([{ data: ROW }]);
  await saveProfileIfNewer(client, "user-1", { plan: "free" }, AT, A);
  assert.match(owns(calls)!, new RegExp(`${PLAN_SUBSCRIPTION_ID}\\.is\\.null`));
});

test("an upgrade is never held back by the subscription it replaces", async () => {
  // B is new, so the row still names A. Buying Max must not wait for that.
  const { client, calls } = fakeWriteClient([{ data: ROW }]);
  await saveProfileIfNewer(client, "user-1", { plan: "max" }, AT, B);
  assert.match(owns(calls)!, /plan\.in\.\("free","pro","max"\)/);
});

test("a renewal of the plan already recorded applies without owning it", async () => {
  // Same tier is not a downgrade. Pro renewing on a pro row lands either way.
  const { client, calls } = fakeWriteClient([{ data: ROW }]);
  await saveProfileIfNewer(client, "user-1", { plan: "pro" }, AT, A);
  const filter = owns(calls)!;
  assert.match(filter, /plan\.in\.\("free","pro"\)/);
  assert.doesNotMatch(filter, /"max"/, "a pro event must not be allowed to overwrite max");
});

test("the row's own plan being unset is not a reason to refuse", async () => {
  const { client, calls } = fakeWriteClient([{ data: ROW }]);
  await saveProfileIfNewer(client, "user-1", { plan: "free" }, AT, A);
  assert.match(owns(calls)!, /plan\.is\.null/);
});

test("the two conditions are ANDed, not folded into one disjunction", async () => {
  // Folded together they would be an OR, and a stale event would pass by
  // merely owning the plan — which reopens the bug the watermark closed.
  const { client, calls } = fakeWriteClient([{ data: ROW }]);
  await saveProfileIfNewer(client, "user-1", { plan: "free" }, AT, A);

  assert.equal(calls[0].or.length, 2, "one expression means one condition");
  assert.equal(calls[0].or[0], NEWER, "the watermark has to still be there");
});

test("the write records which subscription granted the plan", async () => {
  // Without this the next event has nothing to be checked against, and the
  // guard is a filter on a column that is null on every row.
  const { client, calls } = fakeWriteClient([{ data: ROW }]);
  await saveProfileIfNewer(client, "user-1", { plan: "max" }, AT, B);
  assert.deepEqual(calls[0].payload, {
    plan: "max",
    [PLAN_UPDATED_AT]: AT,
    [PLAN_SUBSCRIPTION_ID]: B,
  });
});

test("a write that can't lower the plan isn't asked to own one", async () => {
  // A payload that only refreshes the portal URL takes nothing away.
  const { client, calls } = fakeWriteClient([{ data: ROW }]);
  await saveProfileIfNewer(client, "user-1", { customer_portal_url: "https://x" }, AT, A);
  assert.deepEqual(calls[0].or, [NEWER]);
});

test("no id in the payload means no ownership check, not a refused purchase", async () => {
  const { client, calls } = fakeWriteClient([{ data: ROW }]);
  const r = await saveProfileIfNewer(client, "user-1", { plan: "pro" }, AT, null);
  assert.equal(r.error, null);
  assert.deepEqual(calls[0].or, [NEWER]);
  assert.deepEqual(calls[0].payload, { plan: "pro", [PLAN_UPDATED_AT]: AT });
});

// ── The bug, in the order it happens ───────────────────────────────────────

test("the Pro subscription expiring no longer cancels the Max one", async () => {
  // The guarded update matches nothing — the row is on max and names B — the
  // row is there, and the plan is left alone.
  const { client, calls } = fakeWriteClient([{ data: [] }, { data: ROW }]);
  const r = await saveProfileIfNewer(client, "user-1", { plan: "free" }, AT, A);

  assert.equal(r.error, null);
  assert.equal(r.skipped, true, "the expiry from the old subscription was applied");
  assert.equal(r.created, false);
  assert.deepEqual(steps(calls), ["update", "select"], "nothing may be written after the guard refuses");
});

test("a refused event never inserts a second profile row", async () => {
  const { client, calls } = fakeWriteClient([{ data: [] }, { data: ROW }]);
  await saveProfileIfNewer(client, "user-1", { plan: "free" }, AT, A);
  assert.equal(calls.filter((c) => c.op === "insert").length, 0);
});

test("a first subscription still creates the profile it belongs to", async () => {
  const { client, calls } = fakeWriteClient([{ data: [] }, { data: [] }, {}]);
  const r = await saveProfileIfNewer(client, "user-1", { plan: "pro" }, AT, A);

  assert.equal(r.created, true);
  assert.deepEqual(steps(calls), ["update", "select", "insert"]);
  assert.deepEqual(calls[2].payload, {
    user_id: "user-1",
    plan: "pro",
    [PLAN_UPDATED_AT]: AT,
    [PLAN_SUBSCRIPTION_ID]: A,
  });
});

// ── Before the SQL is run ──────────────────────────────────────────────────

for (const code of ["42703", "PGRST204"]) {
  test(`a database without plan_subscription_id still applies the purchase (${code})`, async () => {
    // A deploy can reach production before the migration does. It falls back to
    // the watermark alone rather than all the way to an unguarded write — the
    // other migration may well have been run.
    const { client, calls } = fakeWriteClient([
      { error: { code, message: "column profiles.plan_subscription_id does not exist" } },
      { data: ROW },
    ]);
    const r = await saveProfileIfNewer(client, "user-1", { plan: "pro" }, AT, A);

    assert.equal(r.error, null);
    assert.equal(r.unlinked, true, "the caller has no way to log what it couldn't check");
    assert.equal(r.ungated, false, "the watermark still ran, so don't send them to the wrong file");
    assert.equal(r.skipped, false);
    assert.deepEqual(steps(calls), ["update", "update"]);
    assert.deepEqual(calls[1].payload, { plan: "pro", [PLAN_UPDATED_AT]: AT },
      "the column it just refused must not be sent again");
    assert.deepEqual(calls[1].or, [NEWER], "and the filter that named it must be gone too");
  });
}

test("a database with neither column still applies the purchase", async () => {
  const { client, calls } = fakeWriteClient([
    { error: { code: "42703", message: "column profiles.plan_subscription_id does not exist" } },
    { error: { code: "42703", message: "column profiles.plan_updated_at does not exist" } },
    { data: ROW },
  ]);
  const r = await saveProfileIfNewer(client, "user-1", { plan: "pro" }, AT, A);

  assert.equal(r.error, null);
  assert.equal(r.ungated, true);
  assert.equal(r.unlinked, true);
  assert.deepEqual(steps(calls), ["update", "update", "update"]);
  assert.deepEqual(calls[2].payload, { plan: "pro" });
  assert.deepEqual(calls[2].or, []);
});

test("a real failure on the linked write is not retried without the guard", async () => {
  // Permission denied is not a missing column, and running the write again
  // with one fewer condition would be an attempt to get around it.
  const { client, calls } = fakeWriteClient([{ error: { code: "42501", message: "permission denied" } }]);
  const r = await saveProfileIfNewer(client, "user-1", { plan: "free" }, AT, A);

  assert.equal(r.error?.code, "42501");
  assert.equal(r.unlinked, false);
  assert.equal(r.ungated, false);
  assert.deepEqual(steps(calls), ["update"]);
});

// ── The webhook uses it ────────────────────────────────────────────────────

test("the webhook tells the write which subscription the event was about", () => {
  const code = src(ROUTE);
  assert.match(code, /const subscription = subscriptionRefFor\(event, payload\.data\)/);
  assert.match(code, /saveProfileIfNewer\(admin, userId, fields, changedAt, subscription\)/);
});

test("what the ownership check couldn't do is written down where it happened", () => {
  const code = src(ROUTE);
  const missing = code.slice(
    code.indexOf("if (unlinked)"),
    code.indexOf("return NextResponse.json({ ok: true, plan: newPlan })"),
  );
  assert.notEqual(missing.length, 0, "nothing acts on the unlinked result");
  assert.match(missing, /db\/plan-subscription\.sql/, "the warning doesn't say which file to run");
  assert.doesNotMatch(missing, /db\/plan-updated-at\.sql/, "that one may already have been run");
  assert.match(code, /console\.warn\([^)]*no subscription id/);
});

test("a refused delivery isn't logged as staleness when it may not be", () => {
  // Either guard can be the one that refused, and telling somebody a Max
  // customer's expiry was "stale" sends them looking at timestamps.
  const code = src(ROUTE);
  const refused = code.slice(code.indexOf("if (skipped)"), code.indexOf("if (!changedAt)"));
  assert.notEqual(refused.length, 0, "nothing acts on the skipped result");
  assert.match(refused, /newer or stronger/);
  assert.match(refused, /\$\{subscription \?\? "unknown"\}/, "the log doesn't say which subscription");
  assert.doesNotMatch(refused, /status: 500/);
});
