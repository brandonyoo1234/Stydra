// Lightweight per-day review tracking via localStorage.
// Used to drive the daily-goal ring. Resets automatically each day
// because the storage key is date-stamped.

import { localDateKey } from "@/lib/dates";

export function todayKey(): string {
  return localDateKey();
}

function key(): string {
  return `stydra-reviewed-${todayKey()}`;
}

export function getReviewedToday(): number {
  try {
    return parseInt(localStorage.getItem(key()) || "0", 10) || 0;
  } catch {
    return 0;
  }
}

export function incrementReviewedToday(n = 1): number {
  try {
    const v = getReviewedToday() + n;
    localStorage.setItem(key(), String(v));
    return v;
  } catch {
    return 0;
  }
}

/** Returns true the first time a given milestone is seen, then false forever. */
export function claimMilestoneOnce(streak: number): boolean {
  try {
    const k = `stydra-milestone-${streak}`;
    if (localStorage.getItem(k)) return false;
    localStorage.setItem(k, "1");
    return true;
  } catch {
    return false;
  }
}

export const STREAK_MILESTONES = [3, 7, 14, 30, 50, 100, 200, 365];
