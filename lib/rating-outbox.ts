import type { CardRating } from "@/lib/card-progress";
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
 * So those two write here when they give up, per account, in localStorage so
 * it outlives the tab: `saveCardRating` on a failure that is the connection
 * rather than an answer (`worthRetrying`), `logStudySession` on a day it
 * couldn't put on record. `flushOutbox` (lib/outbox-flush.ts) sends it all
 * again when the browser says it is back online, when a study screen or the
 * dashboard mounts, and when the review is left by its own way out. A refusal
 * — RLS 42501, an expired token PGRST301, a constraint 23xxx — is a verdict,
 * and asking again later gets the same one, so it is not kept: the warning
 * that says so stays on screen, as it always has.
 *
 * This module is only the box, with nothing to send with, so the two writers
 * can put things in it without importing the flush that imports them.
 *
 * NEWEST WINS, PER CARD
 *
 * One entry per card, and a newer rating replaces an older one (by the time it
 * was given, not the order it was queued in). A rating given online drops any
 * queued one for its card the moment it starts (`saveCardRating`), so a flush
 * can't write an offline Hard over the Easy the student gave the same card a
 * minute later. `card_progress` has no column saying when a row was last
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
