import type { SupabaseClient } from "@supabase/supabase-js";
import { sendCardRating, worthKeeping } from "@/lib/card-progress";
import { recordStudyDayAt } from "@/lib/streak";
import { cardKey, dropRating, dropStudyDay, pending, readOutbox } from "@/lib/rating-outbox";
import type { ReadFailure } from "@/lib/supabase-errors";

/** What a flush left behind and what it put on record. */
export type FlushResult = {
  /** Ratings still waiting for this account. */
  ratingsLeft: number;
  /** Study days still waiting for this account. */
  daysLeft: number;
  /** The study days this flush wrote (local YYYY-MM-DD keys). */
  daysRecorded: string[];
};

const noWait = () => Promise.resolve();

/** One flush per account at a time; a call during one asks it to go round again. */
const running = new Map<string, { again: boolean; done: Promise<FlushResult> }>();

const flushListeners = new Set<(userId: string, result: FlushResult) => void>();

/** Hear what every finished flush left and recorded. Returns the unsubscribe. */
export function onFlushed(listener: (userId: string, result: FlushResult) => void): () => void {
  flushListeners.add(listener);
  return () => {
    flushListeners.delete(listener);
  };
}

/**
 * Send what lib/rating-outbox.ts holds for this account. Resolves with what is
 * left.
 *
 * Single-flight per account: the `online` event, a mount and a way out can all
 * ask inside the same second, and each would otherwise send the same rows. A
 * call that arrives during a flush gets that flush's answer, and the flush goes
 * round once more so whatever was queued since is not left for the next event.
 *
 * Oldest rating first. Each entry is re-read before it goes, and removed after
 * it lands only if it is still the same entry — a rating given while the flush
 * was out owns the card. The first failure that is the connection stops the
 * pass: the rest would fail the same way, and the next `online` asks again.
 * That includes a request that ran out its deadline (`worthKeeping`): a stalled
 * connection answers every entry that way, and read as a verdict it emptied the
 * whole box in one pass. Only an answer from the database drops an entry, for
 * the reason `saveCardRating` doesn't queue one. A stalled write that did
 * commit is replayed next time, harmlessly: the values are absolute.
 * Retries inside a pass are immediate: `saveCardRating`'s waits are for a live
 * session, and the outbox *is* the wait.
 *
 * Sent with `sendCardRating`, not `saveCardRating`, so a replay that fails is
 * not queued a second time over its own entry. Days go through
 * `recordStudyDayAt` with the day they were queued under, and leave
 * `logStudySession`'s memo of today alone.
 *
 * A browser that knows it is offline is not asked to try at all.
 */
export function flushOutbox(client: SupabaseClient, userId: string): Promise<FlushResult> {
  const live = running.get(userId);
  if (live) {
    live.again = true;
    return live.done;
  }
  const state: { again: boolean; done: Promise<FlushResult> } = { again: false, done: Promise.resolve({ ratingsLeft: 0, daysLeft: 0, daysRecorded: [] }) };
  running.set(userId, state);
  state.done = (async () => {
    const daysRecorded: string[] = [];
    try {
      do {
        state.again = false;
        await pass(client, userId, daysRecorded);
      } while (state.again);
    } finally {
      running.delete(userId);
    }
    const left = pending(userId);
    const result = { ratingsLeft: left.ratings, daysLeft: left.days, daysRecorded };
    for (const l of flushListeners) l(userId, result);
    return result;
  })();
  return state.done;
}

async function pass(client: SupabaseClient, userId: string, daysRecorded: string[]): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const queued = Object.values(readOutbox(userId).ratings).sort((a, b) => a.ratedAt - b.ratedAt);
  for (const entry of queued) {
    const { ratedAt, ...fields } = entry;
    if (readOutbox(userId).ratings[cardKey(entry.packId, entry.cardIndex)]?.ratedAt !== ratedAt) continue;
    let error: ReadFailure | null;
    try {
      ({ error } = await sendCardRating(client, { userId, ...fields }, { sleep: noWait }));
    } catch (err) {
      error = { message: String(err), code: "" };
    }
    if (error && worthKeeping(error)) return;
    dropRating(userId, entry.packId, entry.cardIndex, ratedAt);
  }
  for (const day of [...readOutbox(userId).days].sort()) {
    const { recorded, retry } = await recordStudyDayAt(client, userId, day);
    if (!recorded && retry) return;
    if (recorded) daysRecorded.push(day);
    dropStudyDay(userId, day);
  }
}
