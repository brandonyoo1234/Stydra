/**
 * The next review as a calendar file: what `/api/calendar` answers with.
 *
 * lib/calendar-link.ts says why a calendar event is the reminder for a student
 * whose browser has no Push API. Its Google link is a page on
 * calendar.google.com; this is the same event for a phone whose diary is
 * Apple's, where that page is a Google sign-in. Safari reads a `text/calendar`
 * answer as an event to add, and unlike the template link the file can carry
 * its own alarm.
 *
 * Server-side only — it imports all ten dictionaries, which is exactly what
 * lib/i18n/index.ts exists to keep out of the browser's bundle.
 *
 * **Everything in the file is ours or is checked.** The request is a day, an
 * hour, the name of one of our own titles, a path on this site and a language.
 * No free text, on purpose: a `?title=` that printed its value would let
 * anybody mint a link on this domain that puts their sentence, with an alarm,
 * in somebody's diary. So the pack's name is not in the event (the Google link
 * can carry it because that URL is built in the student's own browser and goes
 * to Google); the title is the one /continue and the daily review already use.
 *
 * No account either. There is no user id in the request or the answer, nothing
 * is read from a cookie and nothing reaches the database, so the answer is a
 * pure function of the URL and can be cached by anyone.
 */
import { createHash } from "node:crypto";
import { EARLIEST_HOUR, LATEST_HOUR, eventTimes } from "./calendar-link";
import { LOCALES, type Locale } from "./i18n/config";
import type { Dictionary } from "./i18n/dictionaries/en";
import en from "./i18n/dictionaries/en";
import es from "./i18n/dictionaries/es";
import fr from "./i18n/dictionaries/fr";
import pt from "./i18n/dictionaries/pt";
import de from "./i18n/dictionaries/de";
import hi from "./i18n/dictionaries/hi";
import zh from "./i18n/dictionaries/zh";
import ja from "./i18n/dictionaries/ja";
import ko from "./i18n/dictionaries/ko";
import si from "./i18n/dictionaries/si";
import { dayKey } from "./dates";
import { SITE_NAME, SITE_ORIGIN } from "./public-pages";
import { safeInternalPath } from "./safe-path";

const DICTIONARIES: Record<Locale, Dictionary> = { en, es, fr, pt, de, hi, zh, ja, ko, si };

/**
 * The titles a request may ask for, by name.
 *
 * One today. A name rather than a sentence is the whole of the defence in the
 * header, and it is a table so that the second title is a line here and not a
 * second idea about what the query may hold.
 */
const TITLES = {
  review: (d: Dictionary) => d.pack.calendarReviewTitle.replaceAll("{pack}", SITE_NAME),
} as const satisfies Record<string, (d: Dictionary) => string>;

/** Every parameter the route reads. Anything else in the query is a 400. */
const PARAMS = ["date", "hour", "title", "path", "lang"] as const;

/** Longer than any path this app links to, and short enough to fold in three lines. */
const MAX_PATH = 200;

/** The file's name in a download sheet, for the browsers that show one. */
export const CALENDAR_FILENAME = "stydra-review.ics";

/**
 * A day that exists, as a key.
 *
 * `Date` is the wrong judge of a day on its own — it reads 2026-02-31 as the
 * third of March — so the key has to survive the round trip. UTC both ways:
 * this asks whether the day is on the calendar, not where anybody is.
 */
function realDay(value: string): string | null {
  // lib/dates.ts has the one reading of a day key; a key and nothing after it.
  const key = dayKey(value);
  if (key === "" || key !== value) return null;
  const [y, mo, d] = key.split("-").map(Number);
  if (y < 2020 || y > 2099) return null;
  const at = new Date(Date.UTC(y, mo - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === mo - 1 && at.getUTCDate() === d ? value : null;
}

/**
 * The page the event sends them back to, as a whole URL on this site.
 *
 * `safeInternalPath` first: it is what refuses `//evil.com` and `/\evil.com`,
 * which a browser reads as another host. Then stricter than a redirect needs,
 * because this value is printed into a file: printable ASCII with no space and
 * no backslash, so there is nothing in it for a calendar to read as a second
 * line, and the parsed result has to still be on our origin.
 */
function returnUrl(value: string): string | null {
  const path = safeInternalPath(value);
  if (!path || path !== value || path.length > MAX_PATH) return null;
  if (!/^[\x21-\x7E]+$/.test(path) || path.includes("\\")) return null;
  try {
    const url = new URL(`${SITE_ORIGIN}${path}`);
    return url.origin === SITE_ORIGIN ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * RFC 5545 §3.3.11: a TEXT value's backslash, semicolon and comma are escaped,
 * and a line break is the two characters `\n`. Backslash first, or it would
 * escape the escapes. Other control characters have no spelling and are
 * dropped.
 */
export function icsText(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[\u0000-\u001F\u007F]/g, "");
}

const BYTES = new TextEncoder();

/**
 * RFC 5545 §3.1: no line longer than 75 octets, and a longer one continues on
 * the next line after a single space.
 *
 * Octets and not characters — a Sinhala title is three bytes a letter, so 75
 * characters of it is 225 octets — and cut between code points, never inside
 * one: the RFC allows a cut mid-character and Apple's parser has not always
 * put the halves back together.
 */
export function foldLine(line: string): string {
  const out: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const bytes = BYTES.encode(ch).length;
    // A continuation line spends one of its 75 octets on the leading space.
    if (size + bytes > 75) {
      out.push(current);
      current = " ";
      size = 1;
    }
    current += ch;
    size += bytes;
  }
  out.push(current);
  return out.join("\r\n");
}

/**
 * The calendar file for a request's query, or `null` for a query this app did
 * not write.
 *
 * `null` rather than a repaired answer, on every branch: a parameter missing,
 * given twice or unknown, a day that is not on the calendar, an hour outside
 * the ones `reviewHour` can produce, a title or a language we do not have, a
 * path that is not ours. The link is only ever built by `calendarFileHref`, so
 * a query that fails any of these was written by somebody else.
 */
export function calendarFile(query: URLSearchParams): string | null {
  const keys = [...query.keys()];
  if (keys.length !== PARAMS.length || PARAMS.some((p) => query.getAll(p).length !== 1)) return null;

  const date = realDay(query.get("date") ?? "");
  const hourText = query.get("hour") ?? "";
  const hour = /^\d{1,2}$/.test(hourText) ? Number(hourText) : NaN;
  const title = query.get("title") ?? "";
  const lang = query.get("lang") ?? "";
  const url = returnUrl(query.get("path") ?? "");

  if (!date || !url) return null;
  if (!(hour >= EARLIEST_HOUR && hour <= LATEST_HOUR)) return null;
  if (!Object.hasOwn(TITLES, title)) return null;
  if (!(LOCALES as readonly string[]).includes(lang)) return null;

  const summary = TITLES[title as keyof typeof TITLES](DICTIONARIES[lang as Locale]);
  const { start, end } = eventTimes(date, hour);
  // The same request names the same event, so pressing the link twice updates
  // the first event instead of adding a second. A hash of the request and
  // nothing else: there is no account here to put in it.
  const uid = createHash("sha256").update([date, hour, title, lang, url].join("\n")).digest("hex").slice(0, 32);

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Stydra//Review reminder//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}@${new URL(SITE_ORIGIN).host}`,
    // Required, and in UTC. The event's own day rather than the clock, so the
    // answer is the same bytes every time and a cache can hold it.
    `DTSTAMP:${date.replaceAll("-", "")}T000000Z`,
    // Floating: no Z and no TZID. See `eventTimes`.
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${icsText(summary)}`,
    `DESCRIPTION:${icsText(url)}`,
    `URL:${url}`,
    // What the all-day event never had, and the reason for the file: an alert
    // at the moment the event starts.
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(summary)}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  // CRLF after every line, the last included (RFC 5545 §3.1).
  return lines.map((line) => `${foldLine(line)}\r\n`).join("");
}
