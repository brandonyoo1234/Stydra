import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReadFailure } from "@/lib/supabase-errors";
import { updateOrInsert } from "@/lib/upsert";
import type { Ease } from "@/lib/spaced-repetition";
import { cardKey, dropRating, holdAsOut, queueRating, readOutbox, replayOf } from "@/lib/rating-outbox";

/** Where a rating goes and what it says. */
export type CardRating = {
  userId: string;
  packId: number;
  cardIndex: number;
  ease: Ease;
  /** From `gradeCard` — consecutive successful recalls after this rating. */
  reviewCount: number;
  /** From `gradeCard` — a local YYYY-MM-DD key. */
  nextReview: string;
};

/** The waits before the second and the third try, in milliseconds. */
export const RETRY_DELAYS_MS: readonly number[] = [800, 2500];

/**
 * PostgREST's "I could not reach the database" codes, and the Postgres classes
 * it answers with a 5xx: connection exception (08), insufficient resources
 * (53), operator intervention (57), system error (58), internal error (XX).
 */
const SERVER_SIDE = /^(PGRST00[0-3]|08|53|57|58|XX)/;

/**
 * postgrest-js writes a rejected fetch into `message` as `${name}: ${message}`
 * and that is the only place the name survives. "AbortError" is a caller's
 * cancel or lib/supabase-deadline.ts's 30 s budget (named that on purpose).
 */
const ABORTED = /^AbortError\b/;

/**
 * Is this failure the connection or the platform, rather than an answer?
 *
 * Read off the code, which every answer PostgREST gives carries: an RLS refusal
 * is 42501, an expired token PGRST301, a constraint 23xxx. Those are verdicts
 * and asking again gets the same one. No code at all means no PostgREST answer:
 * a fetch that rejected (postgrest-js sets `code: ""`), or a gateway's own 502
 * or 504 page. Of those only an abort is left alone: a cancel is a decision,
 * and a request that already used its whole deadline has had its wait.
 *
 * tests/card-progress-retry.test.ts pins these shapes against the real
 * postgrest-js, so an upgrade that changes them fails there.
 */
export function worthRetrying(error: ReadFailure): boolean {
  if (error.code) return SERVER_SIDE.test(error.code);
  return !ABORTED.test(error.message);
}

/**
 * The 30 s budget running out, as lib/supabase-deadline.ts words it and
 * postgrest-js passes it on: `AbortError: Supabase request to <path> timed out
 * after <n> s`. The words are what tell it from a caller's own cancel, which
 * carries the same name.
 */
const DEADLINE = /^AbortError: Supabase request to .* timed out after /;

/**
 * Should a write that failed this way be kept for later (lib/rating-outbox.ts)?
 *
 * Everything worth sending again at once, and one thing more: a request that
 * used its whole deadline. `worthRetrying` leaves that one alone because the
 * student has already waited 30 s for it and the retry would go down the same
 * stalled connection. But it is still the connection and not an answer, the
 * commonest shape of a tunnel there is (`navigator.onLine` stays true in one),
 * and "not worth another 30 s now" must not read as "refused": a refusal is
 * thrown away, and this is a rating the database never said no to.
 *
 * Keeping it is safe even when the stalled write did commit and only its reply
 * was lost: the write is absolute (ease, count and date are the values), so the
 * replay writes the same row again.
 *
 * A caller's own cancel is not kept. Nothing went wrong there.
 */
export function worthKeeping(error: ReadFailure): boolean {
  return worthRetrying(error) || (!error.code && DEADLINE.test(error.message));
}

/** The newest rating in flight per card, so an older one's retry can stand down. */
const newest = new Map<string, number>();
let turns = 0;

/** A write the database took: which send it was, what it wrote, and the rating's place in the box. */
type Landed = { turn: number; rating: CardRating; ratedAt?: number };

/**
 * The newest write to have landed per card, for as long as any write for that
 * card is out (`sending` counts them). What an older write reads when it lands
 * late, to learn that it has just written over a newer rating.
 */
const landed = new Map<string, Landed>();
const sending = new Map<string, number>();

/** The ratings being put back on top, by card and time given. Their entry is not the first write's to drop. */
const restoring = new Set<string>();

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Store a card rating, whether or not that card has been rated before.
 *
 * Both screens that rate cards — the pack's own study session and the daily
 * review — used to decide between INSERT and UPDATE from what the page had
 * loaded: a `card_progress` row in local state, or `isNew` on the queued card.
 * That decision is a guess about the database made from a snapshot, and it is
 * wrong in both directions the moment the same card is open twice, which is the
 * ordinary case here — the daily review draws from every pack, so a pack page
 * and the review can hold the same card at once.
 *
 * Guess "it exists" when it doesn't and the UPDATE matches nothing, which
 * PostgREST reports as success: the rating is dropped, no error is shown, and
 * the card comes back tomorrow as new. Every tomorrow, in fact — nothing ever
 * creates the row. That is precisely what "spaced repetition isn't working"
 * looks like from the student's side.
 *
 * Guess "it's new" when it isn't and the INSERT hits the unique violation, so
 * the student is told their progress wasn't saved for a card that was rated
 * perfectly well a moment ago in the other tab.
 *
 * `updateOrInsert` doesn't guess: it updates, and inserts only if that matched
 * nothing, and treats a lost insert race as the row existing rather than as a
 * failure. It costs one extra round trip the first time a card is rated. A
 * rating is one click at the end of thinking about a card, so that trip is free
 * where it matters and the guess never was.
 *
 * Not an upsert. That needs a unique index on (user_id, pack_id, card_index),
 * which this table has only where db/one-row-per-key.sql has been applied, and
 * without one `upsert` inserts a duplicate instead of merging.
 *
 * Where it hasn't, two writers that both find nothing can both insert, and
 * a duplicate row here is one card counted twice on the dashboard's badge and
 * asked twice in the session that badge opens. `oneRowPerCard` in
 * lib/review-queue.ts is what keeps that off the screen there.
 *
 * TRIED AGAIN WHEN THE CONNECTION, NOT THE DATABASE, SAID NO
 *
 * A rating is sent from a phone, one card at a time, and a connection that
 * drops one request usually carries the next. Sent once, that one blip cost
 * the card its schedule and ended the session on a red warning. So a failure
 * that is not an answer (`worthRetrying`) is sent again, after `RETRY_DELAYS_MS`.
 *
 * Sending it again is safe because the write is absolute: ease, count and date
 * are the values, not a step from the stored ones, so a first try that landed
 * with its reply lost is simply written a second time.
 *
 * Two things a retry could get wrong, and what is done about each:
 *
 * - `created`. A first try whose INSERT landed and whose reply was lost makes
 *   the retry's UPDATE find the row and answer "not created" about a row this
 *   very call created. `trackFirstStudy` reads `created`, and that is the first
 *   rating an account ever makes. So once an INSERT has been sent and not
 *   answered, a later try that finds the row reports `created: true`. If
 *   another tab made the row instead, the cost is one two-row read:
 *   `trackFirstStudy` checks its claim against the table before saying anything.
 * - order. The review moves on without waiting, and Prev lets a card be rated
 *   again. A retry that fires seconds later must not write the old rating over
 *   the new one, so a call stops retrying the moment a newer rating for the
 *   same card has started, and answers with no error: the newer call owns the
 *   card and reports for it.
 *
 * KEPT FROM BEFORE THE FIRST TRY
 *
 * Three tries inside 3.3 seconds cover a blip, not a tunnel, and a screen is
 * left in less time than they take: the review's way out waits 1.5 s. So the
 * rating goes to lib/rating-outbox.ts, which outlives the tab, before anything
 * is sent, and comes out when the database has answered: landed, or refused.
 * A failure that is still the connection after the last try leaves it there,
 * to be sent again once the browser is back online (lib/outbox-flush.ts);
 * `queued: true` says so. The error is still handed back, because nothing has
 * landed yet and the screen keeps saying so until it has. So does a write that
 * ran out its 30 s deadline, which is not tried a second time but is the
 * connection all the same (`worthKeeping`). A refusal comes back
 * `queued: false` and is not kept.
 *
 * The entry takes the place of whatever an earlier rating left queued for the
 * card, so the replay can never write the older rating over this one; and an
 * older rating that is answered later takes out only an entry no newer than
 * itself, so it cannot remove this one's either.
 *
 * A flush can send the entry while this call is between tries (the review's
 * way out, the `online` event). This call then stands down for it, as it would
 * for a newer rating. Standing down is not landing: if the entry is still this
 * rating's, the replay has not landed it either, and the answer is the kept
 * one (`queued: true`) rather than a save nobody made.
 *
 * WHAT THE REPLAY DID IS THE ANSWER
 *
 * The same flush can land the entry while this call's last try is still out,
 * and that try can then fail: an error, and a `queued: true`, for a rating the
 * database has and the box no longer holds. Or this call stands down while the
 * replay is one turn from landing. Both told the review "not saved" about a
 * card that saved. So before answering either way the call reads what its
 * replay came to (`replayOf`, waiting for one that is still out): landed is a
 * save, refused is a refusal that is not kept, and a replay that failed leaves
 * the kept answer as it was.
 *
 * AN OLDER WRITE THAT LANDS LAST
 *
 * Standing down covers a retry. It does not cover a request that is already
 * out: a first try that stalls while the student presses Prev and rates the
 * card again, or a flush's replay of a kept Hard that is answered after the
 * Easy given meanwhile. The database takes them in the order they arrive, and
 * the scheduler kept the press the student took back, with the box empty and
 * nothing left to put it right. The newer rating is not made to wait behind
 * the older one (that could be 30 s). Instead a write that lands after a newer
 * one for its card has landed sends the newer values once more, with that
 * rating back in the box before the request leaves (`putBack`).
 */
export async function saveCardRating(
  client: SupabaseClient,
  rating: CardRating,
  options: { sleep?: (ms: number) => Promise<void> } = {}
): Promise<{ error: ReadFailure | null; created: boolean; queued?: boolean }> {
  const card = `${rating.userId}/${rating.packId}/${rating.cardIndex}`;
  const key = cardKey(rating.packId, rating.cardIndex);
  // Later than anything this tab has started for the card, and than anything
  // the box holds for it (an entry from before a reload, or from before the
  // clock was set back): this is the rating the student gave last.
  const heldAt = readOutbox(rating.userId).ratings[key]?.ratedAt;
  const ratedAt = Math.max(Date.now(), (started.get(card) ?? 0) + 1, (Number.isFinite(heldAt) ? heldAt : 0) + 1);
  started.set(card, ratedAt);
  const answered = holdAsOut(rating.userId, rating.packId, rating.cardIndex, ratedAt);
  try {
    queueRating(rating, ratedAt);
    const { stoodDown, ...result } = await send(client, rating, { ...options, ratedAt });
    if (stoodDown) {
      const replayed = await byReplay(rating, ratedAt);
      if (replayed) return replayed;
      // A newer rating has put its own entry in the box (or landed and taken
      // it out), and reports for the card. A flush's replay has not: the
      // entry is still this one, and still unsent as far as anyone knows.
      if (readOutbox(rating.userId).ratings[key]?.ratedAt !== ratedAt) return result;
      return { error: { message: "The rating is kept: a replay took it over and has not landed it", code: "" }, created: false, queued: true };
    }
    if (!result.error) {
      // Only an entry no newer than this rating: one given since owns the card.
      // And not while an older write that landed after this one is putting it
      // back: the entry is that write's until it has been answered.
      if (!restoring.has(`${card}/${ratedAt}`)) dropRating(rating.userId, rating.packId, rating.cardIndex, ratedAt);
      return result;
    }
    const replayed = await byReplay(rating, ratedAt);
    if (replayed) return replayed;
    const queued = worthKeeping(result.error);
    if (!queued) dropRating(rating.userId, rating.packId, rating.cardIndex, ratedAt);
    return { ...result, queued };
  } finally {
    // Whatever is still in the box now is a rating that was not saved.
    answered();
  }
}

/** When the newest rating per card started, as the outbox orders them. */
const started = new Map<string, number>();

/**
 * The answer a flush's replay of this rating has already given the database's
 * word for, waiting for a replay that is still out. Nothing when there was no
 * replay, or it failed as the connection and the entry is still kept.
 */
async function byReplay(
  rating: CardRating,
  ratedAt: number
): Promise<{ error: ReadFailure | null; created: boolean; queued?: boolean } | null> {
  const outcome = await replayOf(rating.userId, rating.packId, rating.cardIndex, ratedAt);
  if (outcome?.state === "landed") return { error: null, created: outcome.created };
  if (outcome?.state === "refused") return { error: outcome.error, created: false, queued: false };
  return null;
}

/**
 * `saveCardRating` without the outbox: the update-or-insert and its retries,
 * and nothing kept when they fail. The outbox's own replay sends through this,
 * so a replay that fails stays the entry it was rather than queuing itself.
 */
export async function sendCardRating(
  client: SupabaseClient,
  rating: CardRating,
  options: { sleep?: (ms: number) => Promise<void>; ratedAt?: number } = {}
): Promise<{ error: ReadFailure | null; created: boolean }> {
  const { error, created } = await send(client, rating, options);
  return { error, created };
}

/**
 * `sendCardRating`, saying when it answered by standing down for a later send.
 * `ratedAt` is the rating's place in the box, when it has one.
 */
async function send(
  client: SupabaseClient,
  rating: CardRating,
  { sleep = wait, ratedAt }: { sleep?: (ms: number) => Promise<void>; ratedAt?: number } = {}
): Promise<{ error: ReadFailure | null; created: boolean; stoodDown?: true }> {
  const { userId, packId, cardIndex, ease, reviewCount, nextReview } = rating;
  const card = `${userId}/${packId}/${cardIndex}`;
  const turn = ++turns;
  newest.set(card, turn);
  sending.set(card, (sending.get(card) ?? 0) + 1);

  // The two calls an unguarded `updateOrInsert` makes, on the same client,
  // noting when an INSERT goes out. See `created` above.
  let insertSent = false;
  const watched = {
    from(table: string) {
      const query = client.from(table);
      return {
        update: (fields: Record<string, unknown>) => query.update(fields),
        insert(row: Record<string, unknown>) {
          insertSent = true;
          return query.insert(row);
        },
      };
    },
  } as unknown as SupabaseClient;

  try {
    let unanswered = false;
    for (let tries = 0; ; tries++) {
      const { error, created } = await updateOrInsert(
        watched,
        "card_progress",
        { user_id: userId, pack_id: packId, card_index: cardIndex },
        { ease, review_count: reviewCount, next_review: nextReview }
      );
      if (!error) {
        // Landed; and if a newer rating for the card had landed first, this
        // write is now on top of it. What putting it back came to is then the
        // card's state, and this call's answer.
        const failed = await putBack(client, card, { turn, rating, ratedAt });
        return { error: failed, created: !failed && (created || unanswered) };
      }
      if (tries >= RETRY_DELAYS_MS.length || !worthRetrying(error)) return { error, created: false };
      unanswered = insertSent;
      await sleep(RETRY_DELAYS_MS[tries]);
      if (newest.get(card) !== turn) return { error: null, created: false, stoodDown: true };
    }
  } finally {
    if (newest.get(card) === turn) newest.delete(card);
    const left = (sending.get(card) ?? 1) - 1;
    if (left > 0) sending.set(card, left);
    else {
      sending.delete(card);
      landed.delete(card);
    }
  }
}

const sameValues = (a: CardRating, b: CardRating) =>
  a.ease === b.ease && a.reviewCount === b.reviewCount && a.nextReview === b.nextReview;

/**
 * Called by a write that has just landed. If it is the newest to land for its
 * card, it is noted as that and nothing is sent. If a newer one landed before
 * it, the row now holds the older values, and the newer ones are sent again.
 *
 * The newer rating reported its save and left the box when it landed, so it
 * goes back in before the request leaves, held as out like any write, and
 * comes out when the database answers. A failure that is the connection leaves
 * it kept for the flush; either failure is handed back, since the card is not
 * on the rating the student gave last. One try: the box is the retry. The same
 * values are not sent again (a replay of the very entry whose first write was
 * still out), and a write that lands while this one is out is checked the same
 * way when this one returns.
 */
async function putBack(client: SupabaseClient, card: string, mine: Landed): Promise<ReadFailure | null> {
  for (let wrote = mine; ; ) {
    const top = landed.get(card);
    if (!top || top.turn <= wrote.turn) {
      landed.set(card, wrote);
      return null;
    }
    if (sameValues(top.rating, wrote.rating)) return null;
    const { userId, packId, cardIndex, ease, reviewCount, nextReview } = top.rating;
    const boxed = top.ratedAt;
    const mark = `${card}/${boxed}`;
    const answered = boxed === undefined ? null : holdAsOut(userId, packId, cardIndex, boxed);
    try {
      if (boxed !== undefined) {
        restoring.add(mark);
        queueRating(top.rating, boxed);
      }
      const { error } = await updateOrInsert(
        client,
        "card_progress",
        { user_id: userId, pack_id: packId, card_index: cardIndex },
        { ease, review_count: reviewCount, next_review: nextReview }
      );
      if (error && worthKeeping(error)) return error;
      if (boxed !== undefined) dropRating(userId, packId, cardIndex, boxed);
      if (error) return error;
    } catch (err) {
      return { message: String(err), code: "" };
    } finally {
      restoring.delete(mark);
      answered?.();
    }
    wrote = top;
  }
}
