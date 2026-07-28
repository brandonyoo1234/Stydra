import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * One live invite link per pack, and a way to take it back.
 *
 * The invite panel shows a single link and a **New link** button beside it. The
 * button inserted a second row into `pack_invites` and showed the new token —
 * and left the first one in the table, valid, until it expired seven days
 * later. So "New link" replaced what was on screen and nothing else: an owner
 * who pressed it because they'd posted the link somewhere they regretted had
 * handed out two working links instead of none.
 *
 * Nothing deleted an invite anywhere in the app, either, so there was no way to
 * close the door at all — the same shape as `share_id`, one table over.
 *
 * These two functions are the whole model: at most one invite per person per
 * pack, and the old one goes before the new one exists.
 */

/**
 * Withdraw every invite this person has open on this pack.
 *
 * @returns `removed` is the number of links that stopped working. It is only
 *   meaningful when `ok` — an error means the rows are still there and still
 *   resolving, which is the answer a caller must not round down to "fine".
 *
 * Filtered on `created_by` as well as `pack_id` because that is the condition
 * the delete policy in db/invite-tokens.sql enforces. Sending a delete the
 * database will filter to nothing and reading the empty result as success is
 * exactly the failure this app has hit before; here the filter says out loud
 * which rows are meant to match.
 */
export async function revokeInvites(
  db: SupabaseClient,
  packId: number,
  userId: string,
): Promise<{ ok: boolean; removed: number }> {
  try {
    const { data, error } = await db
      .from("pack_invites")
      .delete()
      .eq("pack_id", packId)
      .eq("created_by", userId)
      .select("id");
    if (error) return { ok: false, removed: 0 };
    return { ok: true, removed: data?.length ?? 0 };
  } catch {
    return { ok: false, removed: 0 };
  }
}

/**
 * Replace whatever invite is open with a fresh one.
 *
 * The revoke comes first and a failed revoke stops the whole thing. Creating
 * the new link anyway would leave two working links behind a button that says
 * "New link" — the precise bug this exists to fix, restored by an error path.
 * Nothing is lost by refusing: the owner still has the link they had, and
 * pressing the button again retries the whole sequence.
 */
export async function replaceInvite(
  db: SupabaseClient,
  packId: number,
  userId: string,
): Promise<string | null> {
  const revoked = await revokeInvites(db, packId, userId);
  if (!revoked.ok) return null;

  try {
    const { data } = await db
      .from("pack_invites")
      .insert({ pack_id: packId, created_by: userId })
      .select("token")
      .single();
    const token = (data as { token?: unknown } | null)?.token;
    return typeof token === "string" && token ? token : null;
  } catch {
    return null;
  }
}
