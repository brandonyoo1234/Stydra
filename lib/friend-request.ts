/**
 * Which of the three things "Add friend" should actually do.
 *
 * The button only ever did one: insert a pending row. That is right exactly
 * when no row exists for the pair — and app/friends/page.tsx only knows what
 * was true when it last loaded. Nothing on that page subscribes, so a request
 * that arrives while the tab is open is invisible to it: the Add button stays
 * live, and pressing it writes the mirror of a request already waiting.
 *
 * Both people then hold a pending sent and a pending received for the same
 * pair. Accepting one leaves the other pending forever, and each list shows a
 * stranger they have already accepted — which is, word for word, the outcome
 * the single-flight docblock on that page says a double-click used to cause.
 * Single-flight closed the double-click; it cannot close this one, because the
 * two presses are on two different devices.
 *
 * So the press is planned against what the server says now rather than against
 * what the screen remembers: a row already there is never doubled, and a
 * request from the other side is answered — answering it is what pressing Add
 * on somebody who has already asked you plainly means, and it is the only
 * outcome that reaches "friends" in one press instead of leaving two rows for
 * two people to sort out.
 *
 * Pure, and separate from the page, so the rules can be checked without a
 * database or a browser: see tests/friend-request.test.ts.
 */
import { strongestPairRow, type PairRow } from "./friend-pairs";

/** The four columns app/friends/page.tsx reads off the `friends` table. */
export type FriendRow = {
  id: number;
  user_id: string;
  friend_id: string;
  status: string;
};

export type FriendRequestPlan =
  /** No row for this pair: insert the request. */
  | { kind: "send" }
  /** They asked first and are still waiting: answer that row instead. */
  | { kind: "accept"; rowId: number }
  /** Already friends, or already asked. The button has nothing left to do. */
  | { kind: "nothing" };

/** Is this row about these two people, in either direction? */
const isPair = (row: FriendRow, me: string, them: string) =>
  (row.user_id === me && row.friend_id === them) ||
  (row.user_id === them && row.friend_id === me);

/**
 * @param me    the signed-in student
 * @param them  whoever they pressed Add on
 * @param rows  every `friends` row the read came back with — filtered here
 *              rather than trusted, so a query that widens can't make the plan
 *              wrong, only slower.
 */
export function planFriendRequest(me: string, them: string, rows: FriendRow[]): FriendRequestPlan {
  // Nobody friends themselves, and the search results exclude the signed-in
  // account — but a self-row would read as inbound and outbound at once, so
  // rule it out here rather than leave the rest of this depending on it.
  if (!me || !them || me === them) return { kind: "nothing" };

  const pair = rows.filter((row) => isPair(row, me, them));
  if (pair.length === 0) return { kind: "send" };

  // Their request, still waiting. If the pair somehow already has one in each
  // direction — a duplicate from before this existed — this is also the repair:
  // accepting the inbound one turns the pair into friends, and the outbound row
  // stops mattering to either screen.
  const inbound = pair
    .filter((row) => row.friend_id === me && row.status === "pending")
    .sort((a, b) => a.id - b.id)[0];
  if (inbound) return { kind: "accept", rowId: inbound.id };

  // Anything else — already accepted, already sent, or a status this build
  // doesn't know — means there is a row, and a second one is never the answer.
  return { kind: "nothing" };
}

/** One line of the friends list, as app/friends/page.tsx keeps it. */
export type FriendListing = PairRow;

/** What a search result may put beside the name it found. */
export type SearchRowControl =
  /** Nobody read the friends table, so there is nothing here to say. */
  | { kind: "unknown" }
  /** They asked first and are still waiting: the answer is one press. */
  | { kind: "accept"; rowId: number }
  /** A row exists — already friends, or already asked. */
  | { kind: "status"; status: string }
  /** No row: this request is the student's to send. */
  | { kind: "add" };

/**
 * What the search results may say about one of the people they found.
 *
 * The page holds its friends as `Friend[] | null`, where null means the read of
 * the `friends` table never landed — a denied policy, a dropped connection, a
 * page of rows that came back short. Both empty states on the other two tabs
 * already ask which of the two they are looking at. This decision did not: it
 * read the list as `friends ?? []`, and an empty list is a complete answer
 * about every stranger in it.
 *
 * So over a failed read every search result came back a stranger. "Add friend"
 * sat beside a friend of six months, which is a screen stating the one thing it
 * had just failed to find out; and beside somebody whose request was sitting
 * unanswered it replaced the Accept that would have answered them — the request
 * being invisible on the other two tabs for the same reason. The list is the
 * only thing that knows, and when it is null it does not.
 *
 * `unknown` is why this is a plan rather than a boolean: the page draws no
 * control at all for it, leaving the failure banner and its Retry to be the
 * whole of what the screen says about a pair it cannot describe.
 *
 * @param friends  the page's list, or null if no read of it has succeeded
 * @param userId   the person on the row being drawn
 */
export function planSearchRow(friends: FriendListing[] | null, userId: string): SearchRowControl {
  if (friends === null) return { kind: "unknown" };

  // Not `friends.find(...)`. A pair can own more than one row — see
  // lib/friend-pairs.ts — and the list is ordered by row id, so `find` drew this
  // control off the oldest of them: the row that says least about where the pair
  // got to, while the tabs beside this one describe the pair from all of them.
  const existing = strongestPairRow(friends, userId);
  if (!existing) return { kind: "add" };

  // Their request, waiting. Saying "Pending" for this reads as "you asked, sit
  // tight" — the one thing it isn't, and the student searched this person on
  // purpose, so the answer belongs where they are looking.
  if (existing.status === "pending" && existing.direction === "received") {
    return { kind: "accept", rowId: existing.friend_row_id };
  }

  // Anything else is a row, and a row is something the page can name. The
  // status travels rather than the sentence: which words go on it is the
  // render's, so a language change redraws them.
  return { kind: "status", status: existing.status };
}
