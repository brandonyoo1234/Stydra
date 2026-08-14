import type { SupabaseClient } from "@supabase/supabase-js";
import { deadlineAt, deadlinePassed } from "@/lib/dates";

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
 *   `expiresAt` is the moment the returned token stops working, and it belongs
 *   to that token: the row this loop settled on, not the newest row and not a
 *   constant. Null when there is no token, and null when the row carried an
 *   expiry nothing could read — which cannot happen alongside a token, since
 *   that is the same condition `deadlinePassed` skips a row on, but the type
 *   says so anyway rather than asking a reader to prove it.
 *
 * The expiry comes back because the panel prints a sentence about it. That
 * sentence used to be `t("pack.linkExpires")` — "Link expires in 7 days",
 * flat, under whatever link was on screen. Seven days is how long a link
 * starts out lasting, so the sentence was true for a few minutes after
 * Generate and wrong every time an owner came back to the panel afterwards: on
 * day six it promised a week, and it went on promising a week while the link
 * had hours left. An owner reading it has one decision to make — post this
 * link, or press New link first — and the screen was answering it with a
 * number it had already read off the row and thrown away.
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
): Promise<{ ok: boolean; token: string | null; expiresAt: number | null }> {
  try {
    const { data, error } = await db
      .from("pack_invites")
      .select("token, expires_at")
      .eq("pack_id", packId)
      .eq("created_by", userId)
      .order("expires_at", { ascending: false });
    if (error) return { ok: false, token: null, expiresAt: null };
    for (const row of (data ?? []) as { token?: unknown; expires_at?: unknown }[]) {
      if (deadlinePassed(row.expires_at, now)) continue;
      if (typeof row.token === "string" && row.token) {
        return { ok: true, token: row.token, expiresAt: deadlineAt(row.expires_at) };
      }
    }
    return { ok: true, token: null, expiresAt: null };
  } catch {
    return { ok: false, token: null, expiresAt: null };
  }
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * How long the owner has left, in the words the panel says it in.
 *
 * A key and what fills it rather than a sentence, because the sentence is nine
 * other sentences too and this file has no locale. The fill is a `vars`, in the
 * shape every other sentence this app puts away to be printed elsewhere travels
 * in, and the number inside it is `count`, which is the one name `translate`
 * picks a plural form from.
 *
 * `null` for an expiry nothing can read. The panel then says nothing at all,
 * which is the honest answer and the reason this doesn't fall back to the flat
 * sentence it replaces: a line that always claims seven days is worse than no
 * line, and it is exactly what was there. Nothing else about the panel depends
 * on this — the link, the copy button and **Cancel this link** are all still
 * drawn — so the cost of saying nothing is a missing sentence, not a missing
 * control.
 *
 * Expired is a case even though `readInvite` filters expired rows out, because
 * the panel is a screen somebody leaves open. A tab opened on Sunday with a
 * link that ran out on Monday still has the link printed in it, and "expires in
 * 1 hour" would be the third wrong thing that screen has said about the same
 * row. It carries no `vars`, because "This link has expired" counts nothing —
 * and a sentence handed a number it has nowhere to put is how a number gets
 * into a translation that shouldn't have one. It used to be `count: 0` for the
 * sake of one shape, which bought uniformity by making the shape wrong: an
 * optional `vars` is how this codebase already says a sentence takes no fill,
 * and it is the spelling the guard over held sentences can read.
 *
 * Days round to the nearest and hours round up, and the two meet at 24. A link
 * minted a moment ago reads as the seven days it is rather than the six days
 * and twenty-three hours it technically has, and a link with fifty minutes on
 * it reads as an hour rather than as none. Both directions of that are lies of
 * under an hour on a deadline a week wide; a fixed "7 days" was a lie of up to
 * seven days.
 */
export function inviteExpiryLine(
  expiresAt: unknown,
  now: number = Date.now(),
):
  | { key: "pack.linkExpiresDays" | "pack.linkExpiresHours"; vars: { count: number } }
  | { key: "pack.linkExpired" }
  | null {
  const at = deadlineAt(expiresAt);
  if (at === null) return null;
  const left = at - now;
  if (left <= 0) return { key: "pack.linkExpired" };
  const hours = Math.ceil(left / HOUR);
  if (hours < 24) return { key: "pack.linkExpiresHours", vars: { count: hours } };
  return { key: "pack.linkExpiresDays", vars: { count: Math.round(left / DAY) } };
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
  | { ok: true; token: string; expiresAt: number | null }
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
      // `expires_at` is the column's own default, so the row knows when it dies
      // and this is the only moment the browser can be told without asking
      // again. Without it the panel would print a fresh link under no sentence
      // at all until the next load — the one time it can be certain the answer
      // is seven days.
      .select("token, expires_at")
      .single();
    // Logged, not swallowed. By this point the owner's old link is already
    // gone, so this is the branch where somebody has lost something — and it
    // was the one branch here that left no trace of why.
    if (error) {
      console.error("[pack-invite] insert failed after revoke", error);
      return { ok: false, previous: "gone" };
    }
    const row = data as { token?: unknown; expires_at?: unknown } | null;
    const token = row?.token;
    if (typeof token === "string" && token) {
      return { ok: true, token, expiresAt: deadlineAt(row?.expires_at) };
    }
    // No error and no usable token: the row may or may not exist, and a token
    // this function can't read is a token the owner can't use either.
    console.error("[pack-invite] insert returned no token after revoke");
    return { ok: false, previous: "gone" };
  } catch (err) {
    console.error("[pack-invite] insert threw after revoke", err);
    return { ok: false, previous: "gone" };
  }
}
