/**
 * When "this month" starts, and how much of it a student has spent.
 *
 * The window was written out four times — twice on the server in
 * lib/rate-limit.ts, and twice in the browser on /upload and /podcast — and
 * every copy said the same thing:
 *
 *     const m = new Date(); m.setDate(1); m.setHours(0, 0, 0, 0);
 *
 * which is midnight on the 1st *in whatever timezone the code is running in*.
 * On Vercel that is UTC. In a browser it is the student's own, and the two are
 * not a few hours apart at the boundary — they are a whole month apart:
 *
 *   Tokyo, 02:00 on the 1st. The browser's window opened two hours ago and
 *   counts nothing, so /upload says "0 of 3 packs used" and lets the student
 *   paste a lecture in. The server is still on the 31st, counts all of last
 *   month, and answers 403.
 *
 *   Los Angeles, 18:00 on the 31st. The browser is still in last month and
 *   counts all of it, so /upload refuses and offers an upgrade — for packs the
 *   server reset six hours ago and would have generated.
 *
 * So the window is UTC here, stated rather than inherited from the process, and
 * both sides read it from this file. UTC is also what the sentence beside it
 * has always promised: "Resets on the 1st" is only one moment if everybody
 * agrees which 1st.
 *
 * This file is a leaf on purpose — a type-only supabase import and nothing
 * else — because a screen has to be able to show a student the same number the
 * route will enforce, and lib/rate-limit.ts pulls in the service-role client.
 */
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

/**
 * Midnight UTC on the 1st of `now`'s month, as the ISO string PostgREST
 * compares `created_at` against.
 */
export function monthStartIso(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

/**
 * Requests this account has made on `route` since the month opened.
 *
 * `used` is null when the read failed, never 0 — supabase-js reports a failure
 * in `error` rather than by throwing, and a count that came back null and was
 * then `?? 0`'d is a month with everything still available. The server refuses
 * to charge a quota it couldn't count; a screen has to refuse to draw one.
 *
 * The two fields are a union rather than two independent nullables, so a caller
 * that checks `error` has a plain number afterwards, and one that forgets to
 * check gets a type error instead of a plausible-looking zero.
 */
export async function countThisMonth(
  client: SupabaseClient,
  userId: string,
  route: string,
  now?: Date,
): Promise<{ used: number; error: null } | { used: null; error: PostgrestError }> {
  const { count, error } = await client
    .from("api_usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("route", route)
    .gte("created_at", monthStartIso(now));
  if (error) return { used: null, error };
  return { used: count ?? 0, error: null };
}
