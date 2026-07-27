import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { updateOrInsert } from "@/lib/upsert";

/**
 * Write fields onto a user's profile, creating the row if it isn't there yet.
 *
 * The single sanctioned way to write `profiles` — a bare insert or update from
 * a page is how the duplicate rows got there. Four places used to do it by
 * hand, and buying Pro with the profile page open was enough to leave a user
 * with two rows, which silently voids the subscription on every surface at
 * once. See lib/upsert.ts for the mechanism and db/profiles-unique.sql for the
 * full chain.
 *
 * `created` is only meaningful when `error` is null.
 */
export async function saveProfile(
  client: SupabaseClient,
  userId: string,
  fields: Record<string, unknown>
): Promise<{ error: PostgrestError | null; created: boolean }> {
  return updateOrInsert(client, "profiles", { user_id: userId }, fields);
}

/**
 * Store the exam date for one of a user's packs.
 *
 * Same shape, same reason: this was a check-then-insert too, and the pack page
 * reads the date back with .single(). A second row makes the countdown and the
 * study plan both behave as though no date was ever set.
 */
export async function saveExamDate(
  client: SupabaseClient,
  userId: string,
  packId: number,
  examDate: string
): Promise<{ error: PostgrestError | null }> {
  const { error } = await updateOrInsert(
    client,
    "exam_dates",
    { user_id: userId, pack_id: packId },
    { exam_date: examDate }
  );
  return { error };
}
