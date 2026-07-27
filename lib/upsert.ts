import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

/** Postgres unique violation — someone inserted the row between our two calls. */
const DUPLICATE = "23505";

/**
 * Write fields onto the row matching `match`, creating it if it isn't there.
 *
 * Every place in this app that stores one row per user did the same thing by
 * hand: select the row, then insert if nothing came back. Two of those
 * overlapping — two tabs, or a webhook landing while a page is open — leaves a
 * duplicate, and a duplicate is not cosmetic here. Reads use .single(), which
 * PostgREST answers with PGRST116 for "more than one row" exactly as it does
 * for "no rows", so the second row makes the value read as *missing*: the plan
 * reads as free, the exam date disappears, and nothing logs an error.
 *
 * Updating first and inserting only when nothing matched closes most of the
 * window. A unique index on the match columns closes the rest — two writers
 * that both find nothing will both try to insert, and the loser is told so
 * rather than quietly creating the second row, so it can apply its fields to
 * the row that won. See db/profiles-unique.sql.
 *
 * It also fixes a quieter bug in update-only callers. An UPDATE matching no
 * rows is not an error, so those reported success and saved nothing whenever
 * the row didn't exist yet.
 *
 * `created` is only meaningful when `error` is null.
 */
export async function updateOrInsert(
  client: SupabaseClient,
  table: string,
  match: Record<string, unknown>,
  fields: Record<string, unknown>
): Promise<{ error: PostgrestError | null; created: boolean }> {
  const where = <T extends { eq(col: string, val: unknown): T }>(q: T): T =>
    Object.entries(match).reduce((acc, [col, val]) => acc.eq(col, val), q);

  const { data: updated, error: updateError } = await where(
    client.from(table).update(fields)
  ).select("*");

  if (updateError) return { error: updateError, created: false };
  if (updated && updated.length > 0) return { error: null, created: false };

  const { error: insertError } = await client.from(table).insert({ ...match, ...fields });

  if (!insertError) return { error: null, created: true };
  // Not a lost race — a real failure. profiles.username has its own unique
  // index, so 23505 doesn't always mean "someone created the row first", and
  // the caller needs "that name is taken" to survive the retry below.
  if (insertError.code !== DUPLICATE) return { error: insertError, created: false };

  const { error: retryError } = await where(client.from(table).update(fields));

  return { error: retryError ?? null, created: false };
}
