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

/**
 * XP is derived from the size of the library: 10 XP per flashcard owned.
 *
 * Not per card studied — nothing that calls this reads `card_progress`. The
 * comment here used to say "studied" and so did the leaderboard's own footer,
 * which is the kind of wrong that survives because it sounds like what the
 * number ought to be. Whatever the screens say about XP, they have to say this.
 */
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

/**
 * The dictionary key for a level's translated name, in the `profile` namespace.
 *
 * Derived from the name rather than kept as a parallel list. Four screens each
 * carried their own copy of that list, so a seventh rung would have rendered as
 * "Curious" on all of them — the `?? "lvlCurious"` fallback every one of them
 * had would have hidden it. Now the key can't be missing, only untranslated,
 * and tests/gamification.test.ts fails when it is.
 */
export function levelKey(level: Level): string {
  return `lvl${level.name}`;
}

/** A level plus where the student is inside it. */
export type LevelStanding = Level & {
  /** The rung above, or null at the top. */
  next: Level | null;
  /** 0–100 across the current rung; 100 at the top. */
  progress: number;
  /** Position in LEVELS — the badge shows `index + 1`. */
  index: number;
};

/**
 * Everything a progress bar needs, in one call.
 *
 * The profile and knowledge screens each had this function inline, along with
 * their own copy of the ladder — identical to this one except for the emoji,
 * and free to drift from it the day a rung moves.
 */
export function levelStanding(xp: number): LevelStanding {
  const level = getLevel(xp);
  return {
    ...level,
    next: getNextLevel(xp),
    progress: levelProgress(xp),
    index: LEVELS.indexOf(level),
  };
}
