// Per-day review tracking and the daily-goal ring it drives.
//
// Deliberately browser-local: a rating already goes to `card_progress` and the
// day already goes to `study_sessions`, but neither records how many cards were
// rated today, and adding a column means a migration the owner has to run by
// hand. So this counts locally and every screen that shows it says "today",
// not "total".
//
// Browser-local and per-account, which are not the same thing. On a shared
// computer the count and the milestone claims used to belong to the browser
// rather than to the student, so the second person to sign in that day opened
// a ring already full of someone else's work and never saw their own seven-day
// badge — it had been claimed, once and forever, by the account before them.
// Hence the user id in every key; see lib/user-scope.ts.

import { localDateKey } from "@/lib/dates";
import { scopedKey } from "@/lib/user-scope";
import { sweepScoped } from "@/lib/store-sweep";

const PREFIX = "stydra-reviewed-";
const MILESTONE_PREFIX = "stydra-milestone-";

/**
 * The count for this browsing session, when localStorage isn't usable.
 *
 * Safari's private mode and a full quota both make `setItem` throw, and the
 * old code answered that by returning 0 — so a student could rate twenty cards
 * and watch the ring sit at empty, in the one place the app tells them their
 * effort counted. It can't survive a reload without storage, but it can at
 * least be true for as long as the tab is open.
 *
 * Carries the account for the same reason the keys do: without storage, two
 * students signing in one after the other in the same tab would otherwise
 * share this one.
 */
let memory: { userId: string; day: string; count: number } | null = null;

export function todayKey(): string {
  return localDateKey();
}

/** A stored count is user-writable text: anything that isn't a positive whole number is 0. */
function clean(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * Cards this student has rated today.
 *
 * No user means no count. Every caller is behind the sign-in gate, so that
 * only happens in the moment before the session resolves — and answering with
 * a shared browser-wide count there is precisely the bug.
 */
export function getReviewedToday(userId: string | null | undefined): number {
  if (!userId) return 0;
  const day = todayKey();
  const key = scopedKey(PREFIX + day, userId);
  try {
    const raw = key && localStorage.getItem(key);
    if (raw != null) return clean(parseInt(raw, 10));
  } catch {
    // Storage blocked — fall through to the in-memory count.
  }
  return memory?.userId === userId && memory.day === day ? memory.count : 0;
}

export function incrementReviewedToday(userId: string | null | undefined, n = 1): number {
  if (!userId) return 0;
  const day = todayKey();
  const key = scopedKey(PREFIX + day, userId);
  const count = getReviewedToday(userId) + clean(n);
  memory = { userId, day, count };
  try {
    if (!key) return count;
    localStorage.setItem(key, String(count));
    // Stored, so storage is authoritative again and the fallback would only
    // ever be a stale second answer to the same question.
    memory = null;
    sweep(userId, key);
  } catch {
    // Private mode or a full quota. The in-memory count above still holds, so
    // the ring is right for this session even though it won't survive a reload.
  }
  return count;
}

/**
 * Keep one count key per student, not one per study day forever.
 *
 * The key is date-stamped so the count resets by itself, which is neat — and
 * meant a daily student left 365 dead keys a year in a 5 MB store they share
 * with their Supabase session. Nothing reads yesterday's, so nothing keeps it.
 *
 * The walk itself, and the rule that another account's key is never ours to
 * delete, are lib/store-sweep.ts — this was the first key family in the app to
 * need them and is no longer the only one.
 *
 * @param keep This student's key for today, the one key here that is still live.
 */
function sweep(userId: string, keep: string): void {
  sweepScoped(PREFIX, userId, (key) => key !== keep);
  // A milestone claim is once and forever, so this student's own are never
  // finished with: not showing the seven-day badge twice is the whole of what
  // they are for. What this call clears is the unscoped ones, which the sweep
  // takes under any prefix because they belong to nobody.
  sweepScoped(MILESTONE_PREFIX, userId, () => false);
}

/**
 * Returns true the first time this student sees a given milestone, then false
 * forever. A milestone nobody can attribute to an account isn't claimed.
 */
export function claimMilestoneOnce(userId: string | null | undefined, streak: number): boolean {
  const key = scopedKey(MILESTONE_PREFIX + streak, userId);
  if (!key) return false;
  try {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, "1");
    return true;
  } catch {
    return false;
  }
}

export const STREAK_MILESTONES = [3, 7, 14, 30, 50, 100, 200, 365];

/** Shown when nothing is scheduled, so the ring has something to aim at. */
export const MIN_DAILY_GOAL = 10;

export type DailyGoal = {
  /** Denominator of the ring, or `null` when nobody counted today's queue. */
  goal: number | null;
  /** Cards rated today. */
  done: number;
  /** 0–100, or `null` when there is no denominator to be a fraction of. */
  progress: number | null;
  /** Today's queue is clear. */
  met: boolean;
};

/**
 * Today's queue as a screen has it: a count, or no count.
 *
 * `null` is the read that never landed and `undefined` is the state nobody
 * set. Both are spellings of the same thing, and a screen should not have to
 * know which of them its own loader reaches for.
 */
export type Queue = number | null | undefined;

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
 *
 * A queue nobody managed to count is not a queue with nothing in it, and the
 * difference is the whole ring. "Met" here is `left === 0`, so an uncounted
 * queue read as a cleared one: the bar fills, the 🎉 replaces the 🎯 and the
 * screen congratulates a student on a day it never saw, beside a review button
 * still offering the cards it says are done. There is no honest goal to divide
 * by then, so there is no ring and no celebration either — `goal` and
 * `progress` are null together and `met` is false. The home screen had already
 * reached this by dropping the ring on a failed read; the dashboard drew it
 * from the same arithmetic and kept it.
 *
 * The rule is over the whole domain rather than over the one spelling of it a
 * screen happens to use today, because every other spelling failed the same
 * way and more quietly: `clean` mapped `undefined`, `NaN`, `Infinity` and a
 * negative to 0 apiece, and 0 left is the day being over. So a count is a
 * finite number of cards, zero or more, and everything that is not one of
 * those is a queue nobody counted.
 */
export function dailyGoal(reviewed: number, due: Queue): DailyGoal {
  const done = Math.max(0, clean(reviewed));
  // `typeof` as well as `Number.isFinite`, because this is the boundary the
  // screens' loaders hand their reads across and TypeScript is not there at
  // runtime: whatever a failed read leaves behind arrives here as itself.
  if (typeof due !== "number" || !Number.isFinite(due) || due < 0) {
    return { goal: null, done, met: false, progress: null };
  }
  const left = Math.floor(due);
  const work = done + left;
  const goal = work > 0 ? work : MIN_DAILY_GOAL;
  const met = left === 0 && done > 0;
  // A full ring with cards still due is the same lie in the other direction:
  // 999 of 1000 rounds to 100%, and the student stops.
  const filled = Math.min(100, Math.round((done / goal) * 100));
  return { goal, done, met, progress: met ? 100 : Math.min(filled, 99) };
}
