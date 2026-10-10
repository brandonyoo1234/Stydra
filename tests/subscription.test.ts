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
import {
  billingFromVariantId,
  findUserIdByEmail,
  planForSubscriptionEvent,
  planFromVariant,
  planFromVariantId,
  subscriptionRefFor,
} from "../lib/subscription";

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
  // can add statuses.
  assert.equal(decide("subscription_updated", "something_new", "Stydra Pro").kind, "keep");
});

test("a paused subscription is not being paid for, so it drops to free", () => {
  assert.deepEqual(decide("subscription_paused", "paused", "Stydra Pro"), { kind: "set", plan: "free" });
  assert.deepEqual(decide("subscription_updated", "paused", "Stydra Max"), { kind: "set", plan: "free" });
});

test("a full refund takes the plan back; a partial one doesn't", () => {
  assert.deepEqual(decide("subscription_payment_refunded", "refunded", ""), { kind: "set", plan: "free" });
  assert.equal(decide("subscription_payment_refunded", "partial_refund", "").kind, "keep");
  // Any other payment event is still no change.
  assert.equal(decide("subscription_payment_success", "paid", "").kind, "keep");
});

test("a payment event's subscription is its attribute, not the invoice id", () => {
  const invoice = { id: "inv_1", attributes: { subscription_id: 2483027 } };
  assert.equal(subscriptionRefFor("subscription_payment_refunded", invoice), "2483027");
  assert.equal(subscriptionRefFor("subscription_updated", { id: "2483027" }), "2483027");
  assert.equal(subscriptionRefFor("subscription_payment_refunded", { id: "inv_1" }), null);
});

test("a listed variant id decides the plan, whatever the variant is called", () => {
  const env = { LS_VARIANT_PRO: "111, 112", LS_VARIANT_MAX: "222" };
  assert.equal(planFromVariantId(111, env), "pro");
  assert.equal(planFromVariantId("112", env), "pro", "the yearly Pro variant");
  assert.equal(planFromVariantId(222, env), "max");
  assert.equal(planFromVariantId(333, env), null, "an unlisted id falls back to the name");
  assert.equal(planFromVariantId(111, {}), null, "no ids configured");
  assert.equal(planFromVariantId(undefined, env), null);
  assert.equal(planFromVariantId({}, env), null);
});

test("the id wins over the name, and the name is still the fallback", () => {
  const saved = { pro: process.env.LS_VARIANT_PRO, max: process.env.LS_VARIANT_MAX };
  process.env.LS_VARIANT_PRO = "111";
  process.env.LS_VARIANT_MAX = "222";
  try {
    assert.deepEqual(decide("subscription_created", "active", "Default", 111), { kind: "set", plan: "pro" });
    assert.deepEqual(decide("subscription_created", "active", "Promo", 222), { kind: "set", plan: "max" });
    assert.deepEqual(decide("subscription_created", "active", "Pro Yearly", 999), { kind: "set", plan: "pro" });
    assert.equal(decide("subscription_created", "active", "Annual", 999).kind, "unmapped");
  } finally {
    if (saved.pro === undefined) delete process.env.LS_VARIANT_PRO;
    else process.env.LS_VARIANT_PRO = saved.pro;
    if (saved.max === undefined) delete process.env.LS_VARIANT_MAX;
    else process.env.LS_VARIANT_MAX = saved.max;
  }
});

/** An admin client whose user list is these pages, or fails on page `failAt`. */
function lister(pages: { id: string; email?: string }[][], failAt?: number) {
  return {
    auth: {
      admin: {
        listUsers: async ({ page }: { page: number }) =>
          page === failAt
            ? { data: { users: [] }, error: new Error("down") }
            : { data: { users: pages[page - 1] ?? [] }, error: null },
      },
    },
  } as unknown as Parameters<typeof findUserIdByEmail>[0];
}

test("a checkout email finds its account however it was typed", async () => {
  const admin = lister([[{ id: "u1", email: "other@x.com" }, { id: "u2", email: "buyer@example.com" }]]);
  assert.deepEqual(await findUserIdByEmail(admin, "  Buyer@Example.COM "), { userId: "u2", complete: true });
  assert.deepEqual(await findUserIdByEmail(admin, "nobody@example.com"), { userId: null, complete: true });
  assert.deepEqual(await findUserIdByEmail(admin, ""), { userId: null, complete: true });
  assert.deepEqual(await findUserIdByEmail(admin, undefined), { userId: null, complete: true });
});

test("an unreadable user list is not an answer of nobody", async () => {
  const errors = console.error;
  console.error = () => {};
  try {
    const found = await findUserIdByEmail(lister([], 1), "buyer@example.com");
    assert.deepEqual(found, { userId: null, complete: false });
  } finally {
    console.error = errors;
  }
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
  assert.equal(planFromVariant("Pro Yearly"), "pro");
  assert.equal(planFromVariant("Lifetime deal"), null);
});

test("a yearly variant is told by its name when the env does not list it", () => {
  // Production's lists, as they are: the yearly id is under LS_VARIANT_PRO and
  // LS_VARIANT_PRO_YEARLY was never set. The plan came out right and the
  // period came out monthly, so a $104.99 sale was going to be reported at
  // $13.99.
  const env = { LS_VARIANT_PRO: "1771486,1771492", LS_VARIANT_MAX: "1771147" };
  assert.equal(billingFromVariantId(1771492, env, "Stydra Pro Yearly"), "yearly");
  assert.equal(billingFromVariantId(1771486, env, "Stydra Pro"), "monthly");
  assert.equal(billingFromVariantId(1771147, env, "Stydra Max"), "monthly");
  assert.equal(billingFromVariantId("1771492", env, "Pro (Annual)"), "yearly");
  assert.equal(billingFromVariantId(1771492, env, "pro - billed annually"), "yearly");

  // Not a substring match: the word has to start there.
  assert.equal(billingFromVariantId(1771486, env, "Stydra Pro Midyear Promo"), "monthly");
  // And a name that is not a string says nothing.
  assert.equal(billingFromVariantId(1771486, env, 12), "monthly");
  assert.equal(billingFromVariantId(1771486, env), "monthly");
  assert.equal(billingFromVariantId(undefined, env, "Stydra Pro Yearly"), "yearly");
});

test("the env list still says yearly on its own", () => {
  const env = { LS_VARIANT_PRO: "1771486,1771492", LS_VARIANT_PRO_YEARLY: "1771492" };
  assert.equal(billingFromVariantId(1771492, env), "yearly");
  assert.equal(billingFromVariantId(1771492, env, "Default"), "yearly");
  assert.equal(billingFromVariantId(1771486, env, "Default"), "monthly");
  assert.equal(billingFromVariantId("", env), "monthly");
  assert.equal(billingFromVariantId(null, env), "monthly");
});

const NAME_ENV = { LS_VARIANT_PRO: "1771486,1771492", LS_VARIANT_MAX: "1771147" };

// The old rule was "a word starting with year or annual", and a monthly variant
// called "Pro – first year offer" met it: its sale would have gone to Meta at
// $104.99 against the $13.99 charged, on the one event the optimiser weights
// by value.
for (const name of [
  "Stydra Pro Yearly",
  "Annual",
  "Pro (Annual)",
  "pro - billed annually",
  "Pro (year)",
  "Pro [Year]",
  "Pro / year",
  "Pro/yr",
  "Pro per year",
  "Pro 1-year",
  "Pro 1 year",
  "Pro 12 months",
  "Pro 12-month",
  "Stydra Pro Year",
]) {
  test(`a variant named "${name}" is billed by the year`, () => {
    assert.equal(billingFromVariantId(1771486, NAME_ENV, name), "yearly");
  });
}

for (const name of [
  "Pro – first year offer",
  "Pro first year offer",
  "New Year promo",
  "Back to school year 2026 monthly",
  "School year 2026",
  "Year one promo",
  "Stydra Pro Midyear Promo",
  "Pro 11-year plan",
  "Pro 112 months",
  "Annualised promo",
  "Promo",
  "Stydra Pro",
  "Pro monthly",
  "",
]) {
  test(`a variant named "${name}" is billed by the month`, () => {
    assert.equal(billingFromVariantId(1771486, NAME_ENV, name), "monthly");
  });
}

test("a name that says month is a month, whatever else it says", () => {
  assert.equal(billingFromVariantId(1771486, NAME_ENV, "Pro monthly / year one"), "monthly");
  assert.equal(billingFromVariantId(1771486, NAME_ENV, "Monthly (first year)"), "monthly");
  assert.equal(billingFromVariantId(1771486, NAME_ENV, "Pro per month, annual promo"), "monthly");
  // "12 months" is a year said in months, not a month.
  assert.equal(billingFromVariantId(1771486, NAME_ENV, "Pro yearly (12 months)"), "yearly");
  assert.equal(billingFromVariantId(1771486, NAME_ENV, "Pro annual, 12-month term"), "yearly");
});

test("the yearly id list outranks a name that says monthly", () => {
  // The precedence kept from before: either signal can say yearly, and the id
  // list is the one the owner sets on purpose. A name is display text in a
  // dashboard; an id in LS_VARIANT_PRO_YEARLY is a decision.
  const env = { ...NAME_ENV, LS_VARIANT_PRO_YEARLY: "1771492" };
  assert.equal(billingFromVariantId(1771492, env, "Pro monthly"), "yearly");
  assert.equal(billingFromVariantId(1771492, env, "Pro first year offer"), "yearly");
  assert.equal(billingFromVariantId(1771486, env, "Pro first year offer"), "monthly");
  assert.equal(billingFromVariantId(1771486, env, "Pro Yearly"), "yearly");
});
