// Achievement definitions. All progress is derived from durable Supabase
// data (packs, cards, mastery, streak, XP, shared packs) so nothing here
// requires a new table.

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
  icon: string;
  title: string;
  desc: string;
  goal: number;
  value: (s: AchievementStats) => number;
};

export const ACHIEVEMENTS: Achievement[] = [
  { id: "first_pack", icon: "🌱", title: "First Steps", desc: "Create your first pack", goal: 1, value: (s) => s.packs },
  { id: "five_packs", icon: "📦", title: "Collector", desc: "Create 5 packs", goal: 5, value: (s) => s.packs },
  { id: "ten_packs", icon: "🗂️", title: "Archivist", desc: "Create 10 packs", goal: 10, value: (s) => s.packs },
  { id: "cards_50", icon: "🃏", title: "Getting Serious", desc: "Have 50 flashcards", goal: 50, value: (s) => s.totalCards },
  { id: "cards_250", icon: "📚", title: "Knowledge Bank", desc: "Have 250 flashcards", goal: 250, value: (s) => s.totalCards },
  { id: "cards_1000", icon: "🏛️", title: "Living Library", desc: "Have 1,000 flashcards", goal: 1000, value: (s) => s.totalCards },
  { id: "master_25", icon: "✅", title: "Locked In", desc: "Master 25 cards", goal: 25, value: (s) => s.mastered },
  { id: "master_100", icon: "🧩", title: "Memory Machine", desc: "Master 100 cards", goal: 100, value: (s) => s.mastered },
  { id: "streak_3", icon: "🔥", title: "Warming Up", desc: "Reach a 3-day streak", goal: 3, value: (s) => s.streak },
  { id: "streak_7", icon: "⚡", title: "On a Roll", desc: "Reach a 7-day streak", goal: 7, value: (s) => s.streak },
  { id: "streak_30", icon: "🌟", title: "Unstoppable", desc: "Reach a 30-day streak", goal: 30, value: (s) => s.streak },
  { id: "streak_100", icon: "💎", title: "Centurion", desc: "Reach a 100-day streak", goal: 100, value: (s) => s.streak },
  { id: "collab", icon: "👥", title: "Better Together", desc: "Join a shared pack", goal: 1, value: (s) => s.sharedJoined },
  { id: "scholar", icon: "🎓", title: "Scholar", desc: "Earn 600 XP", goal: 600, value: (s) => s.xp },
];

export function isUnlocked(a: Achievement, s: AchievementStats): boolean {
  return a.value(s) >= a.goal;
}

export function achievementProgress(a: Achievement, s: AchievementStats): number {
  return Math.min(100, Math.round((a.value(s) / a.goal) * 100));
}

export function unlockedCount(s: AchievementStats): number {
  return ACHIEVEMENTS.filter((a) => isUnlocked(a, s)).length;
}
