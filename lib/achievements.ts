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

export function achievementProgress(a: Achievement, s: AchievementStats): number {
  return Math.min(100, Math.round((a.value(s) / a.goal) * 100));
}

export function unlockedCount(s: AchievementStats): number {
  return ACHIEVEMENTS.filter((a) => isUnlocked(a, s)).length;
}
