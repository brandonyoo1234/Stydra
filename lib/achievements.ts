import type { IconName } from "@/components/Icon";
// Achievement definitions. All progress is derived from durable Supabase
// data (packs, cards, mastery, streak, XP, shared packs) so nothing here
// requires a new table.
//
// Names and one-line goals are NOT here: they live in the dictionaries under
// `achievements.<id>`, keyed by the ids below. They used to be English string
// literals in this file, rendered raw, so the largest block on a translated
// /profile was fourteen English badge names.
//
// The goal number is interpolated into the description as {n} rather than
// written out in each of the nine translations. Two reasons: a restated number
// is a second copy of `goal` that drifts the moment one of them is edited, and
// a hard-coded "1,000" is grouped the way English groups it, which is not how
// Hindi does.

export type AchievementStats = {
  packs: number;
  totalCards: number;
  mastered: number; // cards rated "easy"
  streak: number;
  xp: number;
  sharedJoined: number;
};

export type Achievement = {
  id: string;
  icon: IconName;
  goal: number;
  value: (s: AchievementStats) => number;
};

export const ACHIEVEMENTS: Achievement[] = [
  { id: "first_pack", icon: "seedling", goal: 1, value: (s) => s.packs },
  { id: "five_packs", icon: "book", goal: 5, value: (s) => s.packs },
  { id: "ten_packs", icon: "map", goal: 10, value: (s) => s.packs },
  { id: "cards_50", icon: "cards", goal: 50, value: (s) => s.totalCards },
  { id: "cards_250", icon: "checklist", goal: 250, value: (s) => s.totalCards },
  { id: "cards_1000", icon: "crown", goal: 1000, value: (s) => s.totalCards },
  { id: "master_25", icon: "check", goal: 25, value: (s) => s.mastered },
  { id: "master_100", icon: "shield", goal: 100, value: (s) => s.mastered },
  { id: "streak_3", icon: "flame", goal: 3, value: (s) => s.streak },
  { id: "streak_7", icon: "bolt", goal: 7, value: (s) => s.streak },
  { id: "streak_30", icon: "star", goal: 30, value: (s) => s.streak },
  { id: "streak_100", icon: "trophy", goal: 100, value: (s) => s.streak },
  { id: "collab", icon: "users", goal: 1, value: (s) => s.sharedJoined },
  { id: "scholar", icon: "cap", goal: 600, value: (s) => s.xp },
];

/** Dictionary key for an achievement's name. */
export function achievementTitleKey(a: Achievement): string {
  return `achievements.${a.id}.title`;
}

/** Dictionary key for its one-line goal. Interpolate `{ n: <formatted goal> }`. */
export function achievementDescKey(a: Achievement): string {
  return `achievements.${a.id}.desc`;
}

export function isUnlocked(a: Achievement, s: AchievementStats): boolean {
  return a.value(s) >= a.goal;
}

/**
 * How far along a badge is, as a whole percentage — and a hundred only when it
 * has actually unlocked.
 *
 * /profile draws the bar and prints this number *only on a locked badge*: the
 * `{!done && …}` arm under a padlock, a greyed icon and an `sr-only` "Locked".
 * So a percentage that reaches a hundred without the badge unlocking is one
 * card saying both things at once — a full bar captioned "100%" beside a lock.
 *
 * `Math.round` did exactly that. It only needs `value / goal >= 0.995`, which
 * is a student one flashcard short of the 250-card badge, and anyone between
 * 995 and 999 cards for the 1000-card one. Neither is a freak number to own.
 *
 * So `isUnlocked` decides the hundred — the same call, on the same stats, that
 * the padlock beside it is drawn from, so the two cannot come apart — and
 * everything below it is floored rather than rounded. Flooring is what makes
 * the rule general rather than a patch on two goals: at any goal of 200 or
 * more there is a value one short that rounds up, so a badge added later would
 * bring the contradiction back with it.
 *
 * The hundred is multiplied in before the divide, not after. `(348 / 600) * 100`
 * is 57.99999999999999 in binary floating point, and flooring that reports 57%
 * for a bar that is exactly 58% along; `(348 * 100) / 600` is 58. Both operands
 * are whole counts, so the numerator is exact and the quotient is never within
 * a rounding error of the integer above it.
 */
export function achievementProgress(a: Achievement, s: AchievementStats): number {
  if (isUnlocked(a, s)) return 100;
  return Math.floor((a.value(s) * 100) / a.goal);
}

export function unlockedCount(s: AchievementStats): number {
  return ACHIEVEMENTS.filter((a) => isUnlocked(a, s)).length;
}

/**
 * The badge a student is nearest to, with the count that says how near.
 *
 * Nearest by fraction of the goal, not by what is left: two cards short of
 * fifty is nearer than one pack short of five in the only sense a student
 * feels. Compared by cross-multiplying, since both sides are whole counts and
 * a divide would put 2/6 and 1/3 a rounding error apart. A tie goes to the
 * badge that comes first in the list, which is also what an account with
 * nothing yet gets: the first pack.
 *
 * `have` is always below `goal`: only a locked badge is a candidate, and
 * locked is `value < goal` (`isUnlocked`, the call the padlock is drawn from).
 * Null when every badge is lit.
 */
export function nextAchievement(
  s: AchievementStats,
): { achievement: Achievement; have: number; goal: number } | null {
  let best: { achievement: Achievement; have: number; goal: number } | null = null;
  for (const a of ACHIEVEMENTS) {
    if (isUnlocked(a, s)) continue;
    const value = a.value(s);
    const have = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    if (!best || have * best.goal > best.have * a.goal) best = { achievement: a, have, goal: a.goal };
  }
  return best;
}
