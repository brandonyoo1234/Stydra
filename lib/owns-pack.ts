import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Whether this account owns any pack row at all — one column of at most one row.
 *
 * Samples count as owned, on purpose: the answer gates the ready-made pack
 * offer, and an account that has already taken the sample must not be handed a
 * button that inserts a second one.
 *
 * `null` means we could not tell — the read failed or threw. Every caller
 * treats `null` as "do not show": a timeout is not evidence of an empty
 * library.
 */
export async function ownsAnyPack(db: SupabaseClient, userId: string): Promise<boolean | null> {
  try {
    const { data, error } = await db.from("packs").select("id").eq("user_id", userId).limit(1);
    if (error || !data) return null;
    return data.length > 0;
  } catch { return null; }
}
