import type { SupabaseClient } from "@supabase/supabase-js";
import { isSamplePackTitle } from "@/lib/demo-packs/titles";

/**
 * Whether this account owns any pack row at all — one column of at most one row.
 *
 * Samples count as owned, on purpose: the answer gates the ready-made pack
 * offer, and an account that has already taken the sample must not be handed a
 * button that inserts a second one. The question "has this student built
 * anything" is `ownsBuiltPack` below, and the two must not be swapped either
 * way.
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

/**
 * How many rows `ownsBuiltPack` reads. An account holds one sample, or a
 * handful if it took it on two devices at once; a page that comes back full of
 * nothing else is the one case this cannot answer, and it answers `null`.
 */
export const BUILT_PACK_PAGE = 20;

/**
 * Whether this account owns a pack that is not the ready-made sample — one the
 * student built.
 *
 * For the bottom nav's fifth tab (lib/fifth-tab.ts), which sells the plan once
 * a free account has built something. `ownsAnyPack` answered it, and that one
 * counts the sample on purpose, so a student who had only studied our deck was
 * shown the crown on every screen but the home, which already waited for a
 * pack of their own (lib/own-pack-count.ts).
 *
 * The titles come back and are matched here with `isSamplePackTitle` rather
 * than left out by a `not.in` on the server: it is the test `ownPackCount`
 * gives the home's banner, so the crown and the banner agree about an untitled
 * pack (`NOT IN` drops a NULL title), and no title has to cross the URL.
 *
 * `null` when the read failed or threw, and when a full page held only
 * samples. The tab reads `null` as it always has — not yet.
 */
export async function ownsBuiltPack(db: SupabaseClient, userId: string): Promise<boolean | null> {
  try {
    const { data, error } = await db.from("packs").select("title").eq("user_id", userId).limit(BUILT_PACK_PAGE);
    if (error || !data) return null;
    const rows = data as { title: string | null }[];
    if (rows.some((p) => !isSamplePackTitle(p.title))) return true;
    return rows.length < BUILT_PACK_PAGE ? false : null;
  } catch { return null; }
}
