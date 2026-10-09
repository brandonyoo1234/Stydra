/**
 * Which sentence the signed-in home prints under its heading.
 *
 * The choice was a ternary inside the `<p>` that draws it, and it knew two
 * students with no streak: none at all. A student who had studied five days
 * running, stayed away for three and came back read "Clear today's queue and
 * start a new streak", the sentence written for an account that has never
 * studied. That is the person the reminders exist to bring back, and the first
 * thing the screen said was a zero and an instruction.
 *
 * The home already holds the days this student studied, so "has studied
 * before, has no streak now" costs no read. It is told apart here, in a
 * function a test can call, because the screen has no runtime harness in the
 * suite and a ternary nine arms deep is not something a regex pins well.
 *
 * Every arm but the two `back` ones returns what the ternary returned.
 */
export type HomeHeroSubKey =
  | "home.dueStreakSafeSub"
  | "home.dueStreakHeldSub"
  | "home.dueStreakSub"
  | "home.backDueSub"
  | "home.dueNoStreakSub"
  | "home.keepStreakHeldSub"
  | "home.keepStreakSub"
  | "home.firstPackSub"
  | "home.aheadStreakSub"
  | "home.backAheadSub"
  | "home.aheadNoStreakSub";

export type HomeHeroSub = { key: HomeHeroSubKey; vars?: Record<string, number> };

export type HomeHeroSubInput = {
  /** Cards due today across the student's packs. */
  dueCount: number;
  /** The streak in days, or `null` when it could not be read. */
  streak: number | null;
  /** Whether the server holds a study day for today. */
  studiedToday: boolean;
  /** Whether the streak stands because yesterday was forgiven. */
  heldYesterday: boolean;
  /** The streak today will end with nothing due, or `null`. */
  atRiskStreak: number | null;
  /** Packs the student made, or `null` before the read that counts them. */
  packsCount: number | null;
  /** Whether a lapsed student has a pack to be handed ("Study anyway"). */
  hasLapsedPack: boolean;
  /**
   * How many days this student has studied, or `null` when the days could not
   * be read. A failed read is not a student who never studied and not one who
   * did, so `null` greets nobody back.
   */
  studiedDays: number | null;
};

/** The minutes the due sentences quote: six cards a minute, never under two. */
export const dueMinutes = (dueCount: number): number => Math.max(2, Math.ceil(dueCount / 6));

/**
 * Whether this is a student coming back to a streak that has ended.
 *
 * A streak of exactly zero, because `null` is a read that failed. Not today,
 * because a student who has studied today has nothing to be welcomed back to.
 * And at least one study day on record, which is the whole difference between
 * this student and one who signed up a minute ago.
 */
export function isReturner({ streak, studiedToday, studiedDays }: Pick<HomeHeroSubInput, "streak" | "studiedToday" | "studiedDays">): boolean {
  return streak === 0 && !studiedToday && studiedDays !== null && studiedDays > 0;
}

export function homeHeroSub(input: HomeHeroSubInput): HomeHeroSub {
  const { dueCount, streak, studiedToday, heldYesterday, atRiskStreak, packsCount, hasLapsedPack } = input;
  if (dueCount > 0) {
    if (streak !== null && streak > 0) {
      if (studiedToday) return { key: "home.dueStreakSafeSub", vars: { streak, mins: dueMinutes(dueCount) } };
      if (heldYesterday) return { key: "home.dueStreakHeldSub", vars: { streak } };
      return { key: "home.dueStreakSub", vars: { streak, mins: dueMinutes(dueCount) } };
    }
    if (isReturner(input)) return { key: "home.backDueSub", vars: { count: dueCount } };
    return { key: "home.dueNoStreakSub" };
  }
  if (atRiskStreak !== null) {
    return { key: heldYesterday ? "home.keepStreakHeldSub" : "home.keepStreakSub" };
  }
  // Ahead of the returner: with no pack to study, "study any pack" is a
  // sentence nothing on the screen can do.
  if (packsCount === 0 && !hasLapsedPack) return { key: "home.firstPackSub" };
  if (streak === null || streak > 0) return { key: "home.aheadStreakSub" };
  if (isReturner(input)) return { key: "home.backAheadSub" };
  return { key: "home.aheadNoStreakSub" };
}
