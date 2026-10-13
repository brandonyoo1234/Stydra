import { scopedKey } from "@/lib/user-scope";

/**
 * Which badges this account has already been told about on this browser.
 *
 * The dashboard draws a badge lit from the moment its count is reached and,
 * before this, said nothing when that happened: the tile changed colour
 * somewhere along a row that is wider than a phone. This is what lets the
 * screen say "Badge unlocked" once, on the first whole read that finds it, and
 * never again. The streak milestone on the same screen is remembered the same
 * way (`claimMilestoneOnce` in lib/daily.ts).
 *
 * One key per account holding the ids seen, and three rules:
 *
 * - **The first call for an account says nothing.** With no stored list there
 *   is no telling a badge earned a minute ago from one earned last spring, so
 *   everything lit is written down and nothing is returned. An account that
 *   had nine badges before this shipped, or one opening a second browser, gets
 *   no burst of nine.
 * - **Keyed to the account** (`scopedKey`), so on a school computer the next
 *   student is neither told about somebody else's badge nor kept from hearing
 *   about their own.
 * - **Storage that refuses means no moment.** A badge that could not be
 *   written down would be announced again on every visit, so a read or a write
 *   that throws returns nothing.
 *
 * The caller must hand this the badges from a WHOLE read. A first call made on
 * a read that stopped short would write down a prefix, and the next whole read
 * would then announce the rest as new.
 */
export const BADGES_SEEN_KEY = "stydra-badges-seen";

function parse(raw: string): string[] | null {
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return null;
    return v.filter((x): x is string => typeof x === "string");
  } catch {
    return null;
  }
}

/**
 * The ids `claimNewBadges` would return for the same arguments, read and not
 * written down.
 *
 * The dashboard says the badge a beat after the row is drawn, and a line that
 * arrives a beat late pushes everything under the panel down by its own height
 * while a student is looking at it. This is what lets the row for that line be
 * kept from the first paint: the question is asked early, and only the answer
 * given at the beat is remembered. Nothing here may write, or a student who
 * leaves inside the beat has had a badge written down that was never said.
 */
export function unseenBadges(userId: string | null | undefined, unlockedIds: readonly string[]): string[] {
  const key = scopedKey(BADGES_SEEN_KEY, userId);
  if (!key) return [];
  try {
    const raw = localStorage.getItem(key);
    const seen = raw === null ? null : parse(raw);
    if (seen === null) return [];
    const known = new Set(seen);
    return [...new Set(unlockedIds)].filter((id) => !known.has(id));
  } catch {
    return [];
  }
}

/**
 * The ids in `unlockedIds` this account has not been told about yet, in the
 * order given, written down as seen before they are returned.
 */
export function claimNewBadges(userId: string | null | undefined, unlockedIds: readonly string[]): string[] {
  const key = scopedKey(BADGES_SEEN_KEY, userId);
  if (!key) return [];
  try {
    const raw = localStorage.getItem(key);
    // An unreadable value is treated as no list at all: started again in
    // silence, which costs one unannounced badge at worst and never a burst.
    const seen = raw === null ? null : parse(raw);
    if (seen === null) {
      localStorage.setItem(key, JSON.stringify([...new Set(unlockedIds)]));
      return [];
    }
    const fresh = unseenBadges(userId, unlockedIds);
    if (fresh.length === 0) return [];
    // Added to, never replaced: a badge is permanent, and a list rewritten
    // from one read would forget what an earlier one had already said.
    localStorage.setItem(key, JSON.stringify([...seen, ...fresh]));
    return fresh;
  } catch {
    return [];
  }
}
