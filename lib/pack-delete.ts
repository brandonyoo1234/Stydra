import type { SupabaseClient } from "@supabase/supabase-js";
import { readPackOwner } from "@/lib/pack-members";
import { chunkIds, fetchAllRows } from "@/lib/paged";

/**
 * Deleting a pack.
 *
 * There was no way to. Not on the dashboard, not on the study screen, not
 * anywhere: `grep -rn '\.delete()' app lib` returned eight call sites and none
 * of them named `packs`. A student who uploaded the wrong file, or made a pack
 * to see what the app did, or put something personal in one, had exactly one
 * remedy — delete the whole account. Everything else in this app can be undone
 * now; the object the whole app is built around could not.
 *
 * Five tables carry a `pack_id`, confirmed against the live project by asking
 * PostgREST for that column on each (an unknown column is a 42703 at parse
 * time, which makes the schema probe-able read-only). They are deleted
 * explicitly rather than left to a foreign key, because whether those keys
 * cascade is not written down anywhere in this repo — app/api/delete-account
 * /route.ts assumes they do, in a comment, and that assumption has never been
 * checked. Explicit deletes are correct either way: if the cascade exists they
 * match nothing, which costs one round trip and no rows.
 */

/** Every table with a `pack_id`, in the order they are cleaned up. */
export const PACK_CHILD_TABLES = [
  "card_progress",
  "exam_dates",
  "deepdives",
  "pack_members",
  "pack_invites",
] as const;

export type PackDeletion =
  /** `orphans` names the child tables that refused; the deletion still stands. */
  | { ok: true; removed: number; orphans: string[] }
  | { ok: false; reason: "unreadable" | "not_owner" | "failed" };

/**
 * Delete a pack and everything hanging off it.
 *
 * The pack row goes **first**, and the five child tables after it. That order
 * looks wrong — a failure halfway through leaves orphans — and the alternative
 * is worse: cleaning up first means a failure on the third table has already
 * thrown away the card progress for a pack the student still has, which is data
 * loss caused by an operation that then reports it failed. Once the pack row is
 * gone the child rows are unreachable from every screen in the app, so a
 * half-finished cleanup costs storage and nothing else.
 *
 * Ownership is checked twice: once here against `packs.user_id`, and again by
 * the delete itself, which is filtered on `user_id` as well as `id`. The route
 * checks a third time so it can answer 403 rather than 500. Deleting someone
 * else's pack is the one mistake in this file that cannot be walked back, so it
 * does not rest on a single `if`.
 *
 * @returns `removed` is the number of packs that stopped existing, which is 1,
 *   or 0 when the row went between the ownership read and the delete. Zero is
 *   reported as success here — unlike lib/pack-members.ts, where zero rows means
 *   the membership never existed and the student is about to be told a lie. Here
 *   the pack was verifiably theirs a moment ago and is verifiably gone now,
 *   which is what they asked for.
 */
export async function deletePack(
  db: SupabaseClient,
  packId: number,
  userId: string,
): Promise<PackDeletion> {
  const owner = await readPackOwner(db, packId);
  if (!owner.ok) return { ok: false, reason: "unreadable" };
  if (!owner.ownerId || !userId || owner.ownerId !== userId) {
    return { ok: false, reason: "not_owner" };
  }

  let removed: number;
  try {
    const { data, error } = await db
      .from("packs")
      .delete()
      .eq("id", packId)
      .eq("user_id", userId)
      .select("id");
    if (error) return { ok: false, reason: "failed" };
    removed = data?.length ?? 0;
  } catch {
    return { ok: false, reason: "failed" };
  }

  return { ok: true, removed, orphans: await deletePackChildren(db, [packId]) };
}

/**
 * Every pack one account owns.
 *
 * Paged, because PostgREST caps a select at 1000 rows and says nothing about
 * the rest — and the caller of this is account deletion, where a silently
 * truncated list means the 1001st pack's children are never cleaned up and
 * nobody ever finds out.
 *
 * @returns `ok` false when a page failed, in which case `ids` is a prefix. An
 *   account deletion must refuse before its first mutation in that case: once
 *   the account and its pack rows are gone, there is no second attempt that can
 *   discover the unread packs' children. The prefix remains useful to callers
 *   that can retry or report how far their read got.
 */
export async function readOwnedPackIds(
  db: SupabaseClient,
  userId: string,
): Promise<{ ok: boolean; ids: number[] }> {
  try {
    const { rows, complete } = await fetchAllRows<{ id?: unknown }>(
      () => db.from("packs").select("id").eq("user_id", userId), "id",
    );
    return {
      ok: complete,
      ids: rows.map((r) => r.id).filter((v): v is number => typeof v === "number"),
    };
  } catch {
    return { ok: false, ids: [] };
  }
}

/**
 * The five child tables, for one pack or for all of an account's packs.
 *
 * Best-effort on purpose, and only reachable once the pack rows themselves are
 * gone. A failure here is logged and does not fail the deletion: the student
 * asked for the pack to go, the pack has gone, and telling them it didn't work
 * would be false. What is left behind is rows nothing reads.
 *
 * These rows are not all the owner's. A classmate who accepted an invite has a
 * membership row and card progress on a pack that is not theirs, and neither is
 * reachable by "delete where user_id is the owner". app/api/delete-account
 * /route.ts used to assume a foreign key swept those up, in a comment, and that
 * assumption has never been checked — which is the other reason this exists.
 *
 * The one leftover that used to be visible is a deep dive — app/deepdive
 * /page.tsx lists every dive the user owns and looks the pack up for its title,
 * so an orphan rendered as an untitled article. That screen now skips dives
 * whose pack it can't find, which covers this and the pre-existing case of a
 * pack deleted straight from the database.
 *
 * @returns the tables that refused, named once each however many chunks of ids
 *   failed. Empty is clean.
 */
export async function deletePackChildren(
  db: SupabaseClient,
  packIds: readonly number[],
): Promise<string[]> {
  // The loop below already issues nothing for an empty list. This says so out
  // loud because the cost of a rewrite losing it is an unfiltered `in.()`, whose
  // behaviour is not worth finding out, on five tables belonging to every
  // account in the app.
  if (packIds.length === 0) return [];

  const failed = new Set<string>();
  // `chunkIds` because an `in.()` list lands in the request URL and this one is
  // as long as the account is old. It used to be a copy of the rule and a copy
  // of the number, kept here and in the reminder cron and nowhere near the two
  // reads that needed it most. The shared cap is sized for UUIDs, so it is
  // generous for a bigint pack id — the cost of that is one more DELETE per two
  // hundred packs, which is not a cost.
  for (const table of PACK_CHILD_TABLES) {
    for (const chunk of chunkIds(packIds)) {
      try {
        const { error } = await db.from(table).delete().in("pack_id", chunk);
        if (error) failed.add(table);
      } catch {
        failed.add(table);
      }
    }
  }
  return [...failed];
}
