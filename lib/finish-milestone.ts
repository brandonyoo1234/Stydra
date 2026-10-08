import { STREAK_MILESTONES } from "./daily";

/**
 * Is this streak count one of the days the app makes something of?
 *
 * The finish of a review said "3 day streak. Today is locked in." on day 3
 * exactly as it does on day 4, and the only place the third, seventh,
 * fourteenth or thirtieth day was marked was a modal on the dashboard, a
 * screen later and only if the student went there. The session that earned
 * the day is the one that should say so.
 *
 * Pure, and over the same list the dashboard's modal reads
 * (`STREAK_MILESTONES` in lib/daily.ts), so the two can never disagree about
 * which days count. It claims nothing: `claimMilestoneOnce` is the modal's,
 * and the modal still follows.
 *
 * A count that is not a whole number is not a milestone. The finish hands a
 * number only when today was recorded and the read came back with one
 * (`finishStreak`), and null is what it holds otherwise.
 */
export function isStreakMilestone(count: number | null | undefined): boolean {
  return typeof count === "number" && Number.isInteger(count) && STREAK_MILESTONES.includes(count);
}
