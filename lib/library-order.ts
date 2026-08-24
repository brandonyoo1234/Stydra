import { examUrgency } from "./spaced-repetition";

/**
 * The order the library grid on /dashboard puts a student's packs in.
 *
 * The grid used to sort by the exam date itself: any pack with a date above any
 * pack without one, then those ordered by the date string ascending. Which puts
 * the oldest date first — so the pack whose exam happened last term sat in the
 * top-left corner of the library, above the pack whose exam is on Thursday, and
 * above every pack the student made this week.
 *
 * The same card was already saying the opposite. `examUrgency` calls a date
 * that has gone by "over", and the pill drawn from it goes red and reads
 * `exam.over` — the countdown has stopped counting. So one card was drawn at the
 * front of the queue *because* of a deadline while announcing that the deadline
 * is behind it. Two claims about one pack on one screen, and they disagreed.
 *
 * The order is asked of `examUrgency` here rather than spelled `daysLeft < 0`
 * so that there is no second copy of the boundary to drift: the day the pill
 * stops counting down is the day the card stops being ranked as urgent, because
 * it is the same answer.
 */

/**
 * How many days this pack has left to be ranked on, or `null` when it has no
 * deadline ahead of it.
 *
 * A pack with no date and a pack whose date has gone by are the same thing to
 * the library — neither is counting down — so both rank `null` and neither is
 * lifted above the other.
 */
export function countdown(daysLeft: number | null): number | null {
  if (daysLeft === null) return null;
  return examUrgency(daysLeft) === "over" ? null : daysLeft;
}

/**
 * Compare two packs by how soon they are due, given whatever the caller uses to
 * draw the card's own pill.
 *
 * Takes the days-left rather than the stored date so the caller cannot hand the
 * order one reading of the column and the pill another. Packs with nothing
 * counting down compare equal, which — `Array.prototype.sort` being stable —
 * leaves them in the order they arrived in.
 */
export function bySoonestDeadline<T>(
  daysLeftOf: (pack: T) => number | null
): (a: T, b: T) => number {
  return (a, b) => {
    const da = countdown(daysLeftOf(a));
    const db = countdown(daysLeftOf(b));
    if (da === null) return db === null ? 0 : 1;
    if (db === null) return -1;
    return da - db;
  };
}
