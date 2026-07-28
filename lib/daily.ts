// Per-day review tracking and the daily-goal ring it drives.
//
// Deliberately browser-local: a rating already goes to `card_progress` and the
// day already goes to `study_sessions`, but neither records how many cards were
// rated today, and adding a column means a migration the owner has to run by
// hand. So this counts locally and every screen that shows it says "today",
// not "total".

import { localDateKey } from "@/lib/dates";

const PREFIX = "stydra-reviewed-";

/**
 * The count for this browsing session, when localStorage isn't usable.
 *
 * Safari's private mode and a full quota both make `setItem` throw, and the
 * old code answered that by returning 0 — so a student could rate twenty cards
 * and watch the ring sit at empty, in the one place the app tells them their
 * effort counted. It can't survive a reload without storage, but it can at
 * least be true for as long as the tab is open.
 */
let memory: { day: string; count: number } | null = null;

export function todayKey(): string {
  return localDateKey();
}

/** A stored count is user-writable text: anything that isn't a positive whole number is 0. */
function clean(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function getReviewedToday(): number {
  const day = todayKey();
  try {
    const raw = localStorage.getItem(PREFIX + day);
    if (raw !== null) return clean(parseInt(raw, 10));
  } catch {
    // Storage blocked — fall through to the in-memory count.
  }
  return memory?.day === day ? memory.count : 0;
}

export function incrementReviewedToday(n = 1): number {
  const day = todayKey();
  const count = getReviewedToday() + clean(n);
  memory = { day, count };
  try {
    localStorage.setItem(PREFIX + day, String(count));
    // Stored, so storage is authoritative again and the fallback would only
    // ever be a stale second answer to the same question.
    memory = null;
    dropOtherDays(day);
  } catch {
    // Private mode or a full quota. The in-memory count above still holds, so
    // the ring is right for this session even though it won't survive a reload.
  }
  return count;
}

/**
 * Keep one key, not one per study day forever.
 *
 * The key is date-stamped so the count resets by itself, which is neat — and
 * meant a daily student left 365 dead keys a year in a 5 MB store they share
 * with their Supabase session. Nothing reads yesterday's, so nothing keeps it.
 */
function dropOtherDays(keep: string): void {
  const stale: string[] = [];
  // Collect first: removing during the walk shifts every later index.
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(PREFIX) && k !== PREFIX + keep) stale.push(k);
  }
  for (const k of stale) localStorage.removeItem(k);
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

/** Shown when nothing is scheduled, so the ring has something to aim at. */
export const MIN_DAILY_GOAL = 10;

export type DailyGoal = {
  /** Denominator of the ring. */
  goal: number;
  /** Cards rated today. */
  done: number;
  /** 0–100. */
  progress: number;
  /** Today's queue is clear. */
  met: boolean;
};

/**
 * The daily goal is clearing today's due queue.
 *
 * Both screens used to compute `Math.max(10, reviewed + due)` and call that the
 * goal, which isn't one. A student with three cards due who reviewed all three
 * was shown 3/10 — 30%, goal not met, no celebration — for finishing everything
 * the app had asked of them. The floor was doing the damage: it only ever
 * inflated the target, so the smaller the day's real workload, the further
 * short of "done" a finished day looked. Exactly backwards for the students
 * this ring exists to keep coming back.
 *
 * `reviewed + due` is the day's actual workload (what's left plus what's
 * already been cleared), so the ring fills as the queue empties and reads 100%
 * when it's empty. The floor now applies only when there is genuinely nothing
 * scheduled, where the alternative is dividing by zero.
 */
export function dailyGoal(reviewed: number, due: number): DailyGoal {
  const done = Math.max(0, clean(reviewed));
  const left = Math.max(0, clean(due));
  const work = done + left;
  const goal = work > 0 ? work : MIN_DAILY_GOAL;
  const met = left === 0 && done > 0;
  // A full ring with cards still due is the same lie in the other direction:
  // 999 of 1000 rounds to 100%, and the student stops.
  const filled = Math.min(100, Math.round((done / goal) * 100));
  return { goal, done, met, progress: met ? 100 : Math.min(filled, 99) };
}
