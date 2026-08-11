import type { SupabaseClient } from "@supabase/supabase-js";
import { deadlinePassed } from "@/lib/dates";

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
 * Is this invite one the pack's own owner opened?
 *
 * The panel that creates invites is behind `isOwner`, so for a real one these
 * two are the same person. Nothing enforced it. The insert policy in
 * db/invite-tokens.sql is `with check (created_by = auth.uid())` — it pins who
 * is named as the creator and says nothing about which pack — and the
 * publishable key that ships in the client bundle is enough to post a row
 * naming any pack id, read the token back, and redeem it. db/invite-owner.sql
 * closes that; this is what app/api/invite/[token]/route.ts refuses on in the
 * meantime, and it is the check that matters either way, because the route is
 * the only thing that can write `pack_members`.
 *
 * Written as a predicate over two unknowns rather than a `!==` at the call
 * site, because the shapes that reach it are not guaranteed to be strings.
 * `created_by` may be null on a row written before it was required, and the
 * embedded pack arrives from PostgREST with `user_id` optional — and
 * `null !== null` is false, so the plain spelling would read two absent values
 * as a match and admit exactly the row it exists to stop.
 */
export function inviteIsOwners(createdBy: unknown, packOwner: unknown): boolean {
  return typeof createdBy === "string" && createdBy !== "" && createdBy === packOwner;
}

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
 * The link this owner already has open on this pack.
 *
 * The panel never asked. `inviteUrl` started null and only ever got a value
 * from the button that mints one, so an owner who generated a link on Monday
 * came back on Tuesday to a panel offering to generate one — while the Monday
 * link went on working for seven days. Both controls that close that door,
 * **Cancel this link** and the line saying when it expires, are drawn beside
 * the link and nowhere else, so the only route to revoking a link somebody
 * regretted was to press **Generate** first and hand out a fresh working one on
 * the way to cancelling it.
 *
 * @returns `ok` false when the read failed. `token` null then, and null also
 *   when the read landed and there is genuinely nothing open — the panel has to
 *   tell those apart, because only one of them means "no link exists".
 *
 * An expired row is not a link. It sits in the table until something revokes
 * it, and `app/api/invite/[token]/route.ts` refuses it, so printing it would
 * hand the owner a URL to copy and send that 404s for whoever clicks it.
 * `deadlinePassed` treats an unreadable `expires_at` as passed, which is the
 * safe direction here too: the worst case is a panel offering to generate a
 * link that already exists, and generating replaces it.
 *
 * Newest expiry first, so that if the table ever does hold two live rows for
 * one person — the shape `replaceInvite` exists to prevent — the one shown is
 * the one that outlives the other. Revoking takes both either way.
 */
export async function readInvite(
  db: SupabaseClient,
  packId: number,
  userId: string,
  now: number = Date.now(),
): Promise<{ ok: boolean; token: string | null }> {
  try {
    const { data, error } = await db
      .from("pack_invites")
      .select("token, expires_at")
      .eq("pack_id", packId)
      .eq("created_by", userId)
      .order("expires_at", { ascending: false });
    if (error) return { ok: false, token: null };
    for (const row of (data ?? []) as { token?: unknown; expires_at?: unknown }[]) {
      if (deadlinePassed(row.expires_at, now)) continue;
      if (typeof row.token === "string" && row.token) return { ok: true, token: row.token };
    }
    return { ok: true, token: null };
  } catch {
    return { ok: false, token: null };
  }
}

/**
 * What happened, in the terms the panel has to redraw itself in.
 *
 * `previous` is the whole reason this isn't `string | null`. The two failures
 * leave the owner in opposite situations, and the screen has to tell them
 * apart:
 *
 * - `kept` — the revoke failed, so nothing was deleted. The link on screen is
 *   the link that was there and it still resolves. Leave it up.
 * - `gone` — the revoke worked and the insert didn't. The token still printed
 *   in the panel was deleted a moment ago. Leaving it up hands the owner a
 *   dead link to copy and send, and they find out from the classmate who
 *   clicks it.
 */
export type ReplaceInviteResult =
  | { ok: true; token: string }
  | { ok: false; previous: "kept" | "gone" };

/**
 * Replace whatever invite is open with a fresh one.
 *
 * The revoke comes first and a failed revoke stops the whole thing. Creating
 * the new link anyway would leave two working links behind a button that says
 * "New link" — the precise bug this exists to fix, restored by an error path.
 * Nothing is lost by refusing: the owner still has the link they had, and
 * pressing the button again retries the whole sequence.
 *
 * Once the revoke has gone through, though, that reassurance stops being true.
 * The old row is deleted whether or not the insert that follows works, so a
 * failure there is not "nothing happened" — it is one fewer working link than
 * the owner started with, which is the safe direction to fail in but not one
 * to fail in quietly.
 */
export async function replaceInvite(
  db: SupabaseClient,
  packId: number,
  userId: string,
): Promise<ReplaceInviteResult> {
  const revoked = await revokeInvites(db, packId, userId);
  if (!revoked.ok) return { ok: false, previous: "kept" };

  try {
    const { data, error } = await db
      .from("pack_invites")
      .insert({ pack_id: packId, created_by: userId })
      .select("token")
      .single();
    // Logged, not swallowed. By this point the owner's old link is already
    // gone, so this is the branch where somebody has lost something — and it
    // was the one branch here that left no trace of why.
    if (error) {
      console.error("[pack-invite] insert failed after revoke", error);
      return { ok: false, previous: "gone" };
    }
    const token = (data as { token?: unknown } | null)?.token;
    if (typeof token === "string" && token) return { ok: true, token };
    // No error and no usable token: the row may or may not exist, and a token
    // this function can't read is a token the owner can't use either.
    console.error("[pack-invite] insert returned no token after revoke");
    return { ok: false, previous: "gone" };
  } catch (err) {
    console.error("[pack-invite] insert threw after revoke", err);
    return { ok: false, previous: "gone" };
  }
}
