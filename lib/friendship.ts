/**
 * The rows that name you in `friends` — reading them, and writing the one
 * kind of row this app creates.
 *
 * A friendship is one row naming two people, and either of them may have sent
 * it, so "my friendships" is `user_id = me OR friend_id = me`. PostgREST spells
 * that as an `or()` expression, and an `or()` expression is *text*: the commas
 * separating its terms are syntax, not data. app/friends/page.tsx already says
 * this in as many words, about the read two functions along from the one that
 * didn't do it — "a value handed to the client is a value, where a value pasted
 * into a filter string is syntax."
 *
 * Four places built that filter and two of them checked the id's shape first,
 * each with its own comment explaining why. The rule was written down three
 * times — here in spirit, in lib/uuid.ts, and in lib/subscription.ts, where a
 * subscription id is regex-checked for exactly this reason — and lived in none
 * of them, so it was applied from memory and two sites were built without it.
 *
 * The second rule is the one that bites without an attacker. Both reads of this
 * table were unpaged, so PostgREST capped them at 1000 rows and said nothing,
 * and neither was ordered, so *which* thousand came back was whatever the plan
 * reached for. On the account this app is marketed from — the one whose friend
 * list is a follower count — that is a friends screen missing people, pending
 * requests that are never answered because they are never shown, and a
 * leaderboard whose membership changes between two reloads.
 *
 * Both rules are here, and `readFriendships` is why they can't come apart: the
 * filter is applied inside it, on a query the caller hands over unfinished, so
 * there is no way to get the filter without the paging or the paging without
 * the shape check.
 *
 * The third rule arrived from the other direction. The policies on this table
 * were made in the Supabase dashboard and had never been read back; when they
 * were, the permissive one turned out to accept a row from anyone signed in who
 * was merely *on* it — so the publishable key that ships in the client bundle
 * was enough to add yourself to a stranger's friends list, and their
 * leaderboard. db/friends-owner.sql is what closes that, and `sendFriendRequest`
 * below is the same rule standing one layer up: it is the only place in the app
 * that puts a `user_id` into this table, and the only id it will put there is
 * the one its caller names as the sender.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows, type PagedQuery } from "@/lib/paged";
import { isUuid } from "@/lib/uuid";

/**
 * What a refused read reports.
 *
 * `{ message }` because that is the shape callers already log, and a value
 * rather than an `Error` because a module-level `Error` carries the stack of
 * whoever imported this file first, which points at nothing.
 */
export const NOT_A_USER_ID = {
  message: "friends: refusing to build a filter from a value that is not a user id",
} as const;

/**
 * The filter for "this row names me, whichever side I'm on" — or `null`.
 *
 * `null` and not a throw, and not an empty string: an empty `or()` is a 400 from
 * PostgREST, and a filter that fails open on a table where every row names two
 * people would hand back somebody else's friendships. A caller has to decide
 * what to do with the refusal, and both of the two that call this directly are
 * deletes, where "do nothing" is the only safe answer available.
 */
export function eitherSide(uid: unknown): string | null {
  if (!isUuid(uid)) return null;
  return `user_id.eq.${uid},friend_id.eq.${uid}`;
}

/**
 * A `friends` query that has been selected and narrowed but not yet filtered to
 * a person.
 *
 * Deliberately one method wide. Naming the whole PostgREST builder here would
 * pull its type through a second generic call, which lib/upsert.ts found out is
 * a compile error rather than a slow compile — and `or()` is the only thing this
 * file adds to a query before handing it to the pager.
 */
export type FriendQuery<T> = {
  or(filters: string): PagedQuery<T>;
};

/**
 * Every row of `friends` that names `uid`, on either side, all of them.
 *
 * `complete` is false when the id was refused, so the caller's existing "part of
 * this didn't arrive" branch covers that case too rather than needing a third
 * one. There is nothing else it could sensibly be: no rows were read, and
 * reporting an empty list as complete is how a friend list becomes an empty
 * friend list.
 *
 * Paged on `id`, the table's primary key, for the reason in lib/paged.ts: a page
 * key with ties leaves the ties free to reshuffle across the boundary, and a
 * boundary row that reshuffles is a friend read twice or not at all.
 */
export async function readFriendships<T>(
  build: () => FriendQuery<T>,
  uid: string,
): Promise<{ rows: T[]; complete: boolean; error: unknown }> {
  const filter = eitherSide(uid);
  if (!filter) return { rows: [], complete: false, error: NOT_A_USER_ID };
  return fetchAllRows<T>(() => build().or(filter), "id");
}

/**
 * What a refused write reports.
 *
 * Same shape and the same reason as `NOT_A_USER_ID` above: callers log
 * `{ message }`, and a module-level `Error` would carry the stack of whoever
 * imported this file first.
 */
export const NOT_YOURS = {
  message: "friends: refusing to write a friendship the signed-in student is not the sender of",
} as const;

/**
 * Who a friend request is between. Not two positional strings.
 *
 * `user_id` is the sender and `friend_id` is the person asked, and the whole of
 * db/friends-owner.sql is about which of the two the writer is allowed to be.
 * Written out at the call site the pair sat side by side as ids of the same
 * type, so transposing them was a silent edit that produced a request *from*
 * the person the student was looking at. Named, it is a compile error.
 */
export type FriendRequest = {
  /** The student pressing the button. Lands in `user_id`. */
  sender: string;
  /** The person being asked. Lands in `friend_id`. */
  recipient: string;
};

/**
 * Write the one row a friend request is, or refuse to.
 *
 * The only place in this app that puts a `user_id` into `friends` — see
 * tests/friends-owner.test.ts, which fails if a second one appears. Until
 * db/friends-owner.sql was written the database would take a `friends` row from
 * anyone signed in as long as they were *on* it, from either side, so the
 * publishable key in the client bundle was enough to make somebody your friend
 * without asking them. That file is what actually shuts that door; this
 * function is the half of it inside the app, so no code path we ship can
 * produce a row the new policy would refuse.
 *
 * Three refusals, none of them reachable from the button today and all three
 * cheaper than the row they prevent:
 *
 *   - a sender who isn't a user id, which is what a signed-out session looks
 *     like by the time it reaches a payload;
 *   - a recipient who isn't one, which the search results cannot produce but a
 *     future caller with a username in hand could; and
 *   - the two being the same person, which is a row that reads as a request
 *     sent *and* received on every screen that draws it, and which the only
 *     guard against it — `planFriendRequest` — cannot see when the read it
 *     plans from failed, because that path sends unconditionally on purpose.
 *
 * `{ error }` and not a throw, so the caller's existing "the write failed"
 * branch covers the refusal too and the button says so instead of going quiet.
 */
export async function sendFriendRequest(
  client: SupabaseClient,
  { sender, recipient }: FriendRequest,
): Promise<{ error: { message: string } | null }> {
  if (!isUuid(sender) || !isUuid(recipient) || sender === recipient) {
    return { error: NOT_YOURS };
  }
  const { error } = await client
    .from("friends")
    .insert({ user_id: sender, friend_id: recipient, status: "pending" });
  return { error };
}
