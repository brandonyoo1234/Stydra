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

/** Statuses where the customer is entitled to the paid tier right now. */
const LIVE = ["active", "on_trial", "past_due"];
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
