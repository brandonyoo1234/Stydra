/**
 * The calendar reminder is an event with a time, so it can ring.
 *
 * lib/calendar-link.ts built an all-day event: `dates=20261004/20261005`, a
 * banner at the top of a diary. For a student inside Instagram's browser that
 * link is the only reminder this app can set — no Push API, and mail from this
 * domain bounces — and a banner has nothing for an alert to hang off.
 *
 * So the builder writes fifteen minutes at the hour the student is studying
 * at, kept inside the waking day, and every caller gets it without changing.
 * The clock is passed in: these tests name the minute.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EARLIEST_HOUR,
  LATEST_HOUR,
  browserOffersCalendarFile,
  calendarFileHref,
  eventTimes,
  googleCalendarUrl,
  offersCalendarFile,
  reviewHour,
} from "../lib/calendar-link";
import { guardsAt, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const read = (rel: string) => withoutComments(readFileSync(join(import.meta.dirname, "..", rel), "utf8"));
const BLOCK = read("components/SessionNextSteps.tsx");

/** Local wall time on 1 October 2026. */
const at = (hour: number, minute: number) => new Date(2026, 9, 1, hour, minute, 0);
const dates = (url: string | null) => /[?&]dates=([^&]+)/.exec(url ?? "")?.[1] ?? "";

// ── the event has a time ──────────────────────────────────────────────

test("the review is fifteen minutes at the hour it was added, not a whole day", () => {
  const url = googleCalendarUrl(
    { title: "Review: Cell biology", day: "2026-10-04", details: "https://stydra.xyz/pack/12?study=1" },
    at(18, 30),
  );
  assert.equal(dates(url), "20261004T180000/20261004T181500");
  assert.notEqual(dates(url), "20261004/20261005", "the event is all-day again: a banner, and nothing to ring");
});

test("the time is floating: no Z and no zone, so it is 18:00 on the student's own wall", () => {
  const url = googleCalendarUrl({ title: "Review", day: "2026-10-04" }, at(18, 30)) ?? "";
  assert.doesNotMatch(dates(url), /Z/, "a UTC time moves the event by the student's offset");
  assert.doesNotMatch(url, /[?&]ctz=/, "a named zone moves it for a calendar set to another one");
  // The slash is still a slash: the reason the query is assembled by hand.
  assert.match(url, /[?&]dates=\d{8}T\d{6}\/\d{8}T\d{6}(&|$)/);
});

test("a late night and an early morning are moved inside the waking day", () => {
  const press = (h: number, m: number) => dates(googleCalendarUrl({ title: "Review", day: "2026-10-04" }, at(h, m)));
  assert.equal(press(23, 40), "20261004T210000/20261004T211500", "a 23:40 finish set an alarm for 23:00");
  assert.equal(press(6, 10), "20261004T080000/20261004T081500", "a 06:10 finish set an alarm for 06:00");
  assert.equal(press(0, 5), "20261004T080000/20261004T081500");
  // The edges themselves are kept, and so is everything between.
  assert.equal(press(8, 0), "20261004T080000/20261004T081500");
  assert.equal(press(21, 59), "20261004T210000/20261004T211500");
  assert.equal(press(14, 37), "20261004T140000/20261004T141500");
});

test("every hour of the day lands on an hour the event may start at", () => {
  for (let h = 0; h < 24; h++) {
    const hour = reviewHour(at(h, 59));
    assert.ok(hour >= EARLIEST_HOUR && hour <= LATEST_HOUR, `${h}:59 starts the event at ${hour}:00`);
    assert.equal(hour, Math.min(21, Math.max(8, h)));
  }
  assert.deepEqual([EARLIEST_HOUR, LATEST_HOUR], [8, 21]);
});

test("the event ends on the day it starts, fifteen minutes on", () => {
  for (let h = EARLIEST_HOUR; h <= LATEST_HOUR; h++) {
    const { start, end } = eventTimes("2026-12-31", h);
    assert.equal(start.slice(0, 9), "20261231T");
    assert.equal(end.slice(0, 9), "20261231T", "the end crossed midnight");
    assert.equal(Number(end.slice(9, 13)) - Number(start.slice(9, 13)), 15);
  }
});

test("a stored timestamp still lands on the day it falls on", () => {
  const url = googleCalendarUrl({ title: "Review", day: "2026-09-19T00:00:00+00:00" }, at(10, 0));
  assert.equal(dates(url), "20260919T100000/20260919T101500");
  assert.equal(googleCalendarUrl({ title: "Review", day: "soon" }, at(10, 0)), null);
});

test("an exam stays the whole day", () => {
  // An exam is a date. Fifteen minutes of "Exam" at the hour somebody finished
  // a deck would be a wrong fact in their diary.
  const url = googleCalendarUrl({ title: "Exam: Cell biology", day: "2026-10-04", allDay: true }, at(18, 30));
  assert.equal(dates(url), "20261004/20261005");
  const exam = BLOCK.indexOf('t("pack.calendarExamTitle"');
  assert.ok(exam >= 0);
  assert.match(BLOCK.slice(exam, BLOCK.indexOf("\n", exam)), /allDay: true/, "the exam is a fifteen-minute event");
});

test("no screen asks for a whole-day review", () => {
  // The four callers get the time through the builder — /continue and the
  // daily review through `reviewCalendarLink`, which calls it — and the only
  // `allDay` in the app is the exam's.
  for (const [rel, builder] of [
    ["app/signed-in-home.tsx", /googleCalendarUrl\(/],
    ["app/continue/page.tsx", /reviewCalendarLink\(/],
    ["components/ReviewSession.tsx", /reviewCalendarLink\(/],
  ] as const) {
    const code = read(rel);
    assert.match(code, builder, `${rel} no longer builds the link`);
    assert.doesNotMatch(code, /allDay/, `${rel} asks for an all-day review`);
  }
  assert.equal(BLOCK.split("allDay").length - 1, 1, "the pack summary's review is all-day");
});

// ── the calendar file's link ──────────────────────────────────────────

test("the file's link carries the day, the clamped hour, a title's name, the path and the language", () => {
  const href = calendarFileHref({ day: "2026-10-04", path: "/pack/12?study=1", locale: "ko" }, at(23, 40));
  assert.ok(href !== null);
  const url = new URL(href, "https://stydra.xyz");
  assert.equal(url.pathname, "/api/calendar");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    date: "2026-10-04",
    hour: "21",
    title: "review",
    path: "/pack/12?study=1",
    lang: "ko",
  });
});

test("no link for a day that is not one, or a path that is not ours", () => {
  const ok = { day: "2026-10-04", path: "/pack/12?study=1", locale: "en" };
  assert.equal(calendarFileHref({ ...ok, day: "soon" }, at(10, 0)), null);
  for (const path of ["//evil.com", "/\\evil.com", "https://evil.com/pack/1", "pack/12", ""]) {
    assert.equal(calendarFileHref({ ...ok, path }, at(10, 0)), null, `${JSON.stringify(path)} built a link`);
  }
});

// ── which browsers get the file ───────────────────────────────────────

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const SAFARI_IOS = `${IPHONE} Version/17.5 Mobile/15E148 Safari/604.1`;
const SAFARI_IPAD =
  "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const INSTAGRAM_IOS = `${IPHONE} Mobile/15E148 Instagram 331.0.0.36.90 (iPhone14,5; iOS 17_5; en_US)`;
const NOT_THE_FILE: [string, string][] = [
  ["Instagram on an iPhone", INSTAGRAM_IOS],
  ["Facebook on an iPhone", `${IPHONE} Mobile/15E148 [FBAN/FBIOS;FBAV/468.0.0.47.107;FBBV/604613559;FBDV/iPhone14,5]`],
  ["TikTok on an iPhone", `${IPHONE} Mobile/15E148 musical_ly_35.0.0 JsSdk/2.0 NetType/WIFI BytedanceWebview/d8a21c6`],
  ["Chrome on an iPhone", `${IPHONE} CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1`],
  ["Firefox on an iPhone", `${IPHONE} FxiOS/127.0 Mobile/15E148 Safari/605.1.15`],
  ["Edge on an iPhone", `${IPHONE} Version/17.0 EdgiOS/126.0.2592.86 Mobile/15E148 Safari/605.1.15`],
  ["the Google app on an iPhone", `${IPHONE} GSA/323.0.647062479 Mobile/15E148 Safari/604.1`],
  // Apps on no list of ours. Before the file existed these had the Google
  // link, which opens; a calendar file in a webview that cannot download is a
  // blank page. Safari has to say it is Safari, to the end of the string.
  ["NAVER on an iPhone", `${IPHONE} Mobile/15E148 NAVER(inapp; search; 2000; 12.8.5; 14PRO)`],
  ["NAVER on an iPhone, wearing Safari's string",
    `${SAFARI_IOS} NAVER(inapp; search; 2000; 12.8.5; 14PRO)`],
  ["an app's webview with no name on an iPhone", `${IPHONE} Mobile/15E148`],
  ["an app's webview with no name on an iPad",
    "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"],
  ["an app that names itself after Safari's string", `${SAFARI_IOS} SomeBank/4.2`],
  ["a browser on an iPhone that ends like Safari without Safari's Version", `${IPHONE} Mobile/15E148 Safari/604.1`],
  ["Chrome on Android",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"],
  ["Safari on a Mac",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15"],
  ["Chrome on Windows",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"],
];

test("Safari on an iPhone or iPad gets the file; an app's browser and everything else keeps Google", () => {
  assert.equal(offersCalendarFile(SAFARI_IOS, false), true, "Safari on an iPhone is sent to a Google sign-in");
  assert.equal(offersCalendarFile(SAFARI_IPAD, false), true);
  assert.equal(offersCalendarFile(SAFARI_IOS, true), false, "the installed app has no browser to hand a file to");
  for (const [name, ua] of NOT_THE_FILE) {
    assert.equal(offersCalendarFile(ua, false), false, `${name} is offered a file it cannot open`);
  }
});

// ── the screen ────────────────────────────────────────────────────────

/** `browserOffersCalendarFile`, run in a browser that says it is `userAgent`. */
function appleFileFor(userAgent: string, standalone = false): boolean {
  const before = {
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
    window: Object.getOwnPropertyDescriptor(globalThis, "window"),
  };
  // Safari says it is the installed app through `navigator.standalone`, not
  // the media query — the one the iOS line under this row reads too.
  Object.defineProperty(globalThis, "navigator", { value: { userAgent, standalone }, configurable: true });
  Object.defineProperty(globalThis, "window", { value: { matchMedia: () => ({ matches: false }) }, configurable: true });
  try {
    return browserOffersCalendarFile();
  } finally {
    for (const key of ["navigator", "window"] as const) {
      const was = before[key];
      if (was) Object.defineProperty(globalThis, key, was);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  }
}

test("the summary decides the link before first paint, from the browser it is in", () => {
  assert.match(
    BLOCK,
    /const \[appleFile\] = useState\(browserOffersCalendarFile\);/,
    "the block no longer decides the link in a lazy initializer, so the row can change after paint",
  );
  assert.equal(appleFileFor(SAFARI_IOS), true);
  assert.equal(appleFileFor(SAFARI_IOS, true), false);
  assert.equal(appleFileFor(INSTAGRAM_IOS), false);
});

test("on the phones that get the file, it replaces the Google review link in the same row", () => {
  assert.match(BLOCK, /const backPath = `\/pack\/\$\{packId\}\?study=1`;/, "the file does not open the deck");
  assert.match(
    BLOCK,
    /const review = next\s*\? reviewCalendarLink\(\s*\{[\s\S]{0,160}?day: next\.day, path: backPath, origin: SITE_ORIGIN, locale \},\s*appleFile,\s*\)\s*: null;/,
    "the file is not for the day the block names, or is offered to a browser that cannot read it",
  );
  const label = BLOCK.indexOf('t("pack.addReviewToAppleCalendar")');
  assert.ok(label >= 0, "the block never offers the file");
  const heads = guardsAt(BLOCK, label).map((h) => h.replace(/\s+/g, " ").trim());
  assert.ok(heads.some((h) => h.startsWith('review?.kind === "file" && (')), `the file's link is drawn without a file: ${heads.join(" | ")}`);
  // Inside the calendar row, so the sample and the in-app browsers that hide
  // that row hide this with it.
  assert.ok(heads.some((h) => h.startsWith("!sample && !inApp && (review || examUrl) && (")), heads.join(" | "));
  // One or the other, never both.
  const google = guardsAt(BLOCK, BLOCK.indexOf('t("pack.addReviewToCalendar")')).map((h) => h.replace(/\s+/g, " ").trim());
  assert.ok(google.some((h) => h.startsWith('review?.kind === "google" && (')),
    `both review links are drawn at once: ${google.join(" | ")}`);
});

test("the file's link is a 44px target that opens in this tab", () => {
  const anchor = tag(BLOCK, BLOCK.lastIndexOf("<a ", BLOCK.indexOf('t("pack.addReviewToAppleCalendar")')));
  assert.match(anchor, /href=\{review\.href\}/);
  assert.match(anchor, /\bmin-h-11\b/, "the one reminder this phone can set is a 20px line for a thumb");
  // A new tab for a file is a blank tab left behind the sheet.
  assert.doesNotMatch(anchor, /target=/);
  assert.doesNotMatch(anchor, /download/, "a download attribute files the event in Files instead of offering to add it");
});
