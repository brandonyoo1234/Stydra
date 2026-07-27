import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

/** Postgres unique violation — someone inserted the row between our two calls. */
const DUPLICATE = "23505";

/**
 * Write fields onto a user's profile, creating the row if it isn't there yet.
 *
 * Four places used to do this by hand, all the same way: select the row, then
 * insert if nothing came back. Two of them overlapping — buying Pro with the
 * profile page open is enough — left the user with two profile rows, and a
 * duplicate profile silently voids a subscription: every plan read in the app
 * is .single(), PostgREST answers that with PGRST116 when more than one row
 * matches, and the app reads PGRST116 as "no profile, so free". See
 * db/profiles-unique.sql for the full chain.
 *
 * Updating first and inserting only when nothing matched closes most of the
 * window. The unique index from that migration closes the rest: two writers
 * that both find nothing will both try to insert, and the loser is told so
 * rather than quietly creating the second row, so it can apply its fields to
 * the row that won.
 *
 * It also fixes a quieter bug in the update-only callers. An UPDATE that
 * matches no rows is not an error — so the settings page reported a saved
 * username to anyone whose profile row didn't exist yet, and saved nothing.
 *
 * `created` is only meaningful when `error` is null.
 */
export async function saveProfile(
  client: SupabaseClient,
  userId: string,
  fields: Record<string, unknown>
): Promise<{ error: PostgrestError | null; created: boolean }> {
  const { data: updated, error: updateError } = await client
    .from("profiles")
    .update(fields)
    .eq("user_id", userId)
    .select("id");

  if (updateError) return { error: updateError, created: false };
  if (updated && updated.length > 0) return { error: null, created: false };

  const { error: insertError } = await client
    .from("profiles")
    .insert({ user_id: userId, ...fields });

  if (!insertError) return { error: null, created: true };
  // Not a lost race — a real failure, including the username unique index,
  // which the caller needs to report as "that name is taken" rather than retry.
  if (insertError.code !== DUPLICATE) return { error: insertError, created: false };

  const { error: retryError } = await client
    .from("profiles")
    .update(fields)
    .eq("user_id", userId);

  return { error: retryError ?? null, created: false };
}
