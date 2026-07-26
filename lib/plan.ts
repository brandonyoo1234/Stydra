export type Plan = "free" | "pro" | "max";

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