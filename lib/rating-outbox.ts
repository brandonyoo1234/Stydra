import type { CardRating } from "@/lib/card-progress";
import { streakFromDays } from "@/lib/dates";
import { scopedKey } from "@/lib/user-scope";

/**
 * The ratings and study days a session couldn't send, kept until they can be.
 *
 * `saveCardRating` tries a rating three times inside 3.3 seconds and then gives
 * up, and `logStudySession` forgets a failed day until the next card asks again.
 * Both were built for a blip. A student on a train goes through a tunnel for a
 * whole review: every rating fails all three tries, the last card has no next
 * card to retry the day, and nothing that happens after the connection comes
 * back sends any of it. The cards come back tomorrow as if never studied, the
 * day was never written, and the streak — the habit the reminders lean on —
 * breaks the next morning over a review the student did.
 *
 * So those two write here, per account, in localStorage so it outlives the
 * tab, and `flushOutbox` (lib/outbox-flush.ts) sends it all again when the
 * browser says it is back online, when a study screen or the dashboard mounts,
 * and when the review is left by its own way out. A refusal — RLS 42501, an
 * expired token PGRST301, a constraint 23xxx — is a verdict, and asking again
 * later gets the same one, so it is not kept: the warning that says so stays
 * on screen, as it always has.
 *
 * WRITTEN BEFORE THE REQUEST LEAVES
 *
 * They used to write here when they gave up: a rating after its three tries
 * or its 30 s deadline, a day after its check had answered. Until then the
 * rating was a promise held by the page, and the page goes away: the review's
 * way out waits 1.5 s and then navigates, a reload waits for nothing. The last
 * cards of a review finished in a lift were lost every time, with their day.
 *
 * So the entry goes in first and comes out when the database has answered:
 * landed, or refused. A failure that is the connection (`worthKeeping`, which
 * counts a request that ran out its deadline) leaves it where it is. An entry
 * whose write is out can therefore be sent a second time, by a flush after a
 * reload or in another tab, and that is the replay described below: the same
 * row written twice.
 *
 * "Waiting" now has two meanings, and a screen that says "didn't save" wants
 * only one of them. `pending` is everything in the box. `kept` leaves out the
 * ratings a write of this tab is still out for (`holdAsOut`), which is what a
 * notice reads: a healthy rating is in the box for one round trip and must not
 * be called unsaved for it.
 *
 * This module is only the box, with nothing to send with, so the two writers
 * can put things in it without importing the flush that imports them.
 *
 * NEWEST WINS, PER CARD
 *
 * One entry per card, and a newer rating replaces an older one (by the time it
 * was given, not the order it was queued in). A rating's own entry takes the
 * place of any queued one for its card the moment it starts (`saveCardRating`),
 * so a flush can't write an offline Hard over the Easy the student gave the
 * same card a minute later. `card_progress` has no column saying when a row was last
 * written, so there is no server-side "newer than this" to check an entry
 * against; within one browser the rule above is exact, and across two devices
 * the last write to land wins, which is what the table has always done.
 *
 * The write is absolute (ease, count and date are values, not steps), so a
 * replay that lands twice — two tabs flushing at once — writes the same row
 * twice and nothing else.
 *
 * Study days are kept by their own local date, and replayed with it
 * (`recordStudyDayAt`), so a day queued before midnight lands on that day.
 */

/** One rating waiting to be sent: the rating itself and when it was given. */
export type QueuedRating = Omit<CardRating, "userId"> & { ratedAt: number };

/** Everything waiting for one account. */
export type Outbox = { ratings: Record<string, QueuedRating>; days: string[] };

/**
 * The account goes in the key (`scopedKey`), like every per-student key: a
 * flush reads only the signed-in student's box, so on the school computer the
 * next student's session never finds somebody else's ratings to send, and the
 * first student's stay put until they sign back in.
 */
const OUTBOX_KEY = "stydra-outbox";

/** The one entry a card can have. */
export const cardKey = (packId: number, cardIndex: number) => `${packId}/${cardIndex}`;

/**
 * Where the box lives when localStorage doesn't answer — a private window that
 * refuses it, a quota, a sandboxed frame, or no window at all. The queue still
 * works for as long as the tab is open, which is the whole of what a session
 * without storage can ask for. Once storage has thrown, this is the copy that
 * is read, so a failed write can't leave an older copy in storage to be read
 * back.
 */
const memory = new Map<string, string>();
let storageBroken = false;

/** Whether to try localStorage at all. Reaching it can throw, as well as using it. */
function canStore(): boolean {
  if (storageBroken || typeof window === "undefined") return false;
  try {
    return Boolean(window.localStorage);
  } catch {
    storageBroken = true;
    return false;
  }
}

/** What is waiting for this account, as stored. Never throws. */
export function readOutbox(userId: string): Outbox {
  const key = scopedKey(OUTBOX_KEY, userId);
  if (!key) return { ratings: {}, days: [] };
  let raw: string | null = null;
  if (canStore()) {
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      storageBroken = true;
    }
  }
  if (!canStore()) raw = memory.get(key) ?? null;
  if (!raw) return { ratings: {}, days: [] };
  try {
    const box = JSON.parse(raw) as Partial<Outbox>;
    return {
      ratings: box.ratings && typeof box.ratings === "object" ? box.ratings : {},
      days: Array.isArray(box.days) ? box.days.filter((d) => typeof d === "string") : [],
    };
  } catch {
    return { ratings: {}, days: [] };
  }
}

function write(userId: string, box: Outbox): void {
  const key = scopedKey(OUTBOX_KEY, userId);
  if (!key) return;
  const empty = Object.keys(box.ratings).length === 0 && box.days.length === 0;
  const raw = JSON.stringify(box);
  if (empty) memory.delete(key);
  else memory.set(key, raw);
  if (canStore()) {
    try {
      if (empty) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, raw);
    } catch {
      storageBroken = true;
    }
  }
  for (const l of listeners) l(userId);
}

type Listener = (userId: string) => void;
const listeners = new Set<Listener>();

/** Hear about every change to any account's box. Returns the unsubscribe. */
export function onOutboxChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** How much is waiting for this account. */
export function pending(userId: string): { ratings: number; days: number } {
  const box = readOutbox(userId);
  return { ratings: Object.keys(box.ratings).length, days: box.days.length };
}

/**
 * The ratings a write of this tab is out for right now: account, card and the
 * time the rating was given, and how many writes. Memory only. After a reload
 * nothing is out, and every entry storage still holds is one nobody answered.
 */
const out = new Map<string, number>();
const outKey = (userId: string, packId: number, cardIndex: number, ratedAt: number) =>
  `${userId}/${cardKey(packId, cardIndex)}/${ratedAt}`;

/**
 * Say that this rating's write is out, before queuing it. Returns what to call
 * once the write has been answered or given up on, whichever way it went; a
 * rating still in the box then is a kept one, and listeners hear that it is.
 *
 * Counted, because one rating can have two writes out: its own, and the one
 * that puts it back after an older write landed on top of it
 * (lib/card-progress.ts). The rating is out until the last of them is answered.
 */
export function holdAsOut(userId: string, packId: number, cardIndex: number, ratedAt: number): () => void {
  const key = outKey(userId, packId, cardIndex, ratedAt);
  out.set(key, (out.get(key) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (out.get(key) ?? 1) - 1;
    if (left > 0) {
      out.set(key, left);
      return;
    }
    out.delete(key);
    replays.delete(key);
    for (const l of listeners) l(userId);
  };
}

/**
 * What a flush's replay of an entry came to: the database took it, the
 * database refused it, or the connection failed and the entry is still kept.
 */
export type ReplayOutcome =
  | { state: "landed"; created: boolean }
  | { state: "refused"; error: { message: string; code?: string } }
  | { state: "kept" };

/**
 * The newest replay of each rating a write of this tab is out for. Memory
 * only, and only while that write is out (`holdAsOut`'s release forgets it).
 *
 * A rating and a replay of its entry can be out at the same moment, and the
 * rating's own request can be the one that fails. The box cannot say what
 * happened then: an entry that is gone was landed, refused, or replaced by a
 * newer rating, and an entry still there may have a replay one turn from
 * landing it. This is where the rating reads which, before it tells a screen
 * whose promise is "saved" that it did not save.
 */
const replays = new Map<string, Promise<ReplayOutcome>>();

/**
 * Say that a replay of this entry is about to go out. Returns what to call
 * with what it came to. Recorded only for a rating whose own write is out:
 * nobody else is waiting to hear.
 */
export function replayStarts(userId: string, packId: number, cardIndex: number, ratedAt: number): (outcome: ReplayOutcome) => void {
  const key = outKey(userId, packId, cardIndex, ratedAt);
  if (!out.has(key)) return () => {};
  let settle: (outcome: ReplayOutcome) => void = () => {};
  replays.set(key, new Promise<ReplayOutcome>((resolve) => {
    settle = resolve;
  }));
  return settle;
}

/** What the newest replay of this rating came to, once it has; nothing when there was none. */
export function replayOf(userId: string, packId: number, cardIndex: number, ratedAt: number): Promise<ReplayOutcome> | undefined {
  return replays.get(outKey(userId, packId, cardIndex, ratedAt));
}

/**
 * How much is waiting that no write of this tab is still out for: the ratings
 * that failed and were kept, and the days. What a screen reads before saying
 * that something has not saved.
 */
export function kept(userId: string): { ratings: number; days: number } {
  const box = readOutbox(userId);
  const ratings = Object.values(box.ratings).filter((entry) =>
    !entry || !out.has(outKey(userId, entry.packId, entry.cardIndex, entry.ratedAt))).length;
  return { ratings, days: box.days.length };
}

/** Keep a rating to send later. An older entry for the card gives way; a newer one stays. */
export function queueRating({ userId, ...rating }: CardRating, ratedAt = Date.now()): void {
  const box = readOutbox(userId);
  const key = cardKey(rating.packId, rating.cardIndex);
  const held = box.ratings[key];
  if (held && held.ratedAt > ratedAt) return;
  box.ratings[key] = { ...rating, ratedAt };
  write(userId, box);
}

/**
 * Drop the queued rating for a card. With `upTo`, only an entry given no later
 * than that — one given since owns the card and stays.
 */
export function dropRating(userId: string, packId: number, cardIndex: number, upTo?: number): void {
  const box = readOutbox(userId);
  const key = cardKey(packId, cardIndex);
  const held = box.ratings[key];
  if (!held || (upTo !== undefined && held.ratedAt > upTo)) return;
  delete box.ratings[key];
  write(userId, box);
}

/**
 * Drop every queued rating of one pack, in one write.
 *
 * For a pack whose cards have just been replaced (lib/notes-half-pack.ts). An
 * entry knows its card as pack and index, like the table does, so a rating
 * given to the old card 3 with no connection would be replayed onto whatever
 * card is at index 3 now. Nothing waiting for the pack writes nothing and
 * tells no listener. The slash is part of what is matched: pack 7 is asked
 * for as "7/", which pack 70's entries do not start with.
 *
 * The days stay. The student studied on them whatever became of the cards.
 */
export function dropPackRatings(userId: string, packId: number): void {
  const box = readOutbox(userId);
  const prefix = `${packId}/`;
  const gone = Object.keys(box.ratings).filter((key) => key.startsWith(prefix));
  if (gone.length === 0) return;
  for (const key of gone) delete box.ratings[key];
  write(userId, box);
}

/** Keep a study day to record later, under its own date. */
export function queueStudyDay(userId: string, day: string): void {
  const box = readOutbox(userId);
  if (box.days.includes(day)) return;
  box.days.push(day);
  write(userId, box);
}

/** A day that is on record now. */
export function dropStudyDay(userId: string, day: string): void {
  const box = readOutbox(userId);
  if (!box.days.includes(day)) return;
  box.days = box.days.filter((d) => d !== day);
  write(userId, box);
}

/**
 * The columns of a `card_progress` row a queued rating can speak for. The
 * same shape as `QueueProgress` (lib/review-queue.ts), written out here so the
 * box still imports nothing that deals or sends.
 */
export type RatedRow = {
  pack_id: number;
  card_index: number;
  review_count?: number | null;
  next_review?: string | null;
  ease?: CardRating["ease"] | null;
};

/** An entry read back from storage is whatever was stored; only a whole one is used. */
function usable(entry: unknown): entry is QueuedRating {
  if (!entry || typeof entry !== "object") return false;
  const e = entry as Partial<QueuedRating>;
  return Number.isInteger(e.packId) && Number.isInteger(e.cardIndex) &&
    typeof e.reviewCount === "number" && typeof e.nextReview === "string" &&
    typeof e.ease === "string" && typeof e.ratedAt === "number";
}

/** The entry that speaks for each card across the boxes given: the newest. */
function newest(boxes: readonly Pick<Outbox, "ratings">[]): Map<string, QueuedRating> {
  const queued = new Map<string, QueuedRating>();
  for (const box of boxes) {
    for (const entry of Object.values(box.ratings)) {
      if (!usable(entry)) continue;
      const key = cardKey(entry.packId, entry.cardIndex);
      const held = queued.get(key);
      if (!held || entry.ratedAt >= held.ratedAt) queued.set(key, entry);
    }
  }
  return queued;
}

/**
 * The `card_progress` rows as they will read once the outbox has been sent.
 *
 * A review done in a tunnel leaves its ratings in the box, and the first
 * screen opened back online reads the table before any flush has written
 * them: /review dealt the same cards again as due, and a second rating then
 * replaced the one the student had already given; /weak-spots listed a card
 * already rated Easy. The rating was given, whatever the table says yet, so
 * a screen that lists from these rows passes them through here first, with no
 * request and no waiting on the flush. /weak-spots, the dashboard and
 * /review's deal all do; /review also runs `withoutQueuedRated` below over
 * what it dealt. The deal has to read the box itself, not only be filtered
 * afterwards: it introduces a capped number of new cards, and when every one
 * of them is a card the box has answered, a filter leaves nothing and the
 * unseen cards behind them are never reached.
 *
 * A queued entry's count, date and ease replace those of its card's row, on
 * every row the card has, and a card with no row gets one. Rows of other
 * cards come back as they were, in the order they arrived. More than one box
 * may be given (the one read before the rows were asked for and the one read
 * when they came back, since a flush can write a rating and empty its entry in
 * between while the read still carries the older row), and the newest entry
 * for a card is the one that speaks. Nothing here is written anywhere.
 */
export function withQueuedRatings<Row extends RatedRow>(
  rows: readonly Row[],
  ...boxes: readonly Pick<Outbox, "ratings">[]
): (Row | RatedRow)[] {
  const queued = newest(boxes);
  if (queued.size === 0) return [...rows];
  const fields = (e: QueuedRating) => ({ review_count: e.reviewCount, next_review: e.nextReview, ease: e.ease });
  const seen = new Set<string>();
  const out: (Row | RatedRow)[] = rows.map((row) => {
    const key = cardKey(row.pack_id, row.card_index);
    const entry = queued.get(key);
    if (!entry) return row;
    seen.add(key);
    return { ...row, ...fields(entry) };
  });
  for (const [key, entry] of queued) {
    if (seen.has(key)) continue;
    out.push({ pack_id: entry.packId, card_index: entry.cardIndex, ...fields(entry) });
  }
  return out;
}

/**
 * A dealt queue without the cards a queued rating has already answered.
 *
 * The same fact as `withQueuedRatings`, applied to cards already dealt: the
 * ones whose newest queued rating is not due come out before the student is
 * shown them. On its own it is not enough for a capped deal (see above), so
 * /review uses it as the second check after a deal that read the box, for a
 * rating queued between the two. `due` is the deal's own test of a review date
 * against `today` (`isDue`, handed over rather than called by the screen, so
 * that comparison keeps its one caller and the box still imports nothing that
 * deals). An entry that is due stays in
 * (it was queued on an earlier day and the card has come round again), and
 * with nothing queued the array given is the array returned.
 */
export function withoutQueuedRated<Card extends { packId: number; cardIndex: number }>(
  cards: Card[],
  due: (nextReview: string, today: string) => boolean,
  today: string,
  ...boxes: readonly Pick<Outbox, "ratings">[]
): Card[] {
  const queued = newest(boxes);
  if (queued.size === 0) return cards;
  const kept = cards.filter((card) => {
    const entry = queued.get(cardKey(card.packId, card.cardIndex));
    return !entry || due(entry.nextReview, today);
  });
  return kept.length === cards.length ? cards : kept;
}

/**
 * The days on record as they will read once the outbox has been sent: the
 * queued days added to the ones the table gave. A screen that could not read
 * its days (`null`) still does not know them, and with nothing to add the set
 * given is the set returned.
 */
export function withQueuedDays(
  days: Set<string> | null,
  ...boxes: readonly Pick<Outbox, "days">[]
): Set<string> | null {
  if (days === null) return null;
  const more = boxes.flatMap((box) => box.days).filter((day) => typeof day === "string" && !days.has(day));
  return more.length === 0 ? days : new Set([...days, ...more]);
}

/**
 * The streak as it will read once the outbox has been sent.
 *
 * `streak` and `days` are what a screen read from `study_sessions`: the count
 * and the days it was counted from. A streak nobody could count (`null`) is
 * still unknown, since the queued days joined to a prefix are a prefix. With
 * no day to add, the streak given is the streak returned; otherwise it is
 * counted again, the one way (`streakFromDays`), from the days with the queued
 * ones among them.
 */
export function streakWithQueuedDays(
  streak: number | null,
  days: Set<string> | null,
  ...boxes: readonly Pick<Outbox, "days">[]
): number | null {
  if (streak === null || days === null) return streak;
  const all = withQueuedDays(days, ...boxes);
  return all === null || all === days ? streak : streakFromDays([...all]);
}
