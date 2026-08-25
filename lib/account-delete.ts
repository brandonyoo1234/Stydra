import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Every table an account deletion has to reach.
 *
 * This list has been wrong twice. `deepdives` was missing, so full AI-written
 * articles outlived every account that had one. `pack_invites` was missing,
 * because it is keyed `created_by` and the loop only knew about `user_id`. Both
 * were found by reading the route, which is not a process.
 *
 * The list lives here so tests/account-delete.test.ts can compare it against
 * the tables the app actually names — in either direction. A table the app
 * writes and this list forgets is somebody's data left behind after they asked
 * for it to go. A table in this list that the app no longer has is a DELETE
 * that fails on every single deletion, logged as a cleanup failure, in the one
 * log that exists to record real ones: `podcast_usage` sat here for that
 * reason, a table replaced by `api_usage` and never removed from this array.
 */

/** Cleared by `user_id`, in one loop. */
export const USER_SCOPED_TABLES = [
  "packs",
  "profiles",
  "study_sessions",
  "card_progress",
  "exam_dates",
  "pack_members",
  "api_usage",
  // Deep dives are full AI-written articles tied to the user; they were
  // missing here, so they outlived every account that had one.
  "deepdives",
  // The funnel log. Most of its rows have no `user_id` at all — they were
  // written before there was an account, and they name a random visitor id and
  // nothing else — so this statement clears only the tail of rows written
  // after this person signed in. That tail is small and it is the only part
  // that points at them, which makes deleting it both cheap and the entire
  // job. The anonymous rows are not "kept about them"; there is nobody in them
  // to keep. See db/funnel-events.sql.
  "funnel_events",
] as const;

/**
 * Cleared too, but not by `user_id` — each needs its own statement, and each is
 * a table the loop above cannot reach. The value is the column, for the reader
 * and for the guard that checks the route still writes them out.
 */
export const OTHERWISE_SCOPED: Readonly<Record<string, string>> = {
  // An invite names its author, not its subject.
  pack_invites: "created_by",
  // A friendship names two people and only one of them is `user_id`. Deleting
  // by that column alone left every friend of a deleted account with a row
  // pointing at a user that no longer exists.
  friends: "user_id, friend_id",
};

/**
 * Tables a deletion deliberately leaves alone, and why. An entry here is a
 * decision; the guard's job is to make sure it stays a decision and not a
 * table somebody forgot.
 */
export const KEPT_TABLES: Readonly<Record<string, string>> = {
  // Its rows belong to a visitor with no account, which is the whole point of
  // the free demo. `claimed_by` is deliberately not a foreign key and is
  // deliberately not cleared here either: freed, the row would be claimed by —
  // and charged to — the next signup from the same NAT, and deleted, the IP
  // would get a fresh demo for the price of a delete. A uuid whose account no
  // longer exists identifies nobody. See db/anon-try.sql.
  anon_try_usage: "belongs to a visitor with no account; a claim outlives the account it fed",
  // Deliberate, and documented in db/feedback.sql: the row's `user_id` is set
  // to null rather than deleted, so a bug report survives the account that
  // sent it without naming who sent it. `user_id` is not the only column that
  // names them, though — see ANONYMISED below.
  feedback: "the report stays; the columns naming its author are cleared",
};

/**
 * Kept rows still have to stop naming the person, column by column.
 *
 * `feedback` is the case this exists for, and it was wrong in the one place it
 * mattered most. db/feedback.sql hangs the whole decision on `on delete set
 * null`: "deleting an account should anonymise a bug report, not destroy it".
 * The foreign key clears `user_id` and nothing else — and the row next to it
 * carries `email`, a plain `text` column with no constraint on it, holding the
 * address the student was signed in with.
 *
 * So the row that survived a deletion still named them, in the flow least able
 * to afford it: app/settings/page.tsx writes a `type: "deletion"` row from the
 * leaving-reason box seconds before it calls this route, so the last thing an
 * account did before being told it was gone was file its own email address next
 * to a free-text message it typed on the way out. Nothing in the app ever reads
 * that row again; it is read in the Supabase dashboard, where the anonymising
 * was supposed to have already happened.
 *
 * An UPDATE and not a DELETE, because the report itself is deliberately kept.
 * Service role, so the missing update policy in db/feedback.sql doesn't apply —
 * RLS is bypassed, which is the same reason the route can reach the row at all.
 *
 * `by` is the column that finds the rows and has to still point at the account,
 * so this runs *before* `auth.admin.deleteUser` nulls it. `clear` is every other
 * column on the row that names a person.
 */
export const ANONYMISED: Readonly<Record<string, { by: string; clear: readonly string[] }>> = {
  feedback: { by: "user_id", clear: ["email"] },
};

/**
 * Blank the naming columns on every kept table, for one account.
 *
 * Best-effort like the rest of the cleanup: a failure is named and the deletion
 * carries on, because an account that can still be logged into is worse than a
 * row that still has an address in it. It is named rather than swallowed for
 * the same reason every other step here is — nobody should have to discover
 * this later.
 *
 * `plan` defaults to ANONYMISED and is a parameter only so a test can hand it
 * more tables and more columns than this repo happens to have today. With one
 * entry holding one column, a loop that stopped after its first pass would look
 * exactly like a loop that ran to the end, and the guard meant to catch the
 * second column somebody adds next month would already be blind to it.
 *
 * @returns the tables that refused. Empty is clean.
 */
export async function anonymiseKept(
  db: SupabaseClient,
  userId: string,
  plan: Readonly<Record<string, { by: string; clear: readonly string[] }>> = ANONYMISED,
): Promise<string[]> {
  const failed: string[] = [];
  for (const [table, { by, clear }] of Object.entries(plan)) {
    const blanked = Object.fromEntries(clear.map((column) => [column, null] as const));
    try {
      const { error } = await db.from(table).update(blanked).eq(by, userId);
      if (error) failed.push(table);
    } catch {
      // A throw is a failure like any other, and the reason it has to be named
      // rather than swallowed is that it is the one failure that leaves no
      // trace anywhere else. A dropped connection here returns the same empty
      // array a clean run returns, the deletion goes on to succeed, and the
      // only record that the address was never blanked would be this line.
      failed.push(table);
    }
  }
  return failed;
}

/**
 * Is this table reached, one way or another, when an account is deleted?
 *
 * Being one of `PACK_CHILD_TABLES` deliberately does not count, and that is the
 * whole subtlety here. `deletePackChildren` is aimed by `pack_id`, at the ids
 * `readOwnedPackIds` returned — the packs this account *owns*. A student's
 * progress on a pack a friend shared with them, or a deep dive they generated
 * from it, carries their `user_id` and somebody else's `pack_id`, so the pack
 * sweep never sees it. Only the `user_id` loop does.
 *
 * Every table in `PACK_CHILD_TABLES` is therefore in one of the two lists above
 * as well, and this used to accept the pack sweep as sufficient — which meant
 * `deepdives` could be dropped from `USER_SCOPED_TABLES` again with every guard
 * still green.
 */
export function isCleanedUp(table: string): boolean {
  return (USER_SCOPED_TABLES as readonly string[]).includes(table) || table in OTHERWISE_SCOPED;
}
