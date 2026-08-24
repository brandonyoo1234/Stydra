/**
 * The plan decision behind the Lemon Squeezy webhook.
 *
 * Every branch here is a money branch. Getting it wrong in one direction gives
 * away paid features; getting it wrong in the other takes them from someone
 * who paid — and neither one raises an error anywhere, because the webhook
 * still returns 200 and the customer just sees the wrong tier.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { planForSubscriptionEvent, planFromVariant } from "../lib/subscription";

const decide = planForSubscriptionEvent;

test("a new paid subscription sets the plan", () => {
  assert.deepEqual(decide("subscription_created", "active", "Stydra Pro"), { kind: "set", plan: "pro" });
  assert.deepEqual(decide("subscription_created", "active", "Stydra Max"), { kind: "set", plan: "max" });
});

test("a trial is not granted now that no plan is sold on one", () => {
  // TRIAL_DAYS is all zeros: the owner removed the trial from both paid plans
  // in Lemon Squeezy, so an on_trial payload is not a state our checkout can
  // produce. Leave the plan alone rather than grant a tier nobody bought —
  // and rather than downgrade, in case a legacy trial record still exists.
  assert.deepEqual(decide("subscription_created", "on_trial", "Stydra Pro"), {
    kind: "keep",
    reason: "unhandled status on_trial",
  });
});

test("a failed payment doesn't lock someone out mid-dunning", () => {
  // past_due is a card that needs updating, not a churned customer. Lemon
  // Squeezy retries for days; cutting access on the first failure loses people
  // who would have paid.
  assert.deepEqual(decide("subscription_updated", "past_due", "Stydra Pro"), { kind: "set", plan: "pro" });
});

test("cancelling keeps access until the period ends", () => {
  // They already paid for the rest of the month. Downgrading on cancellation
  // takes back time that was bought.
  assert.equal(decide("subscription_cancelled", "cancelled", "Stydra Pro").kind, "keep");
});

test("expiry is what actually downgrades", () => {
  assert.deepEqual(decide("subscription_expired", "expired", "Stydra Pro"), { kind: "set", plan: "free" });
  // The event wins over the status: an expiry must downgrade even if the
  // payload's status field says something else.
  assert.deepEqual(decide("subscription_expired", "active", "Stydra Max"), { kind: "set", plan: "free" });
});

test("an unpaid subscription drops to free", () => {
  assert.deepEqual(decide("subscription_updated", "unpaid", "Stydra Pro"), { kind: "set", plan: "free" });
});

test("upgrading and downgrading between tiers both land", () => {
  assert.deepEqual(decide("subscription_plan_changed", "active", "Stydra Max"), { kind: "set", plan: "max" });
  assert.deepEqual(decide("subscription_plan_changed", "active", "Stydra Pro"), { kind: "set", plan: "pro" });
});

test("resuming and unpausing restore the plan", () => {
  assert.deepEqual(decide("subscription_resumed", "active", "Stydra Pro"), { kind: "set", plan: "pro" });
  assert.deepEqual(decide("subscription_unpaused", "active", "Stydra Max"), { kind: "set", plan: "max" });
});

test("a live subscription that matches no plan is reported, not ignored", () => {
  // The bug this exists for: the variant name is store display text, editable
  // in a dashboard this code never sees. Renaming "Stydra Pro" to "Stydra
  // Premium" made every purchase resolve to no plan, and "no plan" was
  // indistinguishable from "nothing to do" — so the customer paid, got the
  // free tier, and no error was raised anywhere.
  assert.deepEqual(decide("subscription_created", "active", "Stydra Premium"), {
    kind: "unmapped",
    variantName: "Stydra Premium",
  });
  assert.equal(decide("subscription_created", "active", "").kind, "unmapped");
});

test("a status we don't know about leaves the plan alone", () => {
  // Guessing in either direction is worse than doing nothing: Lemon Squeezy
  // can add statuses, and "paused" shouldn't silently mean "downgrade".
  assert.equal(decide("subscription_updated", "paused", "Stydra Pro").kind, "keep");
  assert.equal(decide("subscription_updated", "something_new", "Stydra Pro").kind, "keep");
});

test("non-subscription events are ignored", () => {
  assert.deepEqual(decide("order_created", "paid", "Stydra Pro"), { kind: "ignore" });
  assert.deepEqual(decide("", "", ""), { kind: "ignore" });
});

test("variant matching is case-insensitive and prefers the higher tier", () => {
  assert.equal(planFromVariant("STYDRA PRO (yearly)"), "pro");
  assert.equal(planFromVariant("stydra max — annual"), "max");
  // "Pro Max" must not resolve to the cheaper tier just because "pro" comes
  // first in the string.
  assert.equal(planFromVariant("Pro Max"), "max");
  assert.equal(planFromVariant("Lifetime deal"), null);
});
