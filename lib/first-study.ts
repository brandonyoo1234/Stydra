import type { SupabaseClient } from "@supabase/supabase-js";
import { scopedKey } from "@/lib/user-scope";
import { track } from "@/lib/pixel-boot";

/**
 * "This account has now actually studied something" — the event that splits
 * the accounts that built a pack from the accounts that used one.
 *
 * `first_pack` next door says an account holds material of its own. It has
 * been the last thing the funnel could see for months, and it is not the
 * number the retention work is about: of the accounts that built a pack, most
 * built exactly one and never opened it again. "Built a pack" and "sat down
 * with it" are two different milestones and the log reported them as one, so
 * the drop-off between them had to be assembled by hand out of `packs` and
 * `study_sessions` every time anyone wanted to look.
 *
 * Like `first_pack` this is a denominator and not a conversion: it has no name
 * in `CAPI_EVENTS` and must never get one. An ad account told to optimise for
 * it would learn to buy the people cheapest to put in front of a free flashcard,
 * which is the audience this campaign already bought too much of.
 *
 * WHAT COUNTS AS THE FIRST STUDY
 *
 * A card rating. Not opening a pack, not scrolling it — pressing one of the
 * recall buttons, which is the first moment the student has done the thing the
 * product is for. Both screens that rate cards fire this: the pack's own study
 * session and the daily review.
 *
 * WHY THIS ONE COSTS A ROUND TRIP AND `first_pack` DOESN'T
 *
 * `trackFirstPack` guards on localStorage alone and accepts a duplicate row per
 * device, because the readout removes it for free — `distinct on (user_id)`
 * over rows that all mean the same thing. That trade does not hold here. The
 * first pack is by construction a thing that has just happened; a first *study*
 * is a thing that mostly happened before this code shipped, and a local-only
 * guard would have fired `first_study` for every student who has been studying
 * happily for a month, the first time they rated a card on a new deploy. The
 * readout cannot remove those, because they are indistinguishable from the real
 * ones: same event, same account, first row for that account.
 *
 * So the claim is checked against the database: "this rating is the only one
 * this account has ever stored", which is the literal statement the event
 * makes. Two rows of `card_progress`, `limit(2)`, and the answer is whether
 * exactly one came back. Not a `count: "exact"` head request, which is the
 * shape tests/achievements.test.ts bans over this very table — `card_progress`
 * has no unique index on (user_id, pack_id, card_index) outside
 * db/one-row-per-key.sql, so its row count is not a card count and a number
 * taken from it has already been wrong once. Two rows is the smallest read
 * that answers the question asked here, and the localStorage mark means it is
 * asked once per account per device rather than once per rating.
 *
 * The `created` gate in front of it is what keeps even that off the hot path: a
 * rating that UPDATEs an existing row cannot possibly be the account's first, so
 * the count is never issued for a student who already has progress on this
 * device. In practice the query runs on the very first rating and never again.
 *
 * Fails soft in one direction only, unlike `trackFirstPack`: an error, a
 * refused read, or anything other than exactly one row sends nothing. That
 * covers the duplicate-row race too — two writers that both insert the same
 * first card read back as two rows and the event is skipped. A missing row
 * here is a gap in a denominator; a wrong one is a retention number that says
 * students are starting to study when they are not.
 */

/** Where the "we've already asked about this account" mark lives. */
export const FIRST_STUDY_KEY = "stydra-first-study";

/**
 * Fire `first_study` for this account if this rating is its first ever.
 *
 * `created` comes from `saveCardRating` and says whether a `card_progress` row
 * was inserted rather than updated. Fire-and-forget: nothing on the rating path
 * awaits this, and it never rejects.
 */
export async function trackFirstStudy(
  supabase: SupabaseClient,
  userId: string | null | undefined,
  created: boolean,
): Promise<void> {
  // A rating that replaced a row is not a first anything.
  if (!created || !userId) return;
  const key = scopedKey(FIRST_STUDY_KEY, userId);
  if (!key) return;

  // The mark goes down before the request, not after it. Two cards rated
  // inside one round trip would otherwise both find the key absent, both count
  // 1 — the second insert not yet committed — and both fire. A browser that
  // refuses storage throws here and is let through: it then asks per rating,
  // which is a wasted `head` count and never a duplicate row, because the
  // count only reads 1 once.
  try {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, "1");
  } catch {
    /* private mode — the mark is an optimisation, the count is the contract */
  }

  try {
    // Two rows is the whole question: one means this rating is the only thing
    // the account has ever stored, and anything else — two cards, or two rows
    // of one card from a lost insert race — means it isn't the first.
    // The column is the one being filtered on deliberately. Nothing here is
    // about a particular card, and tests/duplicate-progress-order.test.ts
    // builds its corpus of duplicate-row cases from every `card_progress`
    // select that names `card_index` — the reads that have to pick one of a
    // card's copies. This one picks no card, so naming one would file an
    // existence probe among the reads of a card's history.
    const { data, error } = await supabase
      .from("card_progress")
      .select("user_id")
      .eq("user_id", userId)
      .limit(2);
    // A read we don't trust is not a first study. Saying nothing is the whole
    // failure mode of this file.
    if (error || data?.length !== 1) return;
    track("first_study", { userId });
  } catch {
    /* the log loses a row; the student loses nothing */
  }
}
