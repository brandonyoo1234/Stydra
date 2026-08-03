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
