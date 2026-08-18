/**
 * What a screen knows about its own read, across a Retry.
 *
 * Every data screen in this app holds a "we could not read this" flag, raises
 * it when supabase-js reports a dropped read in `error`, and draws a banner
 * with a Retry button while it is up. The flag is the screen's one honest
 * sentence: it means the numbers printed around it are not this student's
 * numbers, so the hero, the ring and the counters all stand down while it
 * holds.
 *
 * The mistake this module exists to make unspellable is clearing that flag in
 * the click handler. Pressing Retry starts a read; it does not answer one. A
 * handler that lowers the flag and then kicks off a fetch has thrown away the
 * only thing the screen knew, in exchange for a promise that has not resolved
 * — and for the whole round trip, on a connection that has already failed
 * once, the screen goes back to stating the failed read's zeroes as fact. On
 * the signed-in home that meant pressing Retry replaced "we couldn't load
 * this" with "You're all clear!" and a full progress ring, which is the exact
 * pair of sentences the hero's own comment says must never be said out of a
 * read that came back empty.
 *
 * So the state is a machine with two facts and exactly two events, and only
 * one of the events may touch what the screen claims to know:
 *
 *   - `readSettled` takes no previous state at all. A finished read is the
 *     whole answer; nothing that happened before it is evidence about the
 *     numbers now on screen.
 *   - `pressedRetry` cannot lower `failed`. It marks a read as running, which
 *     is the only thing a click actually establishes.
 *
 * `reading` is not a spinner flag. It is there so the screen can stop offering
 * a control that is already running: a Retry button drawn over a read in
 * flight claims the read has not started, and it is the student's only signal
 * that their click landed at all — see `offersRetry`.
 */

/** What the screen knows and what it has running. */
export type ReloadState = {
  /** The screen is telling the student it could not read their data. */
  readonly failed: boolean;
  /** A read is in flight, so what the screen knows is about to be replaced. */
  readonly reading: boolean;
};

/** Mounted, first read dispatched, nothing answered yet. */
export const BEFORE_FIRST_READ: ReloadState = { failed: false, reading: true };

/**
 * A read finished. The only event that may change what the screen claims.
 *
 * Deliberately history-free: it takes the outcome and nothing else, because a
 * settled read supersedes every earlier one. A signature that took the old
 * state would invite `failed: prev.failed || failed`, which is a screen that
 * can never recover from one bad afternoon.
 */
export function readSettled(failed: boolean): ReloadState {
  return { failed, reading: false };
}

/**
 * The student pressed Retry.
 *
 * Note what is missing: `failed` is carried through untouched. A click is not
 * evidence about the data. Idempotent, because a phone that registers a
 * double-tap must not start a second read — and because a click that arrives
 * while the screen is already reading changes nothing at all.
 */
export function pressedRetry(state: ReloadState): ReloadState {
  if (state.reading) return state;
  return { failed: state.failed, reading: true };
}

/** Whether the screen is admitting the read failed — the banner, and the gate on every number beside it. */
export function saysItCouldNotRead(state: ReloadState): boolean {
  return state.failed;
}

/**
 * Whether to offer the Retry control.
 *
 * Only while something is retryable and nothing is retrying. The button
 * disappearing is what tells the student their click landed, on a screen whose
 * message and numbers are all deliberately holding still; brought back the
 * moment the attempt fails again, so a hung read is never a dead end for
 * longer than it takes to settle.
 */
export function offersRetry(state: ReloadState): boolean {
  return state.failed && !state.reading;
}
