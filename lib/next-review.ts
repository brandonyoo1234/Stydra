import { dateFromKey, dayAfterKey, dayKey, localDateKey } from "./dates";
import { formatDate } from "./i18n/format";
import { bcp47, type Locale } from "./i18n/config";
import { studyableCards, type QueuePack } from "./review-queue";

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
  return soonest(rows, (row) => row.card_index, today);
}

/**
 * The same question asked across a whole library, for the signed-in home.
 *
 * `nextReview` is handed one pack's rows by a screen standing on that pack, so
 * `card_index` names a card. The home reads `card_progress` for every pack at
 * once, where card 0 of one deck and card 0 of the next are two cards — keyed
 * by index alone they would be counted as one, and the count would read low
 * for exactly the student with the most decks.
 *
 * And only rows the review screen would deal. A `card_progress` row outlives
 * the pack it was written for — lib/pack-delete.ts cleans the child tables
 * best-effort — and can point past the end of a deck that was edited shorter,
 * or at a card edited to nothing. `dueCardsByPack` in lib/review-queue.ts
 * drops all three before it counts anything due, and the home's heading is
 * drawn from that count. A stale overdue row that this kept would fold into
 * *today* (see above) and print "next review: today" under a heading that
 * has just said nothing is due, on the one screen that sets the next visit.
 * So the same three rules, through the same `studyableCards` the review
 * session is dealt from.
 */
export function nextReviewAcross(
  packs: readonly QueuePack[],
  rows: readonly { pack_id: number; card_index: number; next_review?: string | null }[],
  today: string,
): ScheduledReview | null {
  const dealt = new Map<number, Set<number>>();
  for (const pack of packs) {
    if (!dealt.has(pack.id)) dealt.set(pack.id, new Set(studyableCards(pack).map((c) => c.cardIndex)));
  }
  return soonest(
    rows.filter((row) => dealt.get(row.pack_id)?.has(row.card_index) ?? false),
    (row) => `${row.pack_id}:${row.card_index}`,
    today,
  );
}

/** The fold both of the above are: one day per card, then the earliest. */
function soonest<R extends { next_review?: string | null }, K>(
  rows: readonly R[],
  cardOf: (row: R) => K,
  today: string,
): ScheduledReview | null {
  const byCard = new Map<K, string>();
  for (const row of rows) {
    const stored = dayKey(row.next_review);
    // "" is a row with nothing readable in the column. A card that has never
    // been scheduled is not a card coming back on some unknown day, and
    // guessing one into the count is how a summary promises a review that
    // nothing will ever offer.
    if (stored === "") continue;
    const day = stored < today ? today : stored;
    const card = cardOf(row);
    const seen = byCard.get(card);
    if (seen === undefined || day < seen) byCard.set(card, day);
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
 * Today and tomorrow are said as words. After a first session most cards come
 * back one day out, so the finish panel and the same-day home both read "Next
 * review: Wed, Oct 21" on the 20th, and the student has to work out that the
 * date they are being handed is tomorrow. Every caller puts this after a colon
 * ("Next review: …"), so Intl's own lower-case word reads right in each
 * language. Any other day — two or more out, or a past day a caller passes
 * straight through — keeps the weekday and date, as before.
 *
 * Through `dateFromKey` and `dayAfterKey` rather than `new Date(day)`, which
 * parses a bare key as UTC midnight and prints as the day before for every
 * reader west of Greenwich — the whole class of bug lib/dates.ts exists to keep
 * out of here.
 *
 * Here rather than in the one component that used to hold it, because the day
 * is now named on two summaries — the pack overlay's and the daily review's —
 * and two spellings of the same date is how one of them starts printing
 * yesterday.
 *
 * `today` defaults to the reader's clock; every caller draws this only after
 * its client reads, so there is no server render for it to disagree with.
 */
export function reviewDayLabel(locale: Locale, day: string, today: string = localDateKey()): string {
  const key = dayKey(day);
  const offset = key === "" ? null : key === dayKey(today) ? 0 : key === dayAfterKey(today) ? 1 : null;
  if (offset !== null) {
    const word = relativeDay(locale, offset);
    if (word) return word;
  }
  const d = dateFromKey(day);
  return d ? formatDate(locale, d, { weekday: "short", month: "short", day: "numeric" }) : "";
}

// Sinhala's two words, for a runtime with no Sinhala. Desktop Chrome's ICU has
// no `si` (lib/i18n/format.ts documents the measurement), and
// `Intl.RelativeTimeFormat("si-LK")` there resolves quietly to English, which
// would print "tomorrow" inside a Sinhala sentence. Copied from what Node 24
// (ICU 78) prints for si-LK with `numeric: "auto"`; tests/next-review.test.ts
// holds them against that runtime's own Intl.
const SI_RELATIVE_DAY = ["අද", "හෙට"] as const;

const dayWords = new Map<Locale, Intl.RelativeTimeFormat | null>();

/**
 * "today" (0) or "tomorrow" (1) in the reader's language, or "" when this
 * runtime cannot say it in that language — the caller then prints the date,
 * never an English word in another language's sentence.
 */
function relativeDay(locale: Locale, offset: 0 | 1): string {
  let rtf = dayWords.get(locale);
  if (rtf === undefined) {
    try {
      const tag = bcp47(locale);
      rtf = Intl.RelativeTimeFormat.supportedLocalesOf([tag]).length > 0
        ? new Intl.RelativeTimeFormat(tag, { numeric: "auto" })
        : null;
    } catch {
      rtf = null;
    }
    dayWords.set(locale, rtf);
  }
  if (rtf) {
    try {
      return rtf.format(offset, "day");
    } catch {
      return "";
    }
  }
  return locale === "si" ? SI_RELATIVE_DAY[offset] : "";
}

/**
 * Forget which runtimes could name the day. For tests, which swap Intl's
 * answer underneath it; nothing in the app has a reason to call this.
 */
export function forgetDayWords(): void {
  dayWords.clear();
}
