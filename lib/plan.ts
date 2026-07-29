export type Plan = "free" | "pro" | "max";

/** Plans weakest to strongest. */
const PLAN_RANK: Record<string, number> = { free: 0, pro: 1, max: 2 };

/**
 * Every plan name, weakest first.
 *
 * The Lemon Squeezy webhook needs the set as well as the ordering: the filter
 * that stops one subscription's expiry from cancelling another's plan asks the
 * database whether the recorded plan is one of those this event is at least as
 * strong as, and that list has to be enumerated. tests/plan-rank.test.ts holds
 * it to PLAN_RANK so a tier added to one and not the other is caught.
 */
export const PLANS: readonly Plan[] = ["free", "pro", "max"];

/**
 * How strong a plan name is.
 *
 * Used for two things, both of which turn on the same ordering: deciding
 * whether a plan clears a feature gate, and picking a winner when a user has
 * duplicate profile rows. It lived in two files with two slightly different
 * fallbacks, which is exactly the sort of pair that drifts.
 *
 * A name this file doesn't recognise ranks ABOVE max on purpose. If a tier is
 * ever added above Max, its subscribers must not be locked out of everything
 * until this table catches up — the failure to notice a new tier should cost
 * us margin, not cost them what they paid for.
 *
 * A missing or empty plan ranks below free: that's an absence, not a tier, and
 * it must lose to any real row sitting beside it.
 */
export function planRank(plan: unknown): number {
  if (typeof plan !== "string" || !plan) return -1;
  return PLAN_RANK[plan] ?? Infinity;
}

/**
 * How many flashcards a pack is built with, per plan.
 *
 * This is a promise the pricing table makes in all nine languages — "10
 * flashcards per pack" on Free, "25 flashcards per pack" on Pro, "unlimited
 * packs & flashcards" on Max — and until now nothing in the product read it.
 * The generation prompt asked for 15-24 cards for everybody, so a free account
 * already got more than one of the seven things Pro is sold on, and a Max
 * subscriber paying $24.99 for "unlimited" got the same pack as somebody paying
 * nothing. The differentiator existed only on the page selling it.
 *
 * So the number lives here, the route asks the model for it, and
 * tests/plan-cards.test.ts holds every dictionary to it — a copy of a number in
 * nine translations is exactly the kind of thing that drifts silently, and this
 * one had already drifted from a product that never implemented it.
 *
 * Max is Infinity rather than a large number because "unlimited" is what is
 * advertised, and a hidden 40 would be the same bug in a smaller font. In
 * practice the pack is bounded by the material and by max_tokens, which is the
 * honest meaning of the claim.
 */
export const PLAN_CARDS: Record<Plan, number> = {
  free: 10,
  pro: 25,
  max: Infinity,
};

/**
 * The card count to build for a caller, given whatever the plan read returned.
 *
 * An unreadable plan, a missing profile row or a tier this table hasn't heard
 * of all resolve to the most generous target, for the same reason `planRank`
 * sorts an unknown name above max: not recognising what somebody is paying for
 * should cost us margin, not cost them the thing they bought. Free is the
 * common case, so the common case is still the cheap one.
 */
export function cardTarget(plan: unknown): number {
  if (typeof plan !== "string") return PLAN_CARDS.max;
  return plan in PLAN_CARDS ? PLAN_CARDS[plan as Plan] : PLAN_CARDS.max;
}

/**
 * How many of each metered thing a plan gets in a month.
 *
 * These are enforced in lib/rate-limit.ts, which is where they used to live —
 * under a comment that said "shared with the client for accurate UI". They
 * weren't: lib/rate-limit.ts imports next/server and the service-role client,
 * so no client component can read it, and the two screens that needed these
 * numbers retyped them instead. /podcast had `7` in eight places and /upload
 * had `3`, none of them reachable from the table they were copied from.
 *
 * The direction that fails is the expensive one. Raise the recap quota and the
 * server allows the eighth, while the screen keeps its button `disabled` at
 * seven — so a Max subscriber is refused something they've paid for by a
 * comparison that never sends a request the server could have corrected.
 *
 * So they live here, beside PLAN_CARDS, for the same reason it does: this file
 * is a leaf with no server imports, and the numbers a plan is sold on should
 * have exactly one home. tests/plan-quota.test.ts holds the screens and the
 * nine dictionaries to them.
 *
 * `Record<string, number>` rather than `Record<Plan, number>`: the value being
 * looked up is a plan name off a database row, which is a string that might not
 * be a Plan yet — a tier added to Lemon Squeezy before it is added here.
 */

/**
 * Packs a month. Counted from api_usage (generations), NOT from current pack
 * count — so deleting packs can't reset it. Pro and Max rely on the fair-use
 * caps in lib/rate-limit.ts.
 */
export const PLAN_PACK_QUOTA: Record<string, number> = {
  free: 3,
  pro: Infinity,
  max: Infinity,
};

/**
 * Photo problem-solves a month.
 *
 * A vision call — by far the most expensive thing a free user can do, and the
 * one with the least retention value (they solve one problem and leave). Capped
 * per plan so it stops subsidising non-converters and becomes an actual reason
 * to upgrade.
 */
export const PLAN_SOLVE_QUOTA: Record<string, number> = {
  free: 5,
  pro: 40,
  max: Infinity,
};

/**
 * Audio recaps a month: 7 on Max, the number the Terms commit to.
 *
 * Free and Pro never get here — enforcePlanFeature refuses them first — but
 * they're listed rather than left to a default, so a gate that ever stops
 * running fails closed on the expensive route instead of open.
 */
export const PLAN_PODCAST_QUOTA: Record<string, number> = {
  free: 0,
  pro: 0,
  max: 7,
};

/**
 * What one of the tables above allows a plan, including a plan it has never
 * heard of.
 *
 * A tier added to Lemon Squeezy before it is added here reads as free, which is
 * the safe direction on a route that spends money. The rule lives here because
 * a screen drawing "2 of 5 used" and the route refusing the sixth have to make
 * the same guess — otherwise the meter is confident about a number the server
 * disagrees with, which is worse than no meter.
 */
export const quotaFor = (quotas: Record<string, number>, plan: string): number =>
  quotas[plan] ?? quotas.free;
