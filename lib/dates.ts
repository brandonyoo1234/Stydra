/**
 * YYYY-MM-DD key in the user's LOCAL timezone.
 *
 * Always use this (never `toISOString().split("T")[0]`, which returns the UTC
 * date) for study-day bookkeeping: streaks, heatmap cells, daily review keys,
 * and spaced-repetition due dates. With UTC keys a user in KST had their "day"
 * roll over at 9am and the heatmap rendered sessions one column off.
 */
export function localDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * The local day key a stored day column is on, or "" if there isn't one.
 *
 * Three columns hold a day: `study_sessions.studied_at`, `card_progress
 * .next_review` and `exam_dates.exam_date`. All three are written from
 * `localDateKey` — a bare YYYY-MM-DD — and all three are then compared as
 * strings, which is what makes "due today" and "studied today" mean the
 * student's own midnight rather than UTC's.
 *
 * What comes back is whatever the column's type is, and the repo cannot say:
 * db/ holds migration snippets, not the schema. A `date` reads back as
 * "2026-07-29"; a `timestamptz` reads back as "2026-07-29T00:00:00+00:00",
 * which is the same day and a longer string — so `>` and `<=` against a bare
 * key answer the opposite of the truth, every time, for good. A card whose
 * `next_review` is today would never come due; a day studied would never light
 * its heatmap cell. Nothing throws and nothing logs; the feature is simply
 * gone.
 *
 * So the reads defend, and they had grown three different defences: a
 * `String(...).slice(0, 10)` on the four streak paths, a prefix regex inside
 * `getDaysUntilExam`, and nothing at all on the two heatmaps, the three
 * `next_review` comparisons and the two exam-date inputs. This is the one
 * spelling. The truncation is safe in the direction that matters because we
 * only ever write a key: Postgres reads "2026-07-29" into a timestamp column as
 * midnight UTC, so the first ten characters come back the day we sent.
 *
 * "" for anything that isn't a key, rather than a guess. It sorts below every
 * real day, never equals a heatmap cell, and never reads as due.
 */
export function dayKey(stored: unknown): string {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(stored ?? "").trim());
  return m ? m[1] : "";
}

/**
 * Has a stored deadline gone by?
 *
 * Not a day key, and deliberately not truncated to one — this is an instant
 * compared against an instant. The app has one: `pack_invites.expires_at`, a
 * moment seven days out, which is the only thing standing between a link
 * somebody posted in a group chat and a permanent door into their pack.
 *
 * The route compared it as `new Date(stored) < new Date()`. That is the obvious
 * spelling and it fails in the worst available direction: `new Date(x)` is
 * `Invalid Date` for anything it can't parse, every comparison against NaN is
 * `false`, and so a value this code cannot read reads as *not expired* — not
 * for a while, but for good. A column that was renamed or dropped arrives as
 * `undefined` and does the same thing. The one shape that failed safely was
 * `null`, which lands on the epoch.
 *
 * As with `dayKey`, the repo cannot say what type the column is — db/ holds
 * migration snippets, not the schema — so this doesn't assume it can read one.
 * Anything unreadable counts as passed. That direction costs an owner a link
 * they can replace with the button that is already on the pack screen; the
 * other direction is a token that never stops working and never says so.
 *
 * The three shapes are spelled out rather than funnelled through `String()`,
 * because `new Date(String(1736899200000))` is the year 1736, not a timestamp.
 */
export function deadlinePassed(stored: unknown, now: number = Date.now()): boolean {
  const at = deadlineAt(stored);
  return at === null || at <= now;
}

/**
 * The same reading, kept rather than compared away.
 *
 * `deadlinePassed` answers the only question the route has: is this link still
 * a door? The panel that shows the owner their link has a second one — *for how
 * much longer?* — and it used to answer it with a sentence that said seven days
 * no matter what the row said.
 *
 * So the parse is the shared thing and the comparison is the thin part on top,
 * rather than a second `new Date(...)` written somewhere else against the same
 * column. That is the mistake `dayKey`'s docblock describes three of; this is
 * the one spelling for an instant, and now it has two callers.
 *
 * `null`, not NaN, for a value it can't read. NaN propagates: every arithmetic
 * on it is NaN and every comparison with it is false, so a caller subtracting
 * `now` from it gets a number of days that renders as "NaN days" or silently
 * takes a branch nobody chose. `null` has to be handled to be used at all.
 */
export function deadlineAt(stored: unknown): number | null {
  const at =
    stored instanceof Date ? stored.getTime()
    : typeof stored === "number" ? stored
    : typeof stored === "string" ? new Date(stored).getTime()
    : NaN;
  return Number.isFinite(at) ? at : null;
}

/**
 * Was a moment we wrote down written within the last `ms`?
 *
 * The other half of `deadlinePassed`, and a different reading for a reason.
 * That one reads a moment Postgres wrote, which arrives as an ISO string;
 * this one reads a moment *we* wrote, which arrives as `String(Date.now())` in
 * `localStorage` — and `new Date("1736899200000")` is not that moment, so the
 * two cannot share a parser. Storage hands back `string | null` and nothing
 * else, and every string it can hold has an answer here rather than an error.
 *
 * False for all four ways of not being one: absent, empty, unreadable, and
 * still to come. `Number` is what got this wrong twice — `Number(null)` and
 * `Number("")` are 0, which is a mark set at the epoch rather than the absence
 * of one, and `Number("corrupt")` is NaN, which is worse than either because
 * every comparison against it is false. `Date.now() - NaN > SNOOZE_MS` is
 * false, so the upgrade prompt read one unreadable byte as "dismissed" and was
 * never shown again — fail-closed on the only place the app asks to be paid,
 * one line above a `catch` that fails open.
 *
 * A mark from the future is a clock that moved, not a thing that happened.
 * Without that, a value a day ahead snoozes for eight days instead of seven,
 * and a value written in the year 2050 snoozes for good.
 *
 * `Number.isFinite` is, strictly, already implied by the two comparisons under
 * it: NaN fails both, `+Infinity` fails the first and `-Infinity` the second.
 * It stays because "false by way of NaN" is the exact reasoning that produced
 * the bug this function exists to close, and it should not be what a reader has
 * to reconstruct to believe the answer.
 */
export function writtenWithin(stored: unknown, ms: number, now: number = Date.now()): boolean {
  const raw = typeof stored === "string" ? stored.trim() : stored;
  const at = typeof raw === "number" ? raw : raw === "" || raw == null ? NaN : Number(raw);
  return Number.isFinite(at) && now - at >= 0 && now - at < ms;
}

/**
 * A stored day as a `Date`, or null when there isn't one.
 *
 * Noon, and local. `new Date("2026-09-19")` is UTC midnight, which prints as
 * the 18th for every reader west of Greenwich — the one bug this file exists to
 * keep out of the app, and it comes back the moment a screen wants to *print*
 * a day rather than compare it. Noon is far enough from either midnight that no
 * timezone and no DST jump can push the date either way.
 *
 * Through `dayKey`, so the columns that read back as a full timestamp are read
 * the same one way everything else reads them.
 */
export function dateFromKey(stored: unknown): Date | null {
  const key = dayKey(stored);
  if (key === "") return null;
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

/**
 * The day after a stored day, as a key. "" when there isn't one.
 *
 * Written for the calendar links (lib/calendar-link.ts), where Google reads the
 * end of an all-day event as exclusive — a one-day event ends the following
 * morning. It is calendar arithmetic over a day key, so it belongs next to the
 * rest of it rather than in the file that happens to need it.
 */
export function dayAfterKey(stored: unknown): string {
  const d = dateFromKey(stored);
  return d ? localDateKey(shiftDays(d, 1)) : "";
}

/** `from` moved `n` calendar days, forward for positive `n`. */
function shiftDays(from: Date, n: number): Date {
  const d = new Date(from);
  // setDate, not arithmetic on the timestamp: an hour is not always an hour and
  // a day is not always 24 of them. Same reason getNextReviewDate walks this way.
  d.setDate(from.getDate() + n);
  return d;
}

/** The local date key `n` days before `from`. */
export function daysBefore(from: Date, n: number): string {
  return localDateKey(shiftDays(from, -n));
}

/**
 * Consecutive study days ending today or yesterday.
 *
 * `days` are local date keys in any order.
 *
 * Yesterday anchors the streak on purpose. The walk this replaces compared the
 * newest session against today, so a user who hadn't studied *yet* today had
 * their whole streak read as zero — on the dashboard, the landing page and the
 * profile, which is everywhere someone lands when they come back. It snapped
 * to its real value the moment they opened a pack, which reads as the app
 * losing the streak and handing it back.
 *
 * Tomorrow is allowed to anchor it for a different reason. These keys are
 * written by a browser, in whatever calendar the student is standing in, and
 * read by whatever clock happens to be asking — which is not always the same
 * clock. The nightly reminder cron is the case that shipped: it runs at 14:00
 * UTC on a UTC process, and at that hour every timezone from UTC+10 east has
 * already turned the page. A student in Auckland who studies past midnight writes
 * *tomorrow's* key, the walk below read that as a session in the future, fell
 * through to `-1`, and answered 0 — so the one email in the product whose job
 * is to protect a forty-day streak went out telling them they didn't have one.
 * Someone who flies west meets the same thing on their own dashboard.
 *
 * One day ahead is the whole of the correction: no timezone is further from
 * any other than that. A key beyond it is a device with the wrong date, and
 * anchoring on one of those would pin the streak at 1 for as long as the row
 * lives, so they are dropped instead.
 *
 * One missed day is bridged rather than fatal — see the grace note in the walk
 * below for what that costs and why it is on by default rather than a flag:
 * the reminder cron, the dashboard and the home all name the same number, and a
 * streak that exists on one screen and not another is worse than either rule.
 *
 * Lives here rather than in lib/streak.ts because it's calendar arithmetic and
 * that is what this file is — and because the dashboard and the home page call
 * it directly, over rows they already hold, rather than reading
 * `study_sessions` a second time through `getStreak`.
 */
export const GRACE_WINDOW_DAYS = 7;

export function streakFromDays(days: string[], today: Date = new Date()): number {
  return walkStreak(days, today).streak;
}

/**
 * Whether the streak these days add up to is standing on yesterday's grace.
 *
 * True when today has no session yet, yesterday has none either, and the walk
 * bridged yesterday: the day before it was studied, so the number is still
 * there this morning only because one missed day a week is forgiven. That is
 * the one morning the home has something better to say than "keep your streak
 * alive", which reads the same to a student who never missed a day.
 *
 * It is the walk's own answer and not a second set of rules, so the sentence
 * and the number cannot disagree. Two things follow from that. The grace goes
 * to the newest gap first, so an older miss inside the same week does not take
 * yesterday's away: it is where the count stops instead, and the streak that
 * was held is the short one. And a day studied since, today or on a calendar
 * a day ahead of ours, makes this false, because the bridge is then behind a
 * session and nothing is being held for anyone.
 */
export function graceHeldYesterday(days: string[], today: Date = new Date()): boolean {
  return walkStreak(days, today).heldYesterday;
}

/**
 * The longest run of consecutive calendar days these days have ever held.
 *
 * `streakFromDays` answers "how many in a row, ending now", and that was the
 * only number the app could count, so the streak badges were handed the
 * current run: a student who had studied twelve days running and then missed
 * a weekend came back to a padlock on "Reach a 3-day streak". A badge is for
 * something that was done, and this is the number that says it was.
 *
 * `days` are day keys in any order, duplicates allowed (logStudySession can
 * write a day twice). No clock: the answer is the same whenever it is asked.
 * And no grace: a missed day ends a run here even where the walk above would
 * bridge it, so the callers take the larger of this and the current streak
 * and the badge never trails the flame.
 *
 * The step from one day to the next is `dayAfterKey`, calendar arithmetic over
 * the key, so a day that is 23 or 25 hours long is still one day.
 */
export function bestStreakFromDays(days: string[]): number {
  const unique = [...new Set(days.map(dayKey))].filter((d) => d !== "").sort();
  let best = 0;
  let run = 0;
  let previous = "";
  for (const day of unique) {
    run = previous !== "" && dayAfterKey(previous) === day ? run + 1 : 1;
    if (run > best) best = run;
    previous = day;
  }
  return best;
}

function walkStreak(days: string[], today: Date): { streak: number; heldYesterday: boolean } {
  const tomorrow = localDateKey(shiftDays(today, 1));
  // One entry per day, newest first. The check-then-insert in logStudySession
  // can write a day twice, and a duplicate would end the walk a day early.
  const unique = [...new Set(days)].filter((d) => d <= tomorrow).sort().reverse();
  if (unique.length === 0) return { streak: 0, heldYesterday: false };

  // Their calendar, when it disagrees with ours. Only ever one of the two:
  // anything above tomorrow is already gone, so this is the clock the student
  // was actually looking at when the newest of these rows was written.
  const anchor = unique[0] === tomorrow ? shiftDays(today, 1) : today;
  const studied = new Set(unique);

  let streak = 0;
  // Today is where the walk starts unless nothing has been studied yet today,
  // which is not a missed day — the day isn't over. That allowance is as old as
  // this function and the long note above is why.
  const start = studied.has(daysBefore(anchor, 0)) ? 0 : 1;
  let offset = start;
  // Whether the newest bridge is the day before an unstudied today, which is
  // the whole of what `graceHeldYesterday` reports.
  let heldYesterday = false;
  // Where the last bridged day sits, so a grace can be spent rather than had.
  let bridged: number | null = null;

  for (;;) {
    if (studied.has(daysBefore(anchor, offset))) {
      streak++;
      offset++;
      continue;
    }
    // One missed day does not end a streak, once a week. Nothing else about
    // this screen matters if the number it exists to protect is deleted by a
    // late shift or a flight, and 25 of the 37 students who have built a pack
    // never came back — the day after the first miss is exactly where they go.
    //
    // The grace is spent, not free: it bridges a run of exactly one day (a gap
    // of two is a streak that really did end), the day beyond it has to have
    // been studied, and it cannot be used again until a full week further back.
    // So an every-other-day habit reads as what it is rather than as an
    // unbroken streak, and two misses in a row never both count.
    const bridgeable =
      studied.has(daysBefore(anchor, offset + 1)) &&
      (bridged === null || offset - bridged > GRACE_WINDOW_DAYS);
    if (!bridgeable) break;
    if (bridged === null) heldYesterday = start === 1 && offset === 1;
    bridged = offset;
    // Not counted. The number is study days, never calendar days — a streak of
    // 12 may span 13 dates, and only one of those two is a claim about the
    // student.
    offset++;
  }
  return { streak, heldYesterday };
}

/**
 * Whether any of these study days falls inside the last `window` days.
 *
 * `days` are local date keys in any order — the same rows `streakFromDays`
 * walks, asked a coarser question: has this student been here lately at all.
 *
 * The reminder cron uses it to hold back mail to students who stopped studying
 * weeks ago. That is a deliverability decision rather than a product one, and
 * the reasoning is in `activeWindowDays` in lib/reminder-queue.ts.
 *
 * A window of 1 means today. Nothing is subtle about the arithmetic except the
 * two ends: `> daysBefore(today, window)` rather than `>=`, so 14 means the
 * fourteen days ending today and not fifteen of them; and tomorrow's key still
 * counts, because a browser east of this process writes one and
 * `streakFromDays` explains at length why refusing it is a bug rather than a
 * safeguard.
 */
export function studiedWithin(
  days: readonly string[],
  window: number,
  today: Date = new Date(),
): boolean {
  if (window <= 0) return false;
  const tomorrow = localDateKey(shiftDays(today, 1));
  const floor = daysBefore(today, window);
  return days.some((d) => d > floor && d <= tomorrow);
}
