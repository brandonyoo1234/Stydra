import type { SupabaseClient } from "@supabase/supabase-js";
import { dayKey, streakFromDays } from "@/lib/dates";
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
 * `today` is the clock's seam, as in `streakFromDays`. Nothing in the app
 * passes it.
 */
export async function readFinishStreak(
  supabase: SupabaseClient,
  userId: string,
  today: Date = new Date(),
): Promise<number | null> {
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
    return days === null ? null : streakFromDays([...days], today);
  } catch (err) {
    console.error("[streak] couldn't read the study days:", err);
    return null;
  }
}
