// Shared level / XP logic used by dashboard, leaderboard and profile.

export const LEVELS = [
  { name: "Curious", min: 0, emoji: "🌱" },
  { name: "Beginner", min: 100, emoji: "📗" },
  { name: "Student", min: 300, emoji: "📘" },
  { name: "Scholar", min: 600, emoji: "🎓" },
  { name: "Expert", min: 1000, emoji: "🧠" },
  { name: "Master", min: 1500, emoji: "👑" },
] as const;

export type Level = (typeof LEVELS)[number];

/** XP is derived from total flashcards studied: 10 XP per card. */
export function xpFromCards(totalCards: number): number {
  return totalCards * 10;
}

export function getLevel(xp: number): Level {
  let level: Level = LEVELS[0];
  for (const l of LEVELS) if (xp >= l.min) level = l;
  return level;
}

export function getNextLevel(xp: number): Level | null {
  for (const l of LEVELS) if (xp < l.min) return l;
  return null; // already at max
}

/** Progress (0–100) toward the next level. Returns 100 at max level. */
export function levelProgress(xp: number): number {
  const current = getLevel(xp);
  const next = getNextLevel(xp);
  if (!next) return 100;
  const span = next.min - current.min;
  if (span <= 0) return 100;
  return Math.min(100, Math.round(((xp - current.min) / span) * 100));
}

/** XP remaining to reach the next level (0 at max). */
export function xpToNext(xp: number): number {
  const next = getNextLevel(xp);
  return next ? next.min - xp : 0;
}
