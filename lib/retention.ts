import type { SupabaseClient } from "@supabase/supabase-js";

/** What one scrub cleared. Both counts are rows changed, not rows deleted. */
export type ScrubCounts = { funnelEvents: number; profiles: number };

/**
 * Clear Meta's click id from every row old enough that it can no longer
 * attribute anything. Calls `public.scrub_fbclid()` from db/fbclid-retention.sql
 * — the whole policy, including the window, lives in that file's default
 * argument, and this passes none so there is exactly one place to change it.
 *
 * WHY THIS IS A LINE IN A ROUTE AND NOT A DATABASE JOB
 *
 * The migration schedules itself with `pg_cron` when the extension is there,
 * and says so in a `raise notice` when it is not. On this project it is not:
 * `create extension pg_cron` needs a privilege the SQL editor's session does
 * not hold, so enabling it is a click in the dashboard by whoever owns the
 * account. That made a retention policy — the one kind of promise that is worth
 * nothing unless it repeats — depend on somebody remembering to press a button,
 * and a one-off scrub is stale the next morning: the rows written today are the
 * rows that are thirty days old in a month.
 *
 * There is already a daily job with the service role in its hand, so it runs
 * here. `service_role` is the one grantee left on the function after the three
 * revokes in that file (`postgres` and `service_role` hold EXECUTE; `anon`,
 * `authenticated` and `PUBLIC` were revoked, so no browser holding the
 * publishable key can call it) — which is checked, not assumed, by
 * tests/retention.test.ts against the file that does the revoking.
 *
 * Enabling `pg_cron` later is still fine and changes nothing: the job and this
 * call do the same idempotent update, and whichever runs first leaves the other
 * with nothing to clear.
 *
 * BOTH OUTCOMES ARE LOGGED, AND NEITHER IS THROWN
 *
 * The caller is the retention-email cron, and the two jobs must not be able to
 * take each other down. A scrub that fails because the function has not been
 * created yet — a fresh database, the migration unpasted — is a `null` here and
 * a line in the log, not a 500 that stops every reminder for the day.
 *
 * @param context short tag for the log lines, so each names its caller.
 */
export async function scrubFbclid(
  admin: SupabaseClient,
  context: string,
): Promise<ScrubCounts | null> {
  const { data, error } = await admin.rpc("scrub_fbclid");
  if (error) {
    console.error(`[${context}] fbclid scrub failed:`, error.message);
    return null;
  }
  // `returns table (...)` reaches PostgREST as an array of one row. Read it
  // defensively rather than by index: a function that returns no rows is a
  // shape this has to survive, and `data[0].funnel_events_cleared` on an empty
  // array is the throw this whole function exists not to do.
  const row = (Array.isArray(data) ? data[0] : data) as
    | { funnel_events_cleared?: number; profiles_cleared?: number }
    | undefined;
  const counts = {
    funnelEvents: Number(row?.funnel_events_cleared ?? 0),
    profiles: Number(row?.profiles_cleared ?? 0),
  };
  // A success says so out loud, and this is the only line that will.
  //
  // The route reports these counts in its JSON, which is the right place for a
  // person who curls it — but the only caller that ever will is Vercel Cron,
  // and Cron throws the body away. So the nightly run of a promise about
  // personal data left no trace anybody could read: a scrub that had been
  // silently answering 42501 since the day the revokes were tidied is
  // indistinguishable, from outside, from a scrub with nothing to clear.
  // Failure has had a log line since this function was written; the success is
  // the half that is actually evidence, because it is the one that says the
  // policy is still running.
  //
  // Zeroes are logged too, and are the expected reading for now — nothing in
  // this database is thirty days old yet. The number is not the point. That the
  // line appears at all is: it is the difference between a retention policy and
  // a sentence in a privacy notice about one.
  console.log(
    `[${context}] fbclid scrub cleared ${counts.funnelEvents} funnel_events and ${counts.profiles} profiles`,
  );
  return counts;
}
