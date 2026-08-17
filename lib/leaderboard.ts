/**
 * Who is on the board, and what they scored.
 *
 * Split out from the route so the arithmetic can be tested without a database.
 * The route's job is to be allowed to read the rows; this file's job is to turn
 * them into standings, and neither should need the other to be checked.
 */
import { cardCount, type CountedPack } from "@/lib/pack-counts";

/** A row of the `friends` table — the pair, in whichever order it was made. */
export type FriendRow = { user_id: string; friend_id: string };

/**
 * Only what the tally needs from a pack. Never the cards themselves — and now
 * that is true of the request as well as of this type. `CountedPack` is the two
 * columns the count can arrive in; see lib/pack-counts.ts for why there are two.
 */
export type PackRow = { user_id: string } & CountedPack;

/** One person's line on the board. Numbers only — no names, no content. */
export type Standing = { userId: string; cards: number; packs: number };

/**
 * Everyone on my board: me first, then each accepted friend, once.
 *
 * A friendship is one row and either person may have sent it, so my friend is
 * whichever side of the pair I'm not on. Deduped because two people can send
 * each other a request and both can be accepted, which would otherwise put the
 * same person on the board twice — with the same score, sorted next to
 * themselves, looking exactly like a rendering bug.
 */
export function boardIds(rows: readonly FriendRow[], me: string): string[] {
  const ids = new Set<string>();
  for (const row of rows) {
    const other = row.user_id === me ? row.friend_id : row.user_id;
    // A row naming neither of us isn't mine to read; a row naming me twice is
    // not a friendship. Both would put a stranger or a duplicate on the board.
    if (other && other !== me && (row.user_id === me || row.friend_id === me)) ids.add(other);
  }
  return [me, ...ids];
}

/**
 * Cards and packs per person, in the order they were asked for.
 *
 * Everyone asked for gets a line, including someone with nothing: leaving them
 * out would drop a friend off the board entirely rather than showing them at
 * the bottom, which reads as "they aren't your friend" instead of "they haven't
 * started yet".
 */
export function tally(ids: readonly string[], rows: readonly PackRow[]): Standing[] {
  const byUser = new Map<string, Standing>();
  for (const id of ids) byUser.set(id, { userId: id, cards: 0, packs: 0 });

  for (const row of rows) {
    const standing = byUser.get(row.user_id);
    // A pack belonging to someone who isn't on the board can only mean the
    // query matched more than it was asked for. Counting it would credit its
    // cards to nobody, or worse, to whoever sorts next to them.
    if (!standing) continue;
    standing.cards += cardCount(row);
    standing.packs += 1;
  }

  return ids.map((id) => byUser.get(id)!);
}

/**
 * The board in order, each line carrying the rank it has actually earned.
 *
 * A rank is a claim that one person is ahead of another, and two people on the
 * same score are ahead of nobody. The board used to number its rows: sort by
 * XP descending, then `rank = i + 1`. Sorting is stable, so rows on equal
 * scores kept the order they arrived in — and they arrive from `boardIds`,
 * which puts the reader first. So on every tie the reader was placed above the
 * friend they were level with: two people on the same number of cards, one
 * handed the silver medal and one the bronze, and it was never the friend who
 * got the silver. XP is `cards * 10`, so exact ties are ordinary rather than
 * freakish, and a group of friends who have all just signed up are all on zero
 * — which crowned whoever opened the page. That is the same "a competitive
 * feature that always says you're winning" the route was written to end; it
 * survived the move to the server in the last three lines of the page.
 *
 * So: standard competition ranking. Your rank is one more than the number of
 * people strictly ahead of you — 1, 2, 2, 4 — which is the definition rather
 * than an implementation of it, and is why the count below is written out
 * instead of being carried along in the loop.
 *
 * `tieKey` decides only the order equal scores are *listed* in, and exists so
 * that order is something the board knows about the people on it rather than
 * something it knows about who is holding the phone.
 *
 * A caller can hand over a key two people share — every row whose profile read
 * came back without a username has the same name — so the row itself is the
 * last resort. Falling back to the order they arrived in instead would be the
 * original bug, reached by a caller doing nothing obviously wrong, so it is
 * not left to the caller to avoid: whatever this is given, the answer does not
 * depend on the order it was given in.
 */
export function rankByScore<T extends object>(
  entries: readonly T[],
  score: (entry: T) => number,
  tieKey: (entry: T) => string,
): (T & { rank: number })[] {
  const compare = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);

  // Copied, because sorting the caller's array in place would reorder the list
  // it is still holding — and this one is React state.
  const ordered = [...entries].sort((a, b) => {
    const byScore = score(b) - score(a);
    if (byScore !== 0) return byScore;
    return compare(tieKey(a), tieKey(b)) || compare(JSON.stringify(a), JSON.stringify(b));
  });

  return ordered.map((entry) => ({
    ...entry,
    rank: 1 + ordered.filter((other) => score(other) > score(entry)).length,
  }));
}
