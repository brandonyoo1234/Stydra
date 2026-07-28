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

export const PLAN_LIMITS = {
  free: {
    maxPacks: 3,
    maxFlashcards: 10,
    deepDives: false,
    friends: false,
    // Sharing is FREE on purpose. A shared pack is the only organic acquisition
    // channel this product has — a classmate opening it is a warm signup.
    // Paywalling the ad channel was costing more than it earned.
    share: true,
    quiz: true,
    podcast: false,
    liveNotes: true,
    problemSolver: true,
    knowledgeMap: true,
  },
  pro: {
    // Unlimited on purpose: a visible "10 packs/month" cap made the plan feel
    // like rationing exactly when a student needs it most (exam week), which
    // drove churn and refunds. Spend is protected by the hidden fair-use caps
    // in lib/rate-limit.ts instead, which real students never reach.
    maxPacks: Infinity,
    maxFlashcards: 25,
    deepDives: true,
    friends: true,
    share: true,
    quiz: true,
    podcast: false,
    liveNotes: true,
    problemSolver: true,
    knowledgeMap: true,
  },
  max: {
    maxPacks: Infinity,
    maxFlashcards: Infinity,
    deepDives: true,
    friends: true,
    share: true,
    quiz: true,
    podcast: true,
    liveNotes: true,
    problemSolver: true,
    knowledgeMap: true,
  },
};

export function canUsePodcast(plan: Plan) { return plan === "max"; }
export function canUseDeepDives(plan: Plan) { return plan === "pro" || plan === "max"; }
export function canUseFriends(plan: Plan) { return plan === "pro" || plan === "max"; }
export function canSharePacks(plan: Plan) { return plan === "pro" || plan === "max"; }
export function getMaxPacks(plan: Plan) { return PLAN_LIMITS[plan].maxPacks; }
export function getMaxFlashcards(plan: Plan) { return PLAN_LIMITS[plan].maxFlashcards; }