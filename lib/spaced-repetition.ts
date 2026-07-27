import { localDateKey } from "@/lib/dates";

export type Ease = "easy" | "medium" | "hard";

/**
 * When a card graded `ease` should next come up, as a local YYYY-MM-DD key.
 *
 * `now` is injectable so the schedule can be tested against a fixed clock
 * rather than whatever day the suite happens to run on.
 */
export function getNextReviewDate(ease: Ease, reviewCount: number, now: Date = new Date()): string {
  const next = new Date(now);
  let daysUntilReview = 1;

  if (ease === "easy") {
    // Easy cards come back after longer intervals
    if (reviewCount === 0) daysUntilReview = 3;
    else if (reviewCount === 1) daysUntilReview = 7;
    else if (reviewCount === 2) daysUntilReview = 14;
    else daysUntilReview = 30;
  } else if (ease === "medium") {
    if (reviewCount === 0) daysUntilReview = 1;
    else if (reviewCount === 1) daysUntilReview = 3;
    else daysUntilReview = 7;
  } else {
    // Hard cards come back tomorrow
    daysUntilReview = 1;
  }

  // setDate walks local calendar days, so a DST boundary inside the interval
  // doesn't shift the result — unlike adding milliseconds, which would.
  next.setDate(next.getDate() + daysUntilReview);
  return localDateKey(next);
}

/** Local midnight for a YYYY-MM-DD key, or null if it isn't one. */
function localMidnight(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(key.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Whole calendar days from today until the exam. 0 means the exam is today,
 * negative means it's past.
 *
 * Deliberately not `new Date(examDate) - Date.now()`. `new Date("2026-12-01")`
 * is parsed as UTC midnight while `now` is local, so the difference carried the
 * timezone offset and the ceil rounded it into a whole extra day — or lost one.
 * A student in Los Angeles saw "exam today" on the evening before their exam,
 * and one in Sydney saw "1 day left" on the morning of it. The number also goes
 * into the study-plan prompt, so the AI planned for the wrong number of days.
 *
 * Both sides are normalised to LOCAL midnight and the difference is rounded,
 * which is what makes it survive a DST change inside the window: that day is 23
 * or 25 hours long, and truncating would drop or add a day.
 */
export function getDaysUntilExam(examDate: string, now: Date = new Date()): number {
  const exam = localMidnight(examDate);
  if (!exam) return 0;

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((exam.getTime() - today.getTime()) / 86_400_000);
}

/**
 * How ready a pack is, 0-100: easy cards count full, medium half, everything
 * else nothing.
 *
 * Clamped because the counts come from two different reads — the pack's cards
 * and its progress rows — and nothing guarantees they agree. Progress left
 * behind by a card that was since removed made the bar read over 100%.
 */
export function getReadinessScore(
  totalCards: number,
  easyCards: number,
  mediumCards: number
): number {
  if (totalCards <= 0) return 0;
  const score = ((easyCards * 100 + mediumCards * 50) / (totalCards * 100)) * 100;
  return Math.max(0, Math.min(100, Math.round(score)));
}
