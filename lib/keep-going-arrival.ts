/**
 * "Keep going" on a daily review's summary, carried across the remount it causes.
 *
 * The press hands off to the page (`onMore`), which puts itself back on its
 * spinner while it rebuilds the queue. That unmounts the session, and the
 * button with it, so focus fell to `<body>`: a keyboard or screen-reader
 * student who asked for more cards was left at the top of the document with
 * nothing said about the cards that arrived. The session that mounts next is
 * the only thing that knows where focus belongs, and nothing passes through the
 * page to tell it — so the press leaves a note here, in module scope, which
 * outlives the unmount.
 *
 * The note is read once and only while it is fresh. Read once, because the
 * session after this one, or one on /weak-spots, is not an arrival from this
 * button. Fresh, because a rebuild that fails leaves the note unread, and a
 * session the student opens a minute later from somewhere else must not grab
 * focus because of a press it had nothing to do with.
 */

/** How long a press counts as the reason for the next session's mount. */
export const KEEP_GOING_ARRIVAL_MS = 30_000;

let pressedAt: number | null = null;

/** Called by Keep going just before it hands off to the page. */
export function markKeepGoing(now: number = Date.now()): void {
  pressedAt = now;
}

/**
 * Whether this mount is the one Keep going asked for. Clears the note either
 * way, so it can answer yes once at most.
 */
export function takeKeepGoingArrival(now: number = Date.now()): boolean {
  const at = pressedAt;
  pressedAt = null;
  return at !== null && now >= at && now - at <= KEEP_GOING_ARRIVAL_MS;
}
