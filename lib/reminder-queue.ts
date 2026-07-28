/**
 * Who the daily reminder reaches, and when the run has to stop.
 *
 * The cron sends one email per student with cards due, and each one costs three
 * sequential round trips: a Haiku call for the subject, a Resend send, and a
 * write marking them as done for the day. A second or two each, and they add up
 * in a single function invocation.
 *
 * `app/api/cron/reminders` declared `export const maxDuration = 60`. That line
 * was written to raise the ceiling — but this project runs on Fluid compute,
 * where the platform's own default is 300 seconds, so the line was lowering the
 * budget to a fifth of what the run already had. Whatever the number, the loop
 * had no idea it existed: it kept starting sends until the platform killed the
 * function mid-request, which is the expensive way to stop. The kill is abrupt,
 * so `Response.json(stats)` never runs and the log shows a timeout and nothing
 * else. Nobody finds out how many students were left.
 *
 * The part that actually costs subscriptions is quieter. `listUsers` returns a
 * stable order and the once-a-day guard only knows about today, so tomorrow's
 * run walks the same list from the same end and stops in about the same place.
 * The same prefix of students gets a reminder every single day; everyone past
 * the cutoff gets one never — and "never" is not a delay, it's the retention
 * feature not existing for them. On a growing list the people it misses are
 * whichever end the ordering puts last, and that is exactly as likely to be
 * every student who signed up this month.
 *
 * So: order by who has waited longest, using the mark the cron already writes,
 * and stop starting work before the platform stops it for us. A run that can't
 * reach everyone now reaches a *different* set tomorrow, which turns a hard
 * cutoff into a rotation — everyone hears from us, some a few days apart — and
 * it says in its own response how many it had to leave.
 */

/**
 * The route's `maxDuration`, mirrored here so the budget can be derived from it.
 *
 * Route segment config has to be a literal the bundler can read without running
 * anything, so the route can't import this — `tests/reminder-queue.test.ts`
 * checks that the two agree instead.
 */
export const REMINDER_MAX_DURATION_S = 300;

/**
 * Left unspent, for the send already in flight when the budget runs out.
 *
 * One recipient costs a model call plus an email plus a write; this is roughly
 * ten times that, because overshooting means the platform kill we're avoiding.
 */
export const REMINDER_HEADROOM_MS = 25_000;

/** How long the loop may go on starting new sends. */
export const REMINDER_BUDGET_MS = REMINDER_MAX_DURATION_S * 1000 - REMINDER_HEADROOM_MS;

/** A student to email, and when we last did. */
export type Recipient = {
  id: string;
  /** `profiles.last_reminder_sent`, or null for someone we've never emailed. */
  lastSent?: string | null;
};

/**
 * Longest wait first.
 *
 * Never-emailed sorts before every date because `""` is less than any ISO
 * string — a sentinel date would have to be older than the oldest real one, and
 * this is the same rule with nothing to keep in sync. Ties break on id so two
 * runs over the same data agree; without it a truncated run could cut the list
 * at a different place each time and skip someone twice in a row.
 */
export function sendOrder<T extends Recipient>(users: readonly T[]): T[] {
  return [...users].sort((a, b) => {
    const aSent = a.lastSent ?? "";
    const bSent = b.lastSent ?? "";
    if (aSent !== bSent) return aSent < bSent ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * Whether there is still time to start another send.
 *
 * Asked before the paid work, never during it: the point is to stop cleanly
 * with the response intact, not to abandon an email halfway out the door.
 */
export function outOfTime(
  startedAt: number,
  now: number,
  budgetMs: number = REMINDER_BUDGET_MS,
): boolean {
  return now - startedAt >= budgetMs;
}
