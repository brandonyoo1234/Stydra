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
  // the free demo — there is no user id in them to delete by.
  anon_try_usage: "belongs to a visitor with no account",
  // Deliberate, and documented in db/feedback.sql: the row's `user_id` is set
  // to null rather than deleted, so a bug report survives the account that
  // sent it without naming who sent it.
  feedback: "user_id is nulled by the foreign key, the report stays",
};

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
