import type { SupabaseClient } from "@supabase/supabase-js";
import { sendCardRating, worthKeeping } from "@/lib/card-progress";
import { recordStudyDayAt } from "@/lib/streak";
import { cardKey, dropRating, dropStudyDay, pending, readOutbox, replayStarts } from "@/lib/rating-outbox";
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

/**
 * How long a flush waits to learn whose session the client holds. The read is
 * local unless the token has expired, and then it is a refresh the SDK retries
 * for up to 30 s. This is the longest any one request of a flush could already
 * take (lib/supabase-deadline.ts's write deadline), so a flush is no slower to
 * give up than it was.
 */
export const SESSION_WAIT_MS = 30_000;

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
 * A replay that is out while the student rates the same card again can be
 * answered after the new rating. `sendCardRating` is given when the entry was
 * rated, and puts the newer rating back on top when that happens. And a rating
 * of this tab whose own write is still out is told what its replay came to
 * (`replayStarts`), so it does not report "not saved" over a replay that landed.
 *
 * Sent with `sendCardRating`, not `saveCardRating`, so a replay that fails is
 * not queued a second time over its own entry. Days go through
 * `recordStudyDayAt` with the day they were queued under, and leave
 * `logStudySession`'s memo of today alone.
 *
 * A browser that knows it is offline is not asked to try at all, and neither
 * is a client that would not be sending as this student (`sendsAs`): the box
 * is left as it is and the next mount or `online` asks again.
 */
export function flushOutbox(
  client: SupabaseClient,
  userId: string,
  { sessionWaitMs = SESSION_WAIT_MS }: { sessionWaitMs?: number } = {},
): Promise<FlushResult> {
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
        await pass(client, userId, daysRecorded, sessionWaitMs);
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

/**
 * Would this client's requests go out as this student?
 *
 * supabase-js signs with the publishable key when it has no usable session,
 * and lib/refresh-fetch.ts keeps a session stored through a refresh the auth
 * server failed. In that state every request of a flush is the anon role's:
 * the UPDATE matches no rows, the INSERT is refused with 42501, and each one
 * read as the database's verdict on the student emptied the box. So no
 * session, somebody else's session, a read that threw and a read still out
 * after `waitMs` all mean the same thing: not now.
 *
 * A client with no `auth` at all signs nothing on its own and has no anon
 * fallback to guard against; it is taken at its word.
 */
async function sendsAs(client: SupabaseClient, userId: string, waitMs: number): Promise<boolean> {
  const auth = (client as { auth?: SupabaseClient["auth"] }).auth;
  if (!auth) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Awaited inside the race, so a read that rejects lands in the catch below
  // whether it loses the race or wins it.
  const read = async () => (await auth.getSession()).data.session;
  try {
    const session = await Promise.race([
      read(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), waitMs);
      }),
    ]);
    return session?.user?.id === userId;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function pass(client: SupabaseClient, userId: string, daysRecorded: string[], sessionWaitMs: number): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const waiting = pending(userId);
  if (waiting.ratings + waiting.days === 0) return;
  if (!(await sendsAs(client, userId, sessionWaitMs))) return;
  const queued = Object.values(readOutbox(userId).ratings).sort((a, b) => a.ratedAt - b.ratedAt);
  for (const entry of queued) {
    const { ratedAt, ...fields } = entry;
    if (readOutbox(userId).ratings[cardKey(entry.packId, entry.cardIndex)]?.ratedAt !== ratedAt) continue;
    // A rating whose own write is still out hears what this replay came to.
    const settle = replayStarts(userId, entry.packId, entry.cardIndex, ratedAt);
    let error: ReadFailure | null;
    let created = false;
    try {
      ({ error, created } = await sendCardRating(client, { userId, ...fields }, { sleep: noWait, ratedAt }));
    } catch (err) {
      error = { message: String(err), code: "" };
    }
    if (error && worthKeeping(error)) {
      settle({ state: "kept" });
      return;
    }
    dropRating(userId, entry.packId, entry.cardIndex, ratedAt);
    settle(error ? { state: "refused", error } : { state: "landed", created });
  }
  for (const day of [...readOutbox(userId).days].sort()) {
    const { recorded, retry } = await recordStudyDayAt(client, userId, day);
    if (!recorded && retry) return;
    if (recorded) daysRecorded.push(day);
    dropStudyDay(userId, day);
  }
}
