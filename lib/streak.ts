import { loadSupabase } from "@/lib/supabase-lazy";
import { localDateKey, streakFromDays } from "@/lib/dates";

/**
 * Loaded on demand rather than imported, because the landing page calls
 * `getStreak` and nothing else here. A static import would have put the whole
 * auth SDK back on the critical path of the marketing page through the side
 * door — see lib/supabase-lazy. The four signed-in callers already hold the
 * module, so for them this resolves from cache.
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
export async function logStudySession(userId: string) {
  const supabase = await loadSupabase();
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

export async function getStreak(userId: string): Promise<number> {
  const supabase = await loadSupabase();
  const { data, error } = await supabase
    .from("study_sessions")
    .select("studied_at")
    .eq("user_id", userId)
    .order("studied_at", { ascending: false });

  if (error || !data) return 0;
  return streakFromDays(data.map((r) => String(r.studied_at).slice(0, 10)));
}
