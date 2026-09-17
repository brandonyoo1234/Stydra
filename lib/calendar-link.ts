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
 */

/** The day after a YYYY-MM-DD key, or "" if that isn't one. */
export function dayAfter(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return "";
  // Date.UTC, and read back in UTC: a key is a bare calendar day with no
  // timezone in it, and parsing one into local time is how "the 1st" becomes
  // "the 31st" for everybody west of Greenwich. Month is 0-based going in;
  // the constructor does the roll-over, so 2026-02-28 → 2026-03-01 and leap
  // years are the platform's problem rather than this file's.
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  return d.toISOString().slice(0, 10);
}

/**
 * A Google Calendar "add this event" URL for one all-day event.
 *
 * `dates` is `YYYYMMDD/YYYYMMDD` and the end is **exclusive** — Google's own
 * spelling for an all-day event, so a one-day event ends on the following
 * morning. Ending it on its own day produces an event Google renders as
 * zero-length, which some clients then drop entirely.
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
export function googleCalendarUrl(event: {
  /** Event title, already translated. */
  title: string;
  /** Local YYYY-MM-DD key the event sits on. */
  day: string;
  /** Free text under the event — this app puts the link back to the pack in it. */
  details?: string;
}): string | null {
  const end = dayAfter(event.day);
  if (end === "") return null;
  const plain = (key: string) => key.replaceAll("-", "");
  const query = [
    "action=TEMPLATE",
    `text=${encodeURIComponent(event.title)}`,
    `dates=${plain(event.day)}/${plain(end)}`,
    ...(event.details ? [`details=${encodeURIComponent(event.details)}`] : []),
  ].join("&");
  return `https://calendar.google.com/calendar/render?${query}`;
}
