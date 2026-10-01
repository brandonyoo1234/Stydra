/**
 * Writes a screen has sent and not yet heard back from, and a bounded wait on
 * them before the screen goes away.
 *
 * The review session moves to the next card before a rating's write lands, so
 * the last rating of a session is still in flight when its summary appears. A
 * full navigation away — the summary's "Back to dashboard" is a plain link —
 * cancels whatever fetch the page still has open, and on the insert path the
 * second request (the POST after an empty PATCH) is never sent at all. The last
 * card of every session was the one most likely to be lost.
 *
 * The wait is capped: a save on a dead connection must not hold the student on
 * a spent screen. A save that fails counts as settled — the session already
 * says so on its own (see lib/session-warnings.ts), and waiting longer does not
 * make it land.
 */

/** How long leaving waits for writes in flight, in milliseconds. */
export const EXIT_WAIT_MS = 1500;

/**
 * Hold `save` in `pending` until it settles, either way, and hand it back
 * unchanged so the caller's own `.then` chain is untouched.
 */
export function trackSave<T>(pending: Set<Promise<unknown>>, save: Promise<T>): Promise<T> {
  pending.add(save);
  const done = () => {
    pending.delete(save);
  };
  save.then(done, done);
  return save;
}

/**
 * Resolve once every write in `pending` has settled, or after `capMs`,
 * whichever is first. Resolves at once when nothing is in flight.
 */
export function settleWithin(
  pending: Iterable<PromiseLike<unknown>>,
  capMs: number,
): Promise<"settled" | "timed-out"> {
  const saves = [...pending];
  if (saves.length === 0) return Promise.resolve("settled");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cap = new Promise<"timed-out">((resolve) => {
    timer = setTimeout(() => resolve("timed-out"), capMs);
  });
  const all = Promise.allSettled(saves).then(() => "settled" as const);
  return Promise.race([all, cap]).finally(() => clearTimeout(timer));
}

/** The parts of a click on a link that decide whether leaving can be held. */
export type ExitClick = {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  preventDefault(): void;
};

/**
 * A click on a link that leaves the screen, held until what is in flight lands.
 *
 * - `"through"`: the browser follows the link itself. Nothing is in flight, or
 *   the click opens a new tab or window, which leaves this page and its writes
 *   alive, or something else already handled it.
 * - `"waiting"`: the navigation was stopped, and `go` runs once every write in
 *   `pending` has settled or `capMs` has passed, whichever is first.
 * - `"held"`: a wait is already running (`leaving`), so this click is stopped
 *   and starts nothing — a second press must not navigate under the first, nor
 *   call `go` twice.
 */
export function holdExit(
  click: ExitClick,
  pending: ReadonlySet<PromiseLike<unknown>>,
  { leaving, go, capMs = EXIT_WAIT_MS }: { leaving: boolean; go: () => void; capMs?: number },
): "through" | "waiting" | "held" {
  if (click.defaultPrevented || click.button !== 0) return "through";
  if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return "through";
  if (pending.size === 0) return "through";
  click.preventDefault();
  if (leaving) return "held";
  void settleWithin(pending, capMs).then(go);
  return "waiting";
}
