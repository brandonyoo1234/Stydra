/**
 * What a Lemon Squeezy subscription event means for a user's plan.
 *
 * Split out of the webhook route so it can be tested directly: this is the
 * function that decides whether somebody who just paid actually gets what they
 * paid for, and every one of its branches is a money branch.
 */

// Re-exported rather than redeclared: lib/plan.ts owns what a plan is, and two
// identical unions in two files is one rename away from disagreeing.
export type { Plan } from "@/lib/plan";
import type { Plan } from "@/lib/plan";

export type PlanDecision =
  /** Write this plan onto the profile. */
  | { kind: "set"; plan: Plan }
  /** Deliberately leave the plan alone (cancelled, still inside the paid period). */
  | { kind: "keep"; reason: string }
  /** A live, paid subscription whose variant name matched no plan. */
  | { kind: "unmapped"; variantName: string }
  /** Not a subscription event at all. */
  | { kind: "ignore" };

/**
 * Statuses where the customer is entitled to the paid tier right now.
 *
 * `on_trial` is deliberately absent: no plan is sold on a trial any more
 * (TRIAL_DAYS in lib/plan.ts is all zeros), so a payload claiming one is not
 * a state our checkout can produce. It falls through to the "keep" branch —
 * the plan is left alone rather than granted — and
 * tests/trial-contract.test.ts holds this list to that table.
 */
const LIVE = ["active", "past_due"];
/** Statuses where they are not, and the account should sit on free. */
const DEAD = ["expired", "unpaid"];

/**
 * Match the plan from the variant name.
 *
 * Substring matching is fragile by nature — it is the store's display text,
 * editable in a dashboard this code never sees — so a miss is reported rather
 * than treated as "no change". Checked "max" first: "Stydra Max" contains no
 * "pro", but a name like "Pro Max" must not resolve to the cheaper tier.
 */
export function planFromVariant(variantName: string): Plan | null {
  const v = variantName.toLowerCase();
  if (v.includes("max")) return "max";
  if (v.includes("pro")) return "pro";
  return null;
}

/**
 * When the subscription this event describes actually changed.
 *
 * Lemon Squeezy retries a failed delivery by re-sending the payload it already
 * sent, so arrival order says nothing about which state is current: an expiry
 * that failed an hour ago can land after the resubscription that replaced it,
 * and the account it lands on is a paying one. The payload's own `updated_at`
 * is the only ordering key in the message, and it is the right one — it is the
 * moment the subscription changed, not the moment we heard about it.
 *
 * Normalised through Date rather than passed along as sent. The result goes
 * into a PostgREST filter expression, and after this it is digits and
 * `-:.TZ` — no quote or comma to end the value early. Lemon Squeezy sends
 * microseconds, which this truncates to milliseconds; two events that close
 * together compare equal, and equal is refused, which is what an exact
 * re-delivery of a successful event should get anyway.
 *
 * Null for anything unparseable, which the caller treats as "apply it and say
 * so in the log". Refusing a write we can't order would leave someone who just
 * paid on the free tier, and that is the worse of the two mistakes.
 */
export function subscriptionUpdatedAt(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

/**
 * Which subscription this event is about.
 *
 * `updated_at` orders events within one subscription, and gets it wrong across
 * two — a student who bought Max from an upgrade wall while still on Pro has
 * two, and Pro's expiry then arrives with the later timestamp and cancels the
 * plan Max is paying for. So the id travels with the write, and a downgrade
 * from a subscription that isn't the one of record is refused. See
 * db/plan-subscription.sql.
 *
 * Lemon Squeezy sends numeric ids as JSON:API `data.id`, a string. Anything
 * else is null, which means "no ownership check" rather than "refuse": a
 * payload we can't read the id from must not cost somebody their upgrade.
 *
 * The shape is checked because the value is interpolated into a PostgREST
 * filter, where a comma or a quote ends it early. Wider than the digits Lemon
 * Squeezy actually sends — this is here to keep the expression intact, not to
 * predict their id format — and capped, because the filter goes in a URL.
 */
export function subscriptionRef(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return /^[\w-]{1,64}$/.test(raw) ? raw : null;
}

export function planForSubscriptionEvent(
  event: string,
  status: string,
  variantName: string
): PlanDecision {
  if (!event.startsWith("subscription_")) return { kind: "ignore" };

  // The subscription has fully ended — the grace period after a cancellation
  // is over — so the account drops to free regardless of what it was.
  if (event === "subscription_expired") return { kind: "set", plan: "free" };

  // Cancelled is not ended. They paid through the end of the period and keep
  // what they bought until subscription_expired arrives; downgrading here
  // would take away time somebody already paid for.
  if (event === "subscription_cancelled") {
    return { kind: "keep", reason: "cancelled — paid through the period" };
  }

  if (LIVE.includes(status)) {
    const plan = planFromVariant(variantName);
    return plan ? { kind: "set", plan } : { kind: "unmapped", variantName };
  }

  if (DEAD.includes(status)) return { kind: "set", plan: "free" };

  // Anything else (paused, and any status Lemon Squeezy adds later) leaves the
  // plan where it is rather than guessing in either direction.
  return { kind: "keep", reason: `unhandled status ${status || "(none)"}` };
}
