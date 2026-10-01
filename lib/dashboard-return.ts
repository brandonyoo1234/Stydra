import { calendarFileHref, googleCalendarUrl, offersCalendarFile } from "./calendar-link";
import { nextReviewAcross, type ScheduledReview } from "./next-review";
import { SITE_ORIGIN } from "./public-pages";
import type { QueuePack } from "./review-queue";
import { isInAppBrowser } from "./webview";

/**
 * What the dashboard says about coming back, on a day with nothing left to do.
 *
 * The phone's bottom nav sends Home to /dashboard, and so do sign-in and the
 * handoff out of Instagram's browser — so this is the screen a student is on
 * when they finish the day's cards. It said "come back tomorrow" whatever the
 * schedule held: a student whose cards were all rated easy has nothing until
 * next week, comes back tomorrow to an empty queue, and learns that the app
 * says things that are not so. The signed-in home at `/` has named the real
 * day since w34 and offered a calendar event and a reminder under it since
 * w35; a phone student rarely sees `/` again. These are the two decisions that
 * screen makes, as functions, so the dashboard makes the same ones.
 */

/**
 * The day to come back, or null when this screen has no business naming one.
 *
 * Three ways to null, each a sentence the hero would otherwise get wrong:
 *
 *  - **Cards to study today.** The Daily Review button is the day, and a line
 *    under it about Monday is a reason to leave it for Monday. `totalDue` is
 *    the number on that button — due cards and the never-seen ones together —
 *    so a library with an unopened deck is not "all clear" either.
 *  - **A schedule nobody finished reading.** The soonest card is not reliably
 *    in a prefix of `card_progress`, and a short pack list drops every row of
 *    the packs it missed; either way the day named would be later than the
 *    one the schedule holds. `queueWhole` is the same fact the ring and the
 *    review count already stand down for.
 *  - **A day that is not after today.** The hero has just said nothing is due,
 *    and "next review: today" under it is the screen contradicting itself.
 *    `nextReviewAcross` already drops the stale rows that could produce that;
 *    this is the belt for a schedule this screen cannot see.
 */
export function dashboardComeBack(
  packs: readonly QueuePack[],
  rows: readonly { pack_id: number; card_index: number; next_review?: string | null }[],
  today: string,
  day: { totalDue: number; queueWhole: boolean },
): ScheduledReview | null {
  if (day.totalDue > 0 || !day.queueWhole) return null;
  const next = nextReviewAcross(packs, rows, today);
  return next && next.day > today ? next : null;
}

/** The link that puts that day in a diary, and which diary it is. */
export type ComeBackCalendar = {
  /**
   * `file` is this app's own `/api/calendar` answer, opened in this tab;
   * `google` is a page on calendar.google.com, opened in a new one. The two
   * are drawn as different elements with different labels, so the caller needs
   * to know which it was handed.
   */
  kind: "file" | "google";
  href: string;
};

/**
 * The calendar link for that day in this browser, or null where there is none
 * worth drawing.
 *
 * Inside an app's browser there is none: Google signs nobody in there, so the
 * link is a login page, and the file cannot be downloaded — those students get
 * the way out to a real browser instead (components/BrowserHint.tsx), which
 * carries the day with it. Safari on an iPhone or iPad gets the file, because
 * there the Google link opens a sign-in for anyone whose diary is Apple's.
 * Everything else gets Google's. Which browser is which is
 * `offersCalendarFile`'s to say, not this function's.
 *
 * Back to `/review`, not to a pack: the count on the line is across every
 * pack, and the daily review is the screen that deals all of them. The Google
 * event carries the canonical origin, because the press happens days later and
 * quite possibly on the other device.
 */
export function comeBackCalendar(
  review: ScheduledReview,
  browser: { userAgent: string; standalone: boolean },
  words: { locale: string; title: string },
  now: Date = new Date(),
): ComeBackCalendar | null {
  if (isInAppBrowser(browser.userAgent)) return null;
  if (offersCalendarFile(browser.userAgent, browser.standalone)) {
    const file = calendarFileHref({ day: review.day, path: "/review", locale: words.locale }, now);
    if (file) return { kind: "file", href: file };
  }
  const google = googleCalendarUrl({ title: words.title, day: review.day, details: `${SITE_ORIGIN}/review` }, now);
  return google ? { kind: "google", href: google } : null;
}
