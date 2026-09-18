import { dateFromKey, dayKey } from "./dates";
import { formatDate } from "./i18n/format";
import type { Locale } from "./i18n/config";

/**
 * When the next batch of cards comes back, and how many of them there are.
 *
 * The schedule this reads is already written: every rating stores a
 * `next_review` through `gradeCard` (lib/spaced-repetition.ts), and three
 * screens read it to decide what is *due now* — `isDue` in lib/review-queue.ts.
 * Nothing anywhere read it forwards. A student finished a session and the app
 * said "spaced repetition will resurface them when they're due" without ever
 * naming the day, on a product whose one durable promise is that it remembers
 * for you. The day is the whole of the offer, and it was the one thing not
 * said out loud.
 *
 * It is a pure function over rows the pack screen already holds, so the
 * session summary costs no read to answer with.
 */
export type ScheduledReview = {
  /** Local YYYY-MM-DD key, never in the past — see the fold below. */
  day: string;
  /** Cards coming back that day. Distinct cards, not rows. */
  count: number;
};

/**
 * The soonest day this deck asks for, or null when nothing is scheduled.
 *
 * Two decisions worth stating:
 *
 * **Overdue folds into today.** A card scheduled for last Tuesday is not
 * coming back on last Tuesday; it is waiting now. Reporting the stored day
 * would print a date in the past under "next review", and counting it
 * separately would split one batch of waiting cards across several days that
 * have all already gone.
 *
 * **Cards, not rows.** `card_progress` has no unique key everywhere it runs —
 * that is the whole reason `progressForCard` exists — so a pack with a
 * duplicated row would otherwise claim more cards than the deck has. The
 * earliest reading of a card is the one kept, matching how the rest of the app
 * resolves a contested row: in the student's favour, the card comes back
 * sooner rather than later.
 *
 * `today` is passed in rather than read from a clock here so the caller keeps
 * the one `localDateKey()` its whole screen is drawn from.
 */
export function nextReview(
  rows: readonly { card_index: number; next_review?: string | null }[],
  today: string,
): ScheduledReview | null {
  const byCard = new Map<number, string>();
  for (const row of rows) {
    const stored = dayKey(row.next_review);
    // "" is a row with nothing readable in the column. A card that has never
    // been scheduled is not a card coming back on some unknown day, and
    // guessing one into the count is how a summary promises a review that
    // nothing will ever offer.
    if (stored === "") continue;
    const day = stored < today ? today : stored;
    const seen = byCard.get(row.card_index);
    if (seen === undefined || day < seen) byCard.set(row.card_index, day);
  }
  if (byCard.size === 0) return null;

  let day = "";
  for (const scheduled of byCard.values()) {
    if (day === "" || scheduled < day) day = scheduled;
  }
  let count = 0;
  for (const scheduled of byCard.values()) {
    if (scheduled === day) count++;
  }
  return { day, count };
}

/**
 * A YYYY-MM-DD key, printed in the reader's language.
 *
 * Through `dateFromKey` rather than `new Date(day)`, which parses a bare key
 * as UTC midnight and prints as the day before for every reader west of
 * Greenwich — the whole class of bug lib/dates.ts exists to keep out of here.
 *
 * Here rather than in the one component that used to hold it, because the day
 * is now named on two summaries — the pack overlay's and the daily review's —
 * and two spellings of the same date is how one of them starts printing
 * yesterday.
 */
export function reviewDayLabel(locale: Locale, day: string): string {
  const d = dateFromKey(day);
  return d ? formatDate(locale, d, { weekday: "short", month: "short", day: "numeric" }) : "";
}
