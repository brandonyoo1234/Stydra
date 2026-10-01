/**
 * A day this app has written down, as a link that puts it in a real calendar.
 *
 * Spaced repetition had no delivery channel. The schedule was correct, stored
 * and read back on arrival — and nothing ever told a student it was time.
 * Everything downstream of a rating waited for them to come back on their own,
 * which is exactly what 25 of the first 37 accounts never did.
 *
 * Web push is the obvious channel and it is not this: it needs a service
 * worker, a subscription table, a sending key and a cron, and it is refused
 * outright by the browser that most of this app's readers are in. A Google
 * Calendar template link needs none of those things. It is a URL. The student
 * presses it, Google's own screen opens with the event filled in, and they
 * press Save — after which the reminder is theirs, on the device they already
 * look at, and it keeps working whatever happens to this app's push keys.
 *
 * No API, no OAuth, nothing stored: this file builds a string.
 *
 * It is imported by the screens, so nothing here may import a dictionary. The
 * file Apple's calendar reads is written in lib/calendar-ics.ts, for the route.
 */
import { dayAfterKey, dayKey, localDateKey } from "./dates";
import { isIOSAgent } from "./install-boot";
import { safeInternalPath } from "./safe-path";
import { isInAppBrowser } from "./webview";

/** The first and the last hour a review event may start at. */
export const EARLIEST_HOUR = 8;
export const LATEST_HOUR = 21;
/** How long the event is. It is a nudge to open a deck, not a booking. */
export const EVENT_MINUTES = 15;

/**
 * The hour a review event starts at: the hour the student is on this screen,
 * kept inside the waking day.
 *
 * The event used to be all-day, and an all-day event is a banner at the top of
 * a diary. For a student whose browser has no Push API this link is the only
 * reminder there is, so it has to be an event with a time, because a time is
 * what an alert hangs off.
 *
 * Which time is a guess, and the hour they studied at today is the best one
 * available: it is an hour they have shown they can study at. The clamp is for
 * the two ends where that stops being true. Somebody finishing at 23:40 does
 * not want a 23:00 alarm four days on, and somebody up at 06:10 before an exam
 * is not always up at six.
 *
 * The hour and not the minute, so the link is one string for the whole hour: a
 * render at 14:02 and a press at 14:37 name the same event.
 */
export function reviewHour(now: Date): number {
  return Math.min(LATEST_HOUR, Math.max(EARLIEST_HOUR, now.getHours()));
}

/**
 * The day and the hour a review event starts at, never earlier than now.
 *
 * `reviewHour` is the hour the student is on the screen, which is right for a
 * day that has not come: four days on, at the hour they studied today. It is
 * wrong for today. The daily review folds what is overdue into today, so a
 * session finished at 14:37 with a card still waiting wrote an event for
 * 14:00 — thirty-seven minutes ago, with an alarm that had already not rung.
 *
 * So today's event starts at the next hour, inside the same waking day; and
 * once the last one (21:00) has gone, it is tomorrow's, at the hour
 * `reviewHour` gives. Still the hour and never the minute, so the link stays
 * one string from 14:00 to 14:59.
 *
 * Only today is moved. A day already behind the clock is not a slot that
 * slipped — it is a date this app should not have been handed, and moving it
 * here would hide that.
 */
export function reviewSlot(day: string, now: Date): { day: string; hour: number } {
  if (day !== localDateKey(now)) return { day, hour: reviewHour(now) };
  const next = Math.max(EARLIEST_HOUR, now.getHours() + 1);
  if (next <= LATEST_HOUR) return { day, hour: next };
  return { day: dayAfterKey(day) || day, hour: reviewHour(now) };
}

const two = (n: number) => String(n).padStart(2, "0");

/**
 * `YYYYMMDDTHHMMSS` for both ends of the event, with no `Z` and no zone.
 *
 * That is iCalendar's floating time, and Google's template form reads it the
 * same way: 18:00 on the wall of whoever saves it. The day is a local day key
 * already (lib/dates.ts) and the student who presses is the student who is
 * reminded, so there is no zone to convert between — and naming one would move
 * the event for anyone whose calendar is set to a different zone than their
 * phone.
 *
 * The latest start is 21:00 and fifteen minutes on is still that evening, so
 * the end is on the start's day with no date arithmetic.
 */
export function eventTimes(day: string, hour: number): { start: string; end: string } {
  const plain = day.replaceAll("-", "");
  return { start: `${plain}T${two(hour)}0000`, end: `${plain}T${two(hour)}${two(EVENT_MINUTES)}00` };
}

/**
 * A Google Calendar "add this event" URL for one event.
 *
 * Timed unless told otherwise: fifteen minutes at `reviewHour(now)` on the day,
 * floating (see `eventTimes`). `allDay` is for a day that is not an appointment
 * with this app — an exam sits on its date, and a fifteen-minute "Exam" at nine
 * in the evening would be a wrong fact in somebody's diary.
 *
 * All-day `dates` is `YYYYMMDD/YYYYMMDD` and the end is **exclusive** —
 * Google's own spelling, so a one-day event ends on the following morning.
 * Ending it on its own day produces an event Google renders as zero-length,
 * which some clients then drop entirely.
 *
 * The query is assembled by hand rather than with `URLSearchParams`, for the
 * one field that must not be form-encoded: the slash between the two dates.
 * `/` is legal in a query string (RFC 3986) and is what Google documents;
 * `URLSearchParams` would write `%2F`, which is an extra thing to be right
 * about on a link this app cannot test in the wild. Every other value goes
 * through `encodeURIComponent`, which is what the titles need — they are
 * translated strings, and three of the ten locales are not in Latin script.
 *
 * `null` for a day that isn't a key. A calendar link built from a value we
 * could not read would open Google on an event dated nowhere.
 */
export function googleCalendarUrl(
  event: {
    /** Event title, already translated. */
    title: string;
    /** Local YYYY-MM-DD key the event sits on. */
    day: string;
    /** Free text under the event — this app puts the link back to the pack in it. */
    details?: string;
    /** The whole day rather than fifteen minutes of it. */
    allDay?: boolean;
  },
  now: Date = new Date(),
): string | null {
  // Both ends through lib/dates, so a column that reads back as a full
  // timestamp lands on the same day here as it does everywhere else in the app.
  const start = dayKey(event.day);
  const end = dayAfterKey(start);
  if (start === "" || end === "") return null;
  const plain = (key: string) => key.replaceAll("-", "");
  const slot = reviewSlot(start, now);
  const timed = eventTimes(slot.day, slot.hour);
  const dates = event.allDay ? `${plain(start)}/${plain(end)}` : `${timed.start}/${timed.end}`;
  const query = [
    "action=TEMPLATE",
    `text=${encodeURIComponent(event.title)}`,
    `dates=${dates}`,
    ...(event.details ? [`details=${encodeURIComponent(event.details)}`] : []),
  ].join("&");
  return `https://calendar.google.com/calendar/render?${query}`;
}

/**
 * The same review as a calendar file this app serves: `/api/calendar?…`.
 *
 * Google's link is a page on calendar.google.com, and on an iPhone whose diary
 * is Apple's it opens a Google sign-in. Safari there reads a `text/calendar`
 * answer as an event to add, alarm included, with no account anywhere.
 *
 * Nothing about the student goes in the URL: the day, the hour, which of our
 * own titles, the page to come back to and the language to write it in. The
 * route (app/api/calendar/route.ts) accepts nothing else, so the answer can be
 * cached and cannot be made to say something this app did not write.
 *
 * `null` on the same terms as the Google link, and for a path the route would
 * refuse (`calendarReturnPath`) — so a link this builds is a link that answers.
 */
export function calendarFileHref(
  event: {
    /** Local YYYY-MM-DD key the event sits on. */
    day: string;
    /** Where the event sends them back to: a rooted path on this site. */
    path: string;
    /** The language the title is written in. */
    locale: string;
  },
  now: Date = new Date(),
): string | null {
  const date = dayKey(event.day);
  const path = calendarReturnPath(event.path);
  if (date === "" || dayAfterKey(date) === "" || !path) return null;
  const slot = reviewSlot(date, now);
  const query = new URLSearchParams({
    date: slot.day,
    hour: String(slot.hour),
    title: "review",
    path,
    lang: event.locale,
  });
  return `/api/calendar?${query.toString()}`;
}

/** Longer than any path this app links to, and short enough to fold in three lines. */
const MAX_PATH = 200;

/**
 * A path the calendar file may send somebody back to, or `null`.
 *
 * `safeInternalPath` first: it is what refuses `//evil.com` and `/\evil.com`,
 * which a browser reads as another host. Then stricter than a redirect needs,
 * because the route prints this value into a file: unchanged by the check,
 * printable ASCII with no space and no backslash, so there is nothing in it
 * for a calendar to read as a second line.
 *
 * Here and not in lib/calendar-ics.ts because both ends ask it: the route, of
 * a query a stranger may have written; and the screens, before they offer the
 * file — /continue's path arrives in a handoff, and a link to a 400 on the
 * one phone with no other reminder is worse than the Google link it replaced.
 */
export function calendarReturnPath(value: string): string | null {
  const path = safeInternalPath(value);
  if (!path || path !== value || path.length > MAX_PATH) return null;
  if (!/^[\x21-\x7E]+$/.test(path) || path.includes("\\")) return null;
  return path;
}

/**
 * The review as the link this browser can use: the calendar file where
 * `file` says the browser turns one into an event, Google's page anywhere
 * else — and Google's page too when the file cannot be built for this path,
 * so there is always the link there was.
 *
 * One place, because the choice was made on one screen of four: the pack's
 * summary gave an iPhone the file with its alarm, and /continue and the daily
 * review's summary gave the same phone a Google sign-in. /continue is where a
 * student lands after leaving Instagram's browser for Safari, with no push.
 *
 * `file` is `browserOffersCalendarFile()`, read once in a lazy initialiser.
 * `kind` tells the screen which label to draw and whether to open a tab: the
 * file is a plain anchor in this tab (Safari draws its sheet over the page; a
 * new tab would be a blank one left behind it).
 */
export function reviewCalendarLink(
  event: {
    /** Event title for Google, already translated. The file writes its own. */
    title: string;
    /** Local YYYY-MM-DD key the event sits on. */
    day: string;
    /** Where the event sends them back to: a rooted path on this site. */
    path: string;
    /** This site's origin, which the Google link's details put before `path`. */
    origin: string;
    /** The language the file's title is written in. */
    locale: string;
  },
  file: boolean,
  now: Date = new Date(),
): { href: string; kind: "file" | "google" } | null {
  const fileHref = file ? calendarFileHref({ day: event.day, path: event.path, locale: event.locale }, now) : null;
  if (fileHref) return { href: fileHref, kind: "file" };
  const google = googleCalendarUrl({ title: event.title, day: event.day, details: `${event.origin}${event.path}` }, now);
  return google ? { href: google, kind: "google" } : null;
}

/**
 * `offersCalendarFile`, asked of the browser this is running in; `false` on
 * the server. For `useState(browserOffersCalendarFile)`: decided before first
 * paint, so the row is drawn once, as the link it is going to stay.
 *
 * Safari says it is the installed app through `navigator.standalone`, the
 * rest through the media query.
 */
export function browserOffersCalendarFile(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  return offersCalendarFile(
    navigator.userAgent,
    window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true,
  );
}

/**
 * Is this a browser that turns a calendar file into an event?
 *
 * Safari on an iPhone or iPad, in a tab. Three things it is not:
 *
 *  - An app's browser (lib/webview.ts). Instagram's and TikTok's cannot
 *    download, so the file would be a blank page with no way back.
 *  - The installed app. A standalone window has no browser to hand a file to,
 *    and the Google link there opens a sheet that closes.
 *  - Another browser on iOS. Chrome, Firefox, Edge, Opera and the Google app
 *    each do their own thing with a download, and somebody who chose Chrome on
 *    an iPhone is the reader the Google link is already right for.
 *
 * A Mac stays on the Google link as well: there the file lands in Downloads,
 * and a file in Downloads is not an event.
 *
 * Those three are lists, and a list only knows the apps somebody wrote down.
 * NAVER's browser, a bank's, a bare WKWebView with no name at all: none is on
 * one, and each had the Google link before this function existed. So Safari
 * has to say it is Safari as well — `SAFARI_ITSELF` — and anything that does
 * not keeps the link it had.
 */
export function offersCalendarFile(userAgent: string, standalone: boolean): boolean {
  return (
    isIOSAgent(userAgent) &&
    !standalone &&
    !isInAppBrowser(userAgent) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\//.test(userAgent) &&
    SAFARI_ITSELF.test(userAgent)
  );
}

/**
 * How Safari on an iPhone or iPad ends its user agent, and nothing after it:
 * `Version/17.5 Mobile/15E148 Safari/604.1`.
 *
 * A WKWebView an app left alone stops at `Mobile/15E148`, with neither the
 * `Version/` nor the `Safari/`. An app that copies Safari's whole string puts
 * its own name after it — `… Safari/604.1 NAVER(inapp; search; …)` — which is
 * what the `$` is for.
 */
const SAFARI_ITSELF = /\bVersion\/[\d.]+ Mobile\/\w+ Safari\/[\d.]+$/;
