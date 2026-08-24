import type { IconName } from "@/components/Icon";
// Shared level / XP logic used by dashboard, leaderboard and profile.

export const LEVELS = [
  { name: "Curious", min: 0, icon: "seedling" },
  { name: "Beginner", min: 100, icon: "book" },
  { name: "Student", min: 300, icon: "cards" },
  { name: "Scholar", min: 600, icon: "cap" },
  { name: "Expert", min: 1000, icon: "brain" },
  { name: "Master", min: 1500, icon: "crown" },
] as const satisfies readonly { name: string; min: number; icon: IconName }[];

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
  /**
   * XP still to earn before the next rung; 0 at the top.
   *
   * This is the number the sentence "{xp} XP to {level}" is about, and the
   * reason it is here rather than left to each screen. /profile put
   * `next.min` — the rung's *threshold* — into that sentence, so a student on
   * 980 XP, twenty short of Expert, was told "1000 XP to Expert": the work
   * they had already done, quoted back as the work remaining. The dashboard
   * and the signed-in home called `xpToNext` on the same account in the same
   * session and said "20". Same student, same minute, two screens, and the
   * one whose whole job is to show standing was the one that was wrong.
   */
  remaining: number;
  /** XP earned inside the current rung — the numerator `progress` draws. */
  earned: number;
  /**
   * The width of the current rung; 0 at the top.
   *
   * With `earned`, the pair the bar is drawn from. /knowledge printed
   * `xp / next.min` beside that bar — 650 / 1000, next to a bar filled to 13%,
   * because 650 XP is fifty into a four-hundred-wide rung. A number and a
   * picture of the same number, disagreeing, on the same line.
   */
  span: number;
};

/**
 * Everything a progress bar needs, in one call.
 *
 * The profile and knowledge screens each had this function inline, along with
 * their own copy of the ladder — identical to this one except for the emoji,
 * and free to drift from it the day a rung moves.
 *
 * The ladder was the first half of that. This is the second: five screens draw
 * a student's standing, and having one ladder only ever guaranteed they agreed
 * about the *rungs*. What each of them said about where the student was
 * standing on it was still five separate arithmetic problems, and three of them
 * had a different answer. So the numbers a screen renders come from here too,
 * named for what they mean rather than for the field they were derived from.
 */
export function levelStanding(xp: number): LevelStanding {
  const level = getLevel(xp);
  const next = getNextLevel(xp);
  return {
    ...level,
    next,
    progress: levelProgress(xp),
    index: LEVELS.indexOf(level),
    remaining: xpToNext(xp),
    earned: xp - level.min,
    span: next ? next.min - level.min : 0,
  };
}

/** Whatever `useI18n` hands a screen: a key in, a sentence out. */
type Translate = (key: string, vars?: Record<string, string | number>) => string;

/**
 * A rung's name, in the reader's language.
 *
 * Every screen that shows a level had its own one-line spelling of this, and
 * no two of them took the same argument: the dashboard's took a `Level`, the
 * profile's and the knowledge map's took an index into `LEVELS` with a
 * `?? LEVELS[0]` on the end, the leaderboard's took an XP total. Five
 * spellings, which is four more than a lookup needs — and the sixth screen,
 * the signed-in home, didn't have one at all. It rendered `level.name` and
 * `nextLevel.name`, the raw strings out of the array, so the first thing a
 * returning student saw said "Scholar" and "Beginner" in English in all ten
 * languages, on the home page of an app built for an audience that reads
 * Sinhala.
 *
 * lib/i18n/index.ts makes this argument about number formatting one file over:
 * a caller who has to remember is a caller who will forget, and the forgetting
 * is invisible — the sentence still renders, still in the right language, with
 * one word in the wrong one. Ten call sites remembered and forty didn't. Here
 * it was five and one. Same ratio, same reason, so the same answer: the lookup
 * lives where the ladder does, and nothing outside this file spells it.
 */
export function levelName(t: Translate, level: Level): string {
  return t(`profile.${levelKey(level)}`);
}
