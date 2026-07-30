/**
 * Reading the rows that name you in `friends`.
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
 */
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
