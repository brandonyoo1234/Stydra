import type { SupabaseClient } from "@supabase/supabase-js";
import { dayKey, localDateKey, streakFromDays } from "@/lib/dates";
import { fetchAllRows } from "@/lib/paged";
import { readOutbox, withQueuedDays } from "@/lib/rating-outbox";

/**
 * The streak, for the finish of a review: one read of `study_sessions`, and
 * the days this browser still holds unsent counted in.
 *
 * `getStreak` in lib/streak.ts is the same read and hands back only the
 * number. The finish needs the days as well, because a day studied offline
 * yesterday sits in the outbox until a flush lands it (lib/rating-outbox.ts),
 * and the home counts that day the moment the student opens it
 * (`streakWithQueuedDays`, which is `withQueuedDays` and one recount). Without
 * it this screen would say "2 day streak" and the next one "3", a minute
 * apart.
 *
 * `null` is "nobody could count it": a read that failed, was cut short, or
 * threw. It is never a zero, and the screen that gets it says the sentence
 * without a number. Never rejects, because the caller is an effect on a
 * screen that has nothing to do with a failure but leave the line as it was.
 *
 * `returning` is the second thing the same days say: this student has studied
 * before, and today is day one again. See `finishStreakOf`.
 *
 * `today` is the clock's seam, as in `streakFromDays`. Nothing in the app
 * passes it.
 */
export type FinishStreakRead = { streak: number; returning: boolean };

/**
 * The count, and whether it is a student coming back.
 *
 * Five days in a row, three days away, and the finish said "1 day streak.
 * Today is locked in." That is the sentence a stranger's first session gets,
 * said to the one student the app most needs back tomorrow. The days were
 * already in hand: `returning` is a streak of exactly one with a study day on
 * record before today. A day missed inside the weekly grace is bridged by the
 * walk and reads two or more, so it is never called a return, and a first
 * session ever has no earlier day.
 */
export function finishStreakOf(days: readonly string[], today: Date = new Date()): FinishStreakRead {
  const streak = streakFromDays([...days], today);
  const todayKey = localDateKey(today);
  return { streak, returning: streak === 1 && days.some((day) => day !== "" && day < todayKey) };
}

export async function readFinishStreak(
  supabase: SupabaseClient,
  userId: string,
  today: Date = new Date(),
): Promise<FinishStreakRead | null> {
  try {
    const { rows, complete, error } = await fetchAllRows<{ studied_at: string }>(
      () => supabase.from("study_sessions").select("studied_at").eq("user_id", userId),
      "id",
    );
    if (!complete) {
      console.error("[streak] couldn't read the study days:", error);
      return null;
    }
    const days = withQueuedDays(new Set(rows.map((r) => dayKey(r.studied_at))), readOutbox(userId));
    return days === null ? null : finishStreakOf([...days], today);
  } catch (err) {
    console.error("[streak] couldn't read the study days:", err);
    return null;
  }
}
