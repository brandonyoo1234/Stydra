export type Plan = "free" | "pro" | "max";

export const PLAN_LIMITS = {
  free: {
    maxPacks: 3,
    maxFlashcards: 10,
    deepDives: false,
    friends: false,
    share: false,
    quiz: true,
    podcast: false,
    liveNotes: true,
    problemSolver: true,
    knowledgeMap: true,
  },
  pro: {
    maxPacks: 10,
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