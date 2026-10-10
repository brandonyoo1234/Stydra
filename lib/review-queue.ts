import { dateFromKey, dayKey } from "@/lib/dates";
import { coerceStoredCards } from "@/lib/pack-shape";
import { getDaysUntilExam, gradeCard, type Ease } from "@/lib/spaced-repetition";

/**
 * How many never-seen cards one daily review will introduce.
 *
 * There has to be a cap. Without one, a student who uploads a 300-card pack
 * opens the daily review to a 300-card session, and the number on the button is
 * a reason not to press it. Twenty is roughly ten minutes at the pace the home
 * screen quotes, and it is the ceiling per session rather than per day — finish
 * the twenty, come back, and the next twenty are there.
 */
export const NEW_CARDS_PER_SESSION = 20;

/** A pack row as any screen reads it. `flashcards` is jsonb and unvalidated. */
export type QueuePack = { id: number; title: string; flashcards?: unknown };

/**
 * Whether there is anything to ask about this card — the app's one answer, and
 * the line every screen that offers a card to be studied stands on.
 *
 * `coerceStoredCards` fills a side the student cleared with `""` and keeps the
 * slot, because `card_progress` rows address a card by index and closing the
 * gap would re-point a whole history by one. So a half-card is a real thing a
 * deck can hold, and every list in this module already dropped it — the daily
 * review, the due list, the weak spots and the unseen count each wrote the
 * check out again, four copies of one rule and none of them named. The fifth
 * place that needed it never got one; see the pack screen's card grid.
 *
 * Named and exported so a screen can ask the same question the schedule
 * answers, rather than a similar one.
 */
export function isStudyable(card: { question: string; answer: string }): boolean {
  return !!card.question && !!card.answer;
}

/** A `card_progress` row. Only the columns the queue actually decides on. */
export type QueueProgress = {
  pack_id: number;
  card_index: number;
  review_count?: number | null;
  next_review?: string | null;
  /** null for a card with no readable rating — see `toEase`. */
  ease?: Ease | null;
};

/**
 * A card offered in a review session.
 *
 * `isNew` is the card's *storage* state, not its difficulty: true means there
 * is no `card_progress` row for it yet, so the rating has to be inserted rather
 * than updated. It cannot be inferred from `reviewCount === 0` — since the
 * scheduler started resetting the count on a lapse, 0 also means "has a row,
 * just got it wrong". Reading it as new would insert a duplicate row; reading a
 * genuinely new card as old updates nothing and loses the rating.
 */
export type QueuedCard = {
  packId: number;
  packTitle: string;
  cardIndex: number;
  question: string;
  answer: string;
  reviewCount: number;
  isNew: boolean;
  /**
   * The row's `next_review` when the queue was built, or null for a card with
   * no row. `gradeQueuedCard` hands it to `gradeCard` as `currentDue`, which is
   * what holds a success on a card that is not due yet — /weak-spots deals
   * exactly those. Optional only so a hand-written card (the dev preview on
   * /review) need not spell it; absent reads as null, which is what every
   * screen did before it was carried.
   */
  nextReview?: string | null;
};

/**
 * Grade a card from a review session: `gradeCard` with the card's own due date.
 *
 * The pack screen always passed `currentDue`; the session did not, and the
 * session is what runs /weak-spots, whose cards were last rated Hard and are
 * usually due tomorrow. Without the date an Easy ten minutes after a Hard
 * climbed a rung and went three days out — the re-read the third rule in
 * `gradeCard` exists to hold. For /review nothing changes: its due cards are
 * due today or earlier and its new cards have no date, and `gradeCard` only
 * holds a date later than today.
 */
export function gradeQueuedCard(card: QueuedCard, ease: Ease, now: Date, examDate: string | null) {
  return gradeCard(ease, card.reviewCount, now, examDate, card.nextReview ?? null);
}

/**
 * Is a card due on `today`, a local YYYY-MM-DD key?
 *
 * Three screens ask this: the daily review builds its queue from it, the
 * dashboard puts it on every pack's badge, and the pack screen puts it on its
 * own "due for review" button. All three had their own copy of `next_review &&
 * next_review <= today`, which is two chances for the badge and the session it
 * opens to disagree — and, before dayKey, three copies of the same silent
 * failure if the column ever answers with a timestamp.
 *
 * No date is not due. A row with no readable `next_review` has never been
 * scheduled, and guessing it into today's session would put a card in front of
 * a student on the strength of a value we couldn't read.
 */
export function isDue(nextReview: string | null | undefined, today: string): boolean {
  const due = dayKey(nextReview);
  return due !== "" && due <= today;
}

/** Fisher-Yates, in place. `random` is injectable so a test can pin the order. */
function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** The columns a duplicate is decided on. Both optional: each screen selects
 *  the ones its own question needs, and most select only some of them. */
type ProgressColumns = { review_count?: number | null; next_review?: string | null };

/**
 * `order by <col> asc`, as a comparison and never a subtraction — two absent
 * values subtracted are NaN, and NaN sorts nothing. `nullsLast` is the SQL
 * clause of the same name: the migration below puts an absent date at the end
 * and an absent count at the front, and those are opposite ends on purpose.
 */
function ascending(
  a: string | number | undefined,
  b: string | number | undefined,
  nullsLast: boolean
): number {
  const absent = nullsLast ? 1 : -1;
  if (a === undefined) return b === undefined ? 0 : absent;
  if (b === undefined) return -absent;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The day a row brings the card back on, or nothing when it has none we can read. */
function dueDay(row: ProgressColumns): string | undefined {
  const day = dayKey(row.next_review);
  return day === "" ? undefined : day;
}

/** The progress a row claims, or nothing when it claims none. */
function claimedProgress(row: ProgressColumns): number | undefined {
  return typeof row.review_count === "number" && Number.isFinite(row.review_count)
    ? row.review_count
    : undefined;
}

/**
 * Which of two rows for the same card is the one to answer with. Negative: `a`.
 *
 * This is db/one-row-per-key.sql's own order, ported: `next_review asc nulls
 * last, review_count asc nulls first`. Keep the row that brings the card back
 * soonest, and among equal dates the one claiming the least progress. The
 * migration says why, and its reason is about the student rather than about
 * rows: showing a card a few days early costs a few seconds, showing it late is
 * the thing spaced repetition exists to prevent, so the error is taken in the
 * recoverable direction. Answering with any other row also means every screen
 * is quoting a row the database is about to delete, and the counts jump on the
 * day somebody runs the file.
 *
 * The migration's last resort is `ctid`, the row's physical position, and that
 * is the one part this side must not copy. `ctid` is in no select list, it is
 * not stable — an UPDATE writes the new tuple at the end of the heap — and
 * "whichever came back first" is not a fact about the card. The rows' own
 * contents stand in for it, so the answer is the same however they arrive.
 */
export function compareProgressRows<T extends ProgressColumns>(a: T, b: T): number {
  const bySoonest = ascending(dueDay(a), dueDay(b), true);
  if (bySoonest !== 0) return bySoonest;
  const byLeastProgress = ascending(claimedProgress(a), claimedProgress(b), false);
  if (byLeastProgress !== 0) return byLeastProgress;
  return ascending(rowText(a), rowText(b), true);
}

/**
 * A row's contents as one string, for the last tiebreak. `JSON.stringify`
 * writes NaN and null alike, so two rows differing only there tied and the
 * read order picked between them; the replacer spells the number out.
 */
function rowText(row: ProgressColumns): string {
  return JSON.stringify(row, (_key, v: unknown) =>
    typeof v === "number" && !Number.isFinite(v) ? `#${String(v)}` : v);
}

/**
 * The one row that answers for a card, out of rows that may hold several.
 *
 * The pack screen holds one pack's rows and asks this three times: for the
 * rating printed under a card, for the history a filtered study session
 * carries, and for the `review_count` the next interval is graded from. All
 * three used to take `.find`, which is the first row of a read that has no
 * ORDER BY on it.
 */
export function progressForCard<T extends ProgressColumns & { card_index: number }>(
  rows: readonly T[],
  cardIndex: number
): T | undefined {
  let best: T | undefined;
  for (const row of rows) {
    if (row.card_index !== cardIndex) continue;
    if (!best || compareProgressRows(row, best) < 0) best = row;
  }
  return best;
}

/**
 * `card_progress` rows with at most one per card.
 *
 * That table stores one row per (user, pack, card) by convention first and by
 * index second — `db/one-row-per-key.sql` gives exam dates and study-session
 * days a unique index, and this one, the table written on every single rating,
 * has been covered by the same file since this change. The file has since been
 * run, which stops a *new* duplicate being made where it was run. Anywhere that
 * migration has not reached, two tabs racing on the same card can leave two rows,
 * and every reader that walks rows rather than cards turns that into a second
 * copy of one card: the same question twice in a session, a badge reading "4
 * due" over three cards.
 *
 * Which copy wins is `compareProgressRows` — the order the migration collapses
 * them in — and not the order they arrived in. Arrival order is not a fact
 * about the card and it is not even one order: the pack screen reads this table
 * with no ORDER BY at all, so its rows come back however the heap holds them
 * and an UPDATE moves a row to the end of it, while the five paged reads order
 * by `id` and so answer with the copy written first, which is the stale one.
 * A card whose copies disagreed therefore carried a different `review_count`
 * into the scheduler on each load — and that count is what the next interval is
 * graded from — while the pack screen printed the rating off one copy and
 * counted the same card off another.
 *
 * `saveCardRating` updates by (user, pack, card), so an UPDATE matches every
 * copy and they agree again from the next rating on. That is not a reason for
 * the choice to be arbitrary in the meantime: the copies only converge if the
 * card comes back up to be rated, and it is this answer that decides how soon.
 *
 * Filter before de-duplicating, never after: "is this card due" is a question
 * about the card, and dropping a copy first can drop the copy that answered yes.
 * Under the order above the two agree — the soonest date is the one that
 * answers yes if any does — but the rule stands for the callers that narrow on
 * something else.
 */
export function oneRowPerCard<T extends { pack_id: number; card_index: number } & ProgressColumns>(
  rows: readonly T[]
): T[] {
  const byCard = new Map<string, T>();
  for (const row of rows) {
    const key = `${row.pack_id}:${row.card_index}`;
    const held = byCard.get(key);
    // set() on a key the map already holds keeps its position, so the list
    // still comes back in the order the cards were first seen in.
    if (!held || compareProgressRows(row, held) < 0) byCard.set(key, row);
  }
  return [...byCard.values()];
}

/** The packs a queue is built from, by id, with their cards readable. */
function packIndex(packs: readonly QueuePack[]) {
  // Insertion order is the caller's pack order, and the map also collapses a
  // pack id that somehow appeared twice.
  const byId = new Map<number, { title: string; cards: ReturnType<typeof coerceStoredCards> }>();
  for (const pack of packs) {
    if (!byId.has(pack.id)) {
      byId.set(pack.id, { title: pack.title, cards: coerceStoredCards(pack.flashcards) });
    }
  }
  return byId;
}

/**
 * The cards a set of `card_progress` rows actually points at.
 *
 * Every "how many cards are X" in this app used to be `progress.filter(...)
 * .length`, and a progress row is not a card. It is a card twice over when the
 * table holds two of them; it is no card at all when it points past the end of
 * a deck, or at a card whose question has since been edited to nothing, or at a
 * pack that was deleted and left this row behind — lib/pack-delete.ts cleans up
 * the child tables best-effort and says so, on the understanding that what is
 * left is rows nothing reads. Three screens read them.
 *
 * So: one entry per card, the card has to still be in the deck, and it has to
 * have both sides to ask with. Packs come back in the caller's own pack order
 * rather than in whatever order the rows arrived in, and each pack's cards in
 * deck order — which is the order the pack screen has always shown them in.
 *
 * Callers pass rows they have already narrowed — due today, rated hard — and
 * every one of them gets the same three rules applied afterwards.
 */
function cardsForRows(
  packs: readonly QueuePack[],
  rows: readonly QueueProgress[]
): Map<number, QueuedCard[]> {
  const byId = packIndex(packs);
  const out = new Map<number, QueuedCard[]>();
  for (const row of oneRowPerCard(rows)) {
    const pack = byId.get(row.pack_id);
    const card = pack?.cards[row.card_index];
    if (!pack || !card || !isStudyable(card)) continue;
    let cards = out.get(row.pack_id);
    if (!cards) {
      cards = [];
      out.set(row.pack_id, cards);
    }
    cards.push({
      packId: row.pack_id,
      packTitle: pack.title,
      cardIndex: row.card_index,
      question: card.question,
      answer: card.answer,
      reviewCount: row.review_count ?? 0,
      isNew: false,
      nextReview: dayKey(row.next_review) || null,
    });
  }
  const ordered = new Map<number, QueuedCard[]>();
  for (const packId of byId.keys()) {
    const cards = out.get(packId);
    if (cards) ordered.set(packId, cards.sort((a, b) => a.cardIndex - b.cardIndex));
  }
  return ordered;
}

/** Every card of a by-pack map, in pack order and then in deck order. */
export function flattenCards(byPack: Map<number, QueuedCard[]>): QueuedCard[] {
  return [...byPack.values()].flat();
}

/**
 * What "due today" means, for every screen that says it.
 *
 * Three of them ask, and each used to answer for itself. The dashboard badge
 * counted progress rows. The pack screen took `.find` over the rows for a card
 * index, which reads the first row and misses a second one that is the due one.
 * The daily review skipped blanks and cards past the end of the deck, and was
 * therefore the only one of the three telling the truth — while being the
 * screen the other two are supposed to be advertising.
 *
 * A card is due here when a row says its date has come and `cardsForRows` can
 * still find it. That makes the badge a promise the session keeps.
 */
export function dueCardsByPack(
  packs: readonly QueuePack[],
  progress: readonly QueueProgress[],
  today: string
): Map<number, QueuedCard[]> {
  return cardsForRows(packs, progress.filter((r) => isDue(r.next_review, today)));
}

/**
 * The cards an account has given one particular rating.
 *
 * "hard" is the Mistake Journal — the dashboard puts the count on a button and
 * /weak-spots opens the list, and those two used to be counted differently
 * enough that the button could promise weak spots to a page that then said
 * "you crushed them all". "easy" is the Mastered stat and the two achievements
 * hanging off it, which a duplicate row could unlock a card early.
 *
 * The rating is whatever was last written for that card, so a card appears
 * under exactly one of the three.
 */
export function ratedCardsByPack(
  packs: readonly QueuePack[],
  progress: readonly QueueProgress[],
  ease: Ease
): Map<number, QueuedCard[]> {
  return cardsForRows(packs, progress.filter((r) => r.ease === ease));
}

/**
 * The same question asked by the one screen that only ever holds one pack.
 *
 * The pack screen reads `card_progress` already filtered to its own pack, so
 * its rows carry no `pack_id` to group on; it is supplied here rather than
 * selected there, so the column exists for exactly as long as this call.
 */
export function dueCards(
  pack: QueuePack,
  progress: readonly Omit<QueueProgress, "pack_id">[],
  today: string
): QueuedCard[] {
  return dueCardsByPack([pack], scopeTo(pack, progress), today).get(pack.id) ?? [];
}

/**
 * How much today actually asked of the student — which is what a daily goal is.
 *
 * `buildReviewQueue` answers a different question: what a session will offer,
 * which is everything due plus a run of cards nobody has seen yet. That is the
 * right number for the button, because the button has to match the session it
 * opens. It is the wrong number for a goal, and wrong in a way that never comes
 * out: the new cards are capped per session rather than per day, so clearing
 * twenty of them leaves twenty more standing in the count, and the target grows
 * by as much as the student got through. Sixty unseen cards read 0 of 20, then
 * 20 of 40, then 40 of 60 — the same twenty offered each time, the ring stuck at
 * half, and `dailyGoal` treating "nothing left" as the day being done meant a
 * single unopened card anywhere in the library kept the day open. The
 * celebration was unreachable for exactly as long as it takes to work through a
 * big pack, which is the stretch it exists to get students through.
 *
 * What is *scheduled* is a fixed set that only gets smaller as it is answered.
 * Clear it and the day is done. The unseen cards a session offers on top are
 * more study than was asked for, so they raise what the student is credited
 * with rather than the bar they are held to.
 */
export function scheduledToday(
  packs: readonly QueuePack[],
  progress: readonly QueueProgress[],
  today: string
): number {
  return flattenCards(dueCardsByPack(packs, progress, today)).length;
}

/**
 * Every card of a pack there is something to ask about, in deck order.
 *
 * `coerceStoredCards` keeps a card that lost a side in its slot on purpose —
 * `card_progress` rows address a card by index, and closing the gap would
 * re-point a student's whole history by one. Nothing else in the app offers
 * one of those to be studied: the daily review, the weak spots and the due
 * list all skip a card missing a side. The pack screen's own Study and Recall
 * dealt the raw array, so a card edited to nothing came up blank with three
 * rating buttons under it, was written into the schedule as if it had been
 * answered, and was counted in "you reviewed all N cards".
 *
 * Pairs rather than cards, because the session's own index is its position in
 * this list and the schedule is written against `cardIndex`.
 */
export function studyableCards(pack: QueuePack): { question: string; answer: string; cardIndex: number }[] {
  const out: { question: string; answer: string; cardIndex: number }[] = [];
  coerceStoredCards(pack.flashcards).forEach((card, cardIndex) => {
    if (!isStudyable(card)) return;
    out.push({ question: card.question, answer: card.answer, cardIndex });
  });
  return out;
}

/**
 * The cards of a pack that have never been studied.
 *
 * The counterpart of `ratedCards`, and the other half of what a study plan is
 * for: `hardCount` and `unstudied` are the two numbers its prompt is told to
 * prioritise, and only one of them had a list behind it.
 *
 * "Never studied" is no `card_progress` row, not a row with `review_count` 0 —
 * the same distinction `QueuedCard.isNew` is about, and for the same reason:
 * since the scheduler started resetting the count on a lapse, 0 also means
 * "got it wrong just now", which is the opposite of never seen.
 *
 * Blank cards are dropped here as they are in `cardsForRows`, so a card edited
 * to nothing is not offered as something to study. That makes this a different
 * rule from the pack screen's `unseenCount`, which is the deck length less the
 * three ratings so that the four numbers under the chart add up to the deck —
 * deliberately, and not a number this list is trying to match.
 */
export function unseenCards(
  pack: QueuePack,
  progress: readonly Omit<QueueProgress, "pack_id">[]
): QueuedCard[] {
  const studied = new Set(progress.map((row) => row.card_index));
  const out: QueuedCard[] = [];
  coerceStoredCards(pack.flashcards).forEach((card, cardIndex) => {
    if (studied.has(cardIndex) || !isStudyable(card)) return;
    out.push({
      packId: pack.id,
      packTitle: pack.title,
      cardIndex,
      question: card.question,
      answer: card.answer,
      reviewCount: 0,
      isNew: true,
    });
  });
  return out;
}

/** `ratedCardsByPack` for the pack screen, which holds one pack. */
export function ratedCards(
  pack: QueuePack,
  progress: readonly Omit<QueueProgress, "pack_id">[],
  ease: Ease
): QueuedCard[] {
  return ratedCardsByPack([pack], scopeTo(pack, progress), ease).get(pack.id) ?? [];
}

/** The pack's own rows, with the `pack_id` column they were selected without. */
function scopeTo(
  pack: QueuePack,
  progress: readonly Omit<QueueProgress, "pack_id">[]
): QueueProgress[] {
  return progress.map((row) => ({ ...row, pack_id: pack.id }));
}

/**
 * The cards to review today: everything due, then a capped run of cards the
 * student has never seen.
 *
 * The new-card half is the point of this function. The queue used to be built
 * from `card_progress` alone, and a card only gets a row there once it has been
 * rated on the pack screen — so a student who uploaded a pack and went straight
 * to the daily review was told "you're all caught up" over a deck they had
 * never opened, and the review stayed empty every day after that too. The core
 * loop of the product only started for people who happened to discover they had
 * to seed it by hand, card by card, somewhere else.
 *
 * Due cards come first, and each half is shuffled so the deck's own order isn't
 * what gets memorised. New cards are taken in pack order *before* being
 * shuffled, so a session stays on one pack instead of scattering twenty cards
 * across five subjects; callers decide what pack order means by how they sort
 * `packs`.
 *
 * A card with a blank side is skipped — `coerceStoredCards` keeps it in place
 * so the indexes that `card_progress` rows point at stay aligned, but there is
 * nothing to ask. `today` is a local YYYY-MM-DD key, compared as a string,
 * which is what makes "due" mean the student's own midnight.
 *
 * New cards are offered only when `progressComplete` says the progress read
 * reached its end. An absent row means "never studied" after a complete read;
 * after a read that stopped partway it means nothing at all. Treating it as a
 * new card put an established card on screen with `reviewCount: 0`, and the
 * next rating wrote a first-sighting interval over whatever schedule the row
 * we failed to read held. Rows that did arrive are still safe to offer: each
 * one carries the count the scheduler needs.
 *
 * `examDates` (pack id to exam day) moves the packs with an exam today or
 * ahead to the front of the walk for new cards, soonest exam first. The cap is
 * twenty and it was spent in the caller's order alone, newest pack first: a
 * student with an exam in three days on last month's pack and a pack made
 * this morning was dealt twenty cards of this morning's, and twenty more of it
 * at every Keep going until it ran out. The date is the one thing they told us
 * matters. A pack with no date, a date gone by or one nothing can read keeps
 * the place the caller gave it, the due cards are not touched, and with no map
 * the walk is the caller's order exactly as it was.
 */
export function buildReviewQueue(
  packs: readonly QueuePack[],
  progress: readonly QueueProgress[],
  today: string,
  {
    newLimit = NEW_CARDS_PER_SESSION,
    random = Math.random,
    progressComplete = true,
    examDates,
  }: {
    newLimit?: number;
    random?: () => number;
    progressComplete?: boolean;
    examDates?: ReadonlyMap<number, string>;
  } = {}
): QueuedCard[] {
  const byId = packIndex(packs);

  const seen = new Set<string>();
  for (const row of progress) seen.add(`${row.pack_id}:${row.card_index}`);

  // Through the same function the dashboard's badge and the pack screen's
  // button go through, so a session cannot offer a different set from the one
  // that was advertised to open it.
  const due = flattenCards(dueCardsByPack(packs, progress, today));

  const fresh: QueuedCard[] = [];
  if (progressComplete) {
    for (const [packId, pack] of examFirst([...byId], examDates, today)) {
      pack.cards.forEach((card, cardIndex) => {
        if (seen.has(`${packId}:${cardIndex}`)) return;
        if (!isStudyable(card)) return;
        fresh.push({
          packId,
          packTitle: pack.title,
          cardIndex,
          question: card.question,
          answer: card.answer,
          reviewCount: 0,
          isNew: true,
          nextReview: null,
        });
      });
    }
  }

  return [
    ...shuffle(due, random),
    ...shuffle(fresh.slice(0, Math.max(0, newLimit)), random),
  ];
}

/**
 * `entries` (pack id first) with the packs whose exam is today or ahead moved
 * to the front, soonest first; everything else in the order it came.
 *
 * The days are counted by `getDaysUntilExam`, the count `clampToExam` shortens
 * an interval by, so "ahead" here and "ahead" at the rating are one answer.
 * It answers 0 for a date it cannot read, which would pass for "today", so a
 * date is put through `dayKey` first. `sort` is stable, which is what keeps
 * two packs with the same exam day, and all the packs with none, as they were.
 */
function examFirst<E extends readonly [number, unknown]>(
  entries: E[],
  examDates: ReadonlyMap<number, string> | undefined,
  today: string,
): E[] {
  if (!examDates || examDates.size === 0) return entries;
  const now = dateFromKey(today);
  if (!now) return entries;
  const daysLeft = (packId: number): number => {
    const exam = examDates.get(packId);
    if (!exam || dayKey(exam) === "") return Infinity;
    const left = getDaysUntilExam(exam, now);
    return left >= 0 ? left : Infinity;
  };
  const rank = new Map<number, number>();
  for (const [packId] of entries) rank.set(packId, daysLeft(packId));
  return [...entries].sort((a, b) => {
    const x = rank.get(a[0]) ?? Infinity;
    const y = rank.get(b[0]) ?? Infinity;
    return x === y ? 0 : x - y;
  });
}

/**
 * Whether two deals hold the same cards, in any order.
 *
 * /review reads again when the student comes back to it after half a minute
 * away (lib/use-new-day.ts), and each half of a deal is shuffled, so the same
 * twenty cards never come back in the same order twice. A deal that differs
 * only in order is the queue already on the screen, and the card the student
 * turned over stays turned over.
 */
export function sameCards(
  a: readonly Pick<QueuedCard, "packId" | "cardIndex">[],
  b: readonly Pick<QueuedCard, "packId" | "cardIndex">[],
): boolean {
  const key = (card: Pick<QueuedCard, "packId" | "cardIndex">) => `${card.packId}:${card.cardIndex}`;
  const left = new Set(a.map(key));
  const right = new Set(b.map(key));
  if (left.size !== right.size) return false;
  for (const k of left) if (!right.has(k)) return false;
  return true;
}

/**
 * What one pack's own Study should deal today, or null for "the whole pack".
 *
 * The pack screen's bright Study used to deal every card from card one, and
 * its `?study=1` link dealt the unseen cards and then the rest of the pack
 * behind them — twelve cards for an auditor whose /review held eight from the
 * same pack. The four not yet due were wasted reps: a success on a card that
 * is not due holds its rung (`gradeCard`), so they cost minutes and moved
 * nothing. A returner with one pack opens the pack, not /review, so the pack
 * is where the scheduler's answer has to be.
 *
 * This is that answer: `buildReviewQueue` over this pack alone, so the pack
 * deals exactly what /review would deal from it — every due card, then the
 * unseen ones up to `NEW_CARDS_PER_SESSION`, blank cards skipped. Each half in
 * deck order rather than shuffled, which is how every other deck on the pack
 * screen is dealt.
 *
 * Null, and the caller deals the whole pack as it always did, when:
 *   - nothing in the pack has been rated — the first session is the whole
 *     pack, and it is also the activation moment nobody should be capped in;
 *   - nothing is due and nothing is unseen — "study anyway" is the honest
 *     answer there, and an empty deck would be no answer.
 *
 * A deck as long as the pack is still returned: it is the same cards, but due
 * first, and a calendar arrival on a pack where every card came due is still
 * the due session. Whether that is worth a second button is the screen's call.
 */
export function todayDeckFor(
  pack: QueuePack,
  progress: readonly Omit<QueueProgress, "pack_id">[],
  today: string,
): QueuedCard[] | null {
  const studyable = studyableCards(pack).length;
  if (unseenCards(pack, progress).length >= studyable) return null;
  const deck = buildReviewQueue([pack], scopeTo(pack, progress), today, { random: () => 0 });
  if (deck.length === 0) return null;
  const due = deck.filter((c) => !c.isNew).sort((a, b) => a.cardIndex - b.cardIndex);
  const fresh = deck.filter((c) => c.isNew).sort((a, b) => a.cardIndex - b.cardIndex);
  return [...due, ...fresh];
}

/**
 * How many never-seen cards are still waiting once this session's are done.
 *
 * `buildReviewQueue` stops at `NEW_CARDS_PER_SESSION`, and its comment promises
 * "finish the twenty, come back, and the next twenty are there". Nothing told
 * the student so: a thirty-card pack ended on "Daily review complete" with ten
 * cards never shown, and those ten have no `card_progress` row, so neither the
 * due count nor a reminder can ever point at them. This is the number the
 * summary needs to offer them there and then.
 *
 * The same two rules the queue uses decide what counts: a card with a blank
 * side is nothing to study (`isStudyable`), and a card is unseen only when the
 * progress read reached its end. After a read that stopped partway an absent
 * row means nothing, so the answer is 0 and no further session is offered on a
 * guess. `shown` is the queue that was dealt, so the cards about to be rated
 * are not counted as still to come.
 */
export function unseenBeyond(
  packs: readonly QueuePack[],
  progress: readonly QueueProgress[],
  shown: readonly Pick<QueuedCard, "packId" | "cardIndex">[],
  { progressComplete = true }: { progressComplete?: boolean } = {}
): number {
  if (!progressComplete) return 0;

  const taken = new Set<string>();
  for (const row of progress) taken.add(`${row.pack_id}:${row.card_index}`);
  for (const card of shown) taken.add(`${card.packId}:${card.cardIndex}`);

  let count = 0;
  for (const [packId, pack] of packIndex(packs)) {
    pack.cards.forEach((card, cardIndex) => {
      if (isStudyable(card) && !taken.has(`${packId}:${cardIndex}`)) count += 1;
    });
  }
  return count;
}

/**
 * How many more new cards a finished session may offer: `count`, or 0.
 *
 * Zero over a queue that is knowingly short (`queueIncomplete`). The count was
 * taken from the rows that did arrive, so it is a guess there, and the offer
 * would be a full reload on the one panel that must not carry a Retry (see
 * `queueIncomplete` in components/ReviewSession.tsx). Zero for a screen that
 * passed no count, and for anything that is not a whole positive number, so
 * the button's label can never read "0 more" or "NaN more".
 */
export function moreToOffer(count: number | null | undefined, queueIncomplete: boolean): number {
  if (queueIncomplete) return 0;
  return typeof count === "number" && Number.isInteger(count) && count > 0 ? count : 0;
}

/**
 * The progress rows, plus a stand-in for every card of `rated` that has none.
 *
 * Keep going rebuilds the queue from `card_progress` read fresh, a moment
 * after the last rating of the session before it. The summary waits for those
 * writes, but only for `EXIT_WAIT_MS`: on a connection slower than that, a
 * card rated seconds ago still has no row when the read comes back, and it
 * would be dealt again as one never seen. The page knows which cards it dealt
 * and the student finished, whatever the table says yet, and this is how it
 * says so to `buildReviewQueue` and `unseenBeyond`.
 *
 * A stand-in is never due (a card rated today is next due tomorrow at the
 * earliest, and a real row always wins over its stand-in), so it only ever
 * removes a card from the new ones. Nothing here is written anywhere.
 */
export function withRatedHere(
  progress: readonly QueueProgress[],
  rated: readonly Pick<QueuedCard, "packId" | "cardIndex">[],
): QueueProgress[] {
  if (rated.length === 0) return [...progress];
  const have = new Set<string>();
  for (const row of progress) have.add(`${row.pack_id}:${row.card_index}`);
  const out = [...progress];
  for (const card of rated) {
    const key = `${card.packId}:${card.cardIndex}`;
    if (have.has(key)) continue;
    have.add(key);
    out.push({ pack_id: card.packId, card_index: card.cardIndex, review_count: 1, next_review: "9999-12-31" });
  }
  return out;
}
