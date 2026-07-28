import type { SupabaseClient } from "@supabase/supabase-js";
import { readPackOwner } from "@/lib/pack-members";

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

  return { ok: true, removed, orphans: await deletePackChildren(db, packId) };
}

/**
 * The five child tables, best-effort.
 *
 * Best-effort on purpose, and only reachable once the pack itself is gone. A
 * failure here is logged and does not fail the deletion: the student asked for
 * the pack to go, the pack has gone, and telling them it didn't work would be
 * false. What is left behind is rows nothing reads.
 *
 * The one leftover that used to be visible is a deep dive — app/deepdive
 * /page.tsx lists every dive the user owns and looks the pack up for its title,
 * so an orphan rendered as an untitled article. That screen now skips dives
 * whose pack it can't find, which covers this and the pre-existing case of a
 * pack deleted straight from the database.
 *
 * @returns the tables that refused, for the caller to log. Empty is clean.
 */
export async function deletePackChildren(
  db: SupabaseClient,
  packId: number,
): Promise<string[]> {
  const failed: string[] = [];
  for (const table of PACK_CHILD_TABLES) {
    try {
      const { error } = await db.from(table).delete().eq("pack_id", packId);
      if (error) failed.push(table);
    } catch {
      failed.push(table);
    }
  }
  return failed;
}
