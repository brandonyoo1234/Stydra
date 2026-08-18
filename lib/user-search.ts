/**
 * Whether this browser is in a position to look somebody up.
 *
 * The username search on app/friends/page.tsx runs
 * `.neq("user_id", userId)` — "everyone but me" — where `userId` is the
 * page's own `string | null` state, null until the session read lands and null
 * forever if it doesn't. A PostgREST filter value is text on a URL, so a null
 * does not throw and does not stop anything: supabase-js writes
 * `user_id=neq.null`, PostgREST reads an unquoted `null` as SQL NULL, and
 * `user_id <> NULL` is NULL for every row in the table. The search comes back
 * 200 with an empty array — indistinguishable from a name nobody has.
 *
 * So the screen says "No one found with that username." about every student on
 * Stydra, while its own banner two inches above says the page failed to load.
 * Two contradictory claims at once, and the confident one is the lie: the
 * search cannot have found out anything about who exists, because the filter it
 * sent excluded everybody.
 *
 * This is the same rule lib/friendship.ts was written for, one file over —
 * "refusing to build a filter from a value that is not a user id" — and the
 * same rule as lib/uuid.ts, which exists because a shape check applied from
 * memory gets applied at some of the sites. Here it is applied before the
 * query is built rather than after it comes back, because after it comes back
 * there is nothing left to tell an empty answer from an empty question.
 *
 * Why /friends and not the screens beside it: this is the only page in the app
 * that keeps its controls on screen underneath its own failure banner. Every
 * other one — /profile included — replaces its whole body with the banner, so
 * there is nothing left to press with an identity that never resolved. On
 * /friends the banner sits above the tabs and the Find friends box stays live
 * and typeable, which is what makes an unresolved id reachable at all: read the
 * session, have it fail with an outage, ignore the banner, search a friend's
 * name.
 *
 * Pure, so the refusal can be checked without a database or a browser:
 * see tests/search-needs-a-signed-in-id.test.ts.
 */
import { searchTerm } from "@/lib/search-answer";
import { isUuid } from "@/lib/uuid";

export type UserSearchPlan =
  /** An empty box. Not a question, so there is nothing to refuse and nothing to say. */
  | { kind: "nothing" }
  /**
   * A question this browser cannot ask: it does not know who the student is,
   * and "everyone but me" needs a me. No `excludeUserId` field at all, so there
   * is nothing here for a caller to interpolate by accident.
   */
  | { kind: "unknown"; term: string }
  /** Ask for `term`, excluding this account. */
  | { kind: "search"; term: string; excludeUserId: string };

/**
 * @param userId  the page's own idea of who is signed in — `unknown`, because
 *                the whole point is that it may be null, and a parameter typed
 *                `string` is how the null got in.
 * @param typed   the text in the search box, exactly as the student left it
 */
export function planUserSearch(userId: unknown, typed: string): UserSearchPlan {
  // The same trim the answer is filed under, so a search and the query its
  // answer is checked against are arrived at the same way. See
  // lib/search-answer.ts.
  const term = searchTerm(typed);
  if (!term) return { kind: "nothing" };

  // Not `userId != null`. A filter value is text: a non-uuid reaches Postgres
  // as `22P02 invalid input syntax for type uuid`, which a caller reads as an
  // outage, and an id with a comma or a quote in it is syntax in the expression
  // around it. Case is not folded and whitespace is not stripped — Postgres
  // accepts either case, so an uppercase id is a real id and refusing it would
  // lock out a real student, while a padded one is a different string on the
  // URL and this is not the place to guess what was meant.
  if (!isUuid(userId)) return { kind: "unknown", term };

  return { kind: "search", term, excludeUserId: userId };
}
