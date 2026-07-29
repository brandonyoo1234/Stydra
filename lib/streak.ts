import type { SupabaseClient } from "@supabase/supabase-js";
import { localDateKey, streakFromDays } from "@/lib/dates";
import { fetchAllRows } from "@/lib/paged";

/**
 * The client comes in rather than being reached for.
 *
 * This file used to call `loadSupabase()`, on the grounds that the landing page
 * called `getStreak` and a static import would have put a 230 KB auth SDK back
 * on the critical path of the marketing page through the side door. That was
 * true when it was written and isn't now: the landing page stopped calling it,
 * and all four callers are signed-in screens that already import the client and
 * hold it in their route bundle, so the lazy load resolved from cache and
 * bought nothing but an await.
 *
 * What it cost was reachability. A module that reaches for a browser singleton
 * cannot be run anywhere else, so the two functions the streak depends on had
 * no tests at all — while the number they return is the one this whole app is
 * built on keeping.
 */

/** Postgres unique violation. */
const DUPLICATE = "23505";

/**
 * Records that the user studied today, once per day.
 *
 * Both call sites fire this and forget, so it reports rather than throws — an
 * unhandled rejection mid-session would be worse than a missed streak day. It
 * used to discard both errors instead, which meant an outage lost the day with
 * nothing anywhere to say so.
 */
export async function logStudySession(supabase: SupabaseClient, userId: string) {
  const today = localDateKey();

  // A list read, not .single(): PostgREST fails .single() with PGRST116 for
  // "more than one row" as well as for "no rows", so an existing duplicate
  // read as "not logged yet" and this added a third.
  const { data: existing, error: readErr } = await supabase
    .from("study_sessions")
    .select("id")
    .eq("user_id", userId)
    .eq("studied_at", today);

  if (existing && existing.length > 0) return;
  // A read we don't trust isn't a reason to write a duplicate, and supabase-js
  // returns { data: null, error } rather than throwing — so an unchecked read
  // looked exactly like "not logged yet". A list read has no "no rows" error to
  // exempt: an empty result is data, so anything in `error` is a real failure.
  if (readErr) {
    console.error("[streak] couldn't check today's session:", readErr);
    return;
  }

  const { error: writeErr } = await supabase.from("study_sessions").insert({
    user_id: userId,
    studied_at: today,
  });
  // A duplicate means a second tab won the race — today is logged either way.
  if (writeErr && writeErr.code !== DUPLICATE) {
    console.error("[streak] couldn't log today's session:", writeErr);
  }
}

/**
 * How many days in a row, or `null` when we couldn't find out.
 *
 * `null` rather than `0`, and the difference is the whole point. A streak of
 * zero is a real state with a real sentence attached — "Study any pack today to
 * start your streak" — and this used to return it for a dropped connection. So
 * a student on a forty-day streak opened the dashboard on hotel wifi and was
 * told, in the largest text on the screen and next to a greyed-out flame, that
 * they had none and should start one. The streak is the number this whole app
 * is built on keeping; telling someone they lost it is the most expensive thing
 * a failed read can say here.
 *
 * The dashboard even had the machinery to say so — it names four reads that can
 * fail and shows a banner when any of them does — and the streak could not join
 * that list, because a `number` has nowhere to put "I don't know". That is what
 * changed. What each screen does with the null is its own decision; none of
 * them is allowed to render it as a zero.
 *
 * A truncated read is the same answer, for the same reason. This was the last
 * read of `study_sessions` still going out unpaged, and PostgREST stops at 1000
 * rows without saying so — which is a little under three years of daily study,
 * reached first by exactly the students with the longest streaks. The rows that
 * fit are not the recent ones either; they are whichever thousand the table
 * hands back, so counting them would produce a number with no meaning.
 *
 * Only the two screens that don't already read `study_sessions` call this. The
 * dashboard and the home page hold every row it would fetch by the time they
 * would ask, so they run `streakFromDays` over what they have rather than
 * reading the same table a second time.
 */
export async function getStreak(supabase: SupabaseClient, userId: string): Promise<number | null> {
  const { rows, complete, error } = await fetchAllRows<{ studied_at: string }>(
    () => supabase.from("study_sessions").select("studied_at").eq("user_id", userId),
    "id",
  );

  if (!complete) {
    console.error("[streak] couldn't read the study days:", error);
    return null;
  }
  // `streakFromDays` sorts what it is given, so paging by `id` rather than by
  // date costs nothing here and buys the stable page boundary a date can't.
  return streakFromDays(rows.map((r) => String(r.studied_at).slice(0, 10)));
}
