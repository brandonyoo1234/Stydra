/**
 * The calendar file wherever a review's calendar link is drawn, and a slot
 * that has not already gone.
 *
 * The file with its alarm (lib/calendar-ics.ts) was offered on one screen of
 * four: the pack's summary. /continue — where a student lands in Safari after
 * leaving Instagram's browser, with no push — and the daily review's summary
 * gave the same iPhone Google's page, which there is a sign-in. And a review
 * due today was written at the hour the student was already in: 14:37 booked
 * 14:00, and 22:30 booked 21:00, both behind the clock with an alarm that had
 * already not rung.
 *
 * tests/calendar-link.test.ts holds the builders and the pack's summary;
 * tests/calendar-ics.test.ts holds the file. This holds the one decision the
 * three screens share.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EARLIEST_HOUR,
  LATEST_HOUR,
  calendarFileHref,
  calendarReturnPath,
  googleCalendarUrl,
  reviewCalendarLink,
  reviewSlot,
} from "../lib/calendar-link";
import { calendarFile } from "../lib/calendar-ics";
import { GET } from "../app/api/calendar/route";
import { SITE_ORIGIN } from "../lib/public-pages";
import { closeParen, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const read = (rel: string) => withoutComments(readFileSync(join(import.meta.dirname, "..", rel), "utf8"));

/** Local wall time on Friday 2 October 2026. */
const at = (hour: number, minute: number) => new Date(2026, 9, 2, hour, minute, 0);
const TODAY = "2026-10-02";
const TOMORROW = "2026-10-03";
const LATER = "2026-10-06";
const dates = (url: string | null) => /[?&]dates=([^&]+)/.exec(url ?? "")?.[1] ?? "";
const query = (href: string | null) => new URL(href ?? "", SITE_ORIGIN).searchParams;

const EVENT = { title: "Review: Stydra", day: LATER, path: "/review", origin: SITE_ORIGIN, locale: "ko" };

// ── one decision ──────────────────────────────────────────────────────

test("a browser that reads a calendar file gets the file, and every other gets Google's page", () => {
  const file = reviewCalendarLink(EVENT, true, at(18, 30));
  assert.equal(file?.kind, "file");
  assert.deepEqual(Object.fromEntries(query(file?.href ?? null)), {
    date: LATER,
    hour: "18",
    title: "review",
    path: "/review",
    lang: "ko",
  });
  assert.ok(file?.href.startsWith("/api/calendar?"), file?.href);

  const google = reviewCalendarLink(EVENT, false, at(18, 30));
  assert.equal(google?.kind, "google");
  const url = new URL(google?.href ?? "");
  assert.equal(url.origin + url.pathname, "https://calendar.google.com/calendar/render");
  assert.equal(url.searchParams.get("text"), "Review: Stydra");
  assert.equal(url.searchParams.get("details"), `${SITE_ORIGIN}/review`, "the event does not link back to the review");
  assert.equal(dates(google?.href ?? null), "20261006T180000/20261006T181500");
});

test("the file the link names is the one the route answers: an alarm, at the hour, back to the path", async () => {
  for (const path of ["/review", "/dashboard", "/pack/12?study=1", "/pack/3f2a-77"]) {
    const link = reviewCalendarLink({ ...EVENT, path }, true, at(18, 30));
    assert.equal(link?.kind, "file", `${path} is not offered as a file`);
    const res = await GET(new Request(`${SITE_ORIGIN}${link?.href}`));
    assert.equal(res.status, 200, `${path} is a link to a 400`);
    assert.match(res.headers.get("content-type") ?? "", /^text\/calendar/);
    const body = await res.text();
    assert.match(body, /\r\nBEGIN:VALARM\r\n[\s\S]*TRIGGER:PT0M\r\n/);
    assert.match(body, /\r\nDTSTART:20261006T180000\r\n/);
    assert.ok(body.includes(`\r\nURL:${SITE_ORIGIN}${path}\r\n`), body);
  }
});

test("a path the route would refuse is never offered as a file: the Google link stays", () => {
  // /continue's path arrives in a handoff. Before, the href was built for any
  // rooted path and the route then answered 400 for these.
  for (const path of ["/pack/é", "/pack/a b", `/pack/${"x".repeat(200)}`]) {
    assert.equal(calendarReturnPath(path), null, `${JSON.stringify(path)} is printed into a file`);
    assert.equal(calendarFileHref({ day: LATER, path, locale: "en" }, at(10, 0)), null);
    const asked = new URLSearchParams({ date: LATER, hour: "10", title: "review", path, lang: "en" });
    assert.equal(calendarFile(asked), null, `${JSON.stringify(path)} is answered`);
    const link = reviewCalendarLink({ ...EVENT, path }, true, at(10, 0));
    assert.equal(link?.kind, "google", `${JSON.stringify(path)} leaves an iPhone with a dead link or none`);
  }
  for (const path of ["//evil.com", "/\\evil.com", "https://evil.com/review", "review", ""]) {
    assert.equal(calendarReturnPath(path), null, `${JSON.stringify(path)} is a path of ours`);
    assert.equal(calendarFile(new URLSearchParams({ date: LATER, hour: "10", title: "review", path, lang: "en" })), null);
  }
  assert.equal(calendarReturnPath("/review"), "/review");
});

test("no link at all for a day that is not one", () => {
  assert.equal(reviewCalendarLink({ ...EVENT, day: "soon" }, true, at(10, 0)), null);
  assert.equal(reviewCalendarLink({ ...EVENT, day: "soon" }, false, at(10, 0)), null);
});

// ── a slot that has not gone ──────────────────────────────────────────

test("a review due today starts at the next hour, never the one already under way", () => {
  assert.deepEqual(reviewSlot(TODAY, at(14, 37)), { day: TODAY, hour: 15 });
  assert.deepEqual(reviewSlot(TODAY, at(14, 0)), { day: TODAY, hour: 15 });
  // Before the waking day: its first hour, which has not come.
  assert.deepEqual(reviewSlot(TODAY, at(6, 10)), { day: TODAY, hour: EARLIEST_HOUR });
  assert.deepEqual(reviewSlot(TODAY, at(20, 59)), { day: TODAY, hour: LATEST_HOUR });
  // Another day keeps the hour they are studying at.
  assert.deepEqual(reviewSlot(LATER, at(14, 37)), { day: LATER, hour: 14 });
});

test("once today's last hour has started, the review is tomorrow's", () => {
  assert.deepEqual(reviewSlot(TODAY, at(21, 0)), { day: TOMORROW, hour: LATEST_HOUR });
  assert.deepEqual(reviewSlot(TODAY, at(22, 30)), { day: TOMORROW, hour: LATEST_HOUR });
  // The last day of a month rolls into the next one.
  assert.deepEqual(reviewSlot("2026-10-31", new Date(2026, 9, 31, 23, 5)), { day: "2026-11-01", hour: LATEST_HOUR });
});

test("every same-day event either builder writes starts after the press", () => {
  for (let h = 0; h < 24; h++) {
    for (const m of [0, 1, 30, 59]) {
      const now = at(h, m);
      const start = (stamp: string) => {
        const [, y, mo, d, hh] = /^(\d{4})(\d{2})(\d{2})T(\d{2})0000$/.exec(stamp) ?? [];
        return new Date(Number(y), Number(mo) - 1, Number(d), Number(hh)).getTime();
      };
      const google = dates(googleCalendarUrl({ title: "Review", day: TODAY }, now)).split("/")[0];
      assert.ok(start(google) > now.getTime(), `Google's event at ${h}:${m} starts at ${google}`);
      const q = query(calendarFileHref({ day: TODAY, path: "/review", locale: "en" }, now));
      const file = `${q.get("date")?.replaceAll("-", "")}T${String(q.get("hour")).padStart(2, "0")}0000`;
      assert.ok(start(file) > now.getTime(), `the file's event at ${h}:${m} starts at ${file}`);
      assert.equal(file, google, "the two builders name different events for the same press");
      // And the route still answers it: the hour is one it accepts.
      assert.notEqual(calendarFile(q), null, `the file for ${h}:${m} is a 400`);
    }
  }
});

test("a same-day link is one string for the whole hour", () => {
  assert.equal(
    calendarFileHref({ day: TODAY, path: "/review", locale: "en" }, at(14, 2)),
    calendarFileHref({ day: TODAY, path: "/review", locale: "en" }, at(14, 59)),
  );
});

test("an exam stays on its own day, whatever the hour", () => {
  const url = googleCalendarUrl({ title: "Exam", day: TODAY, allDay: true }, at(22, 30));
  assert.equal(dates(url), "20261002/20261003");
});

// ── the three screens ─────────────────────────────────────────────────

const SCREENS = ["app/continue/page.tsx", "components/ReviewSession.tsx", "components/SessionNextSteps.tsx"];

test("each screen that offers a review to a calendar asks the one helper, of the browser it is in", () => {
  for (const rel of SCREENS) {
    const code = read(rel);
    assert.match(
      code,
      /const \[appleFile\] = useState\(browserOffersCalendarFile\);/,
      `${rel} does not ask what this browser does with a calendar file before first paint`,
    );
    const call = code.indexOf("reviewCalendarLink(", code.indexOf("const [appleFile]"));
    assert.ok(call >= 0, `${rel} builds the review's link itself`);
    const args = code.slice(call, closeParen(code, call + "reviewCalendarLink".length));
    assert.match(args, /,\s*appleFile,?\s*\)$/, `${rel} does not hand the helper the browser's answer: ${args}`);
    assert.match(args, /\blocale\b/, `${rel} writes the file's title in no language`);
  }
});

test("/continue and the daily review no longer send an iPhone straight to Google", () => {
  for (const rel of ["app/continue/page.tsx", "components/ReviewSession.tsx"]) {
    const code = read(rel);
    assert.doesNotMatch(code, /googleCalendarUrl/, `${rel} builds a Google link whatever the browser`);
    assert.doesNotMatch(code, /calendar\.google\.com/, rel);
  }
});

test("the daily review's event comes back to the review, and /continue's to where the handoff was going", () => {
  assert.match(read("components/ReviewSession.tsx"), /reviewCalendarLink\(\s*\{[\s\S]{0,160}?path: "\/review",\s*origin: SITE_ORIGIN,/);
  const page = read("app/continue/page.tsx");
  // A pack opens its study screen, as the pack's own summary sends it.
  assert.match(page, /const back = \/\^\\\/pack\\\/\[\^\/\?#\]\+\$\/\.test\(next\) \? `\$\{next\}\?study=1` : next;/);
  assert.match(page, /reviewCalendarLink\(\s*\{[\s\S]{0,160}?\bday, path: back, origin: SITE_ORIGIN, locale \}/);
});

test("on each screen the file is a 44px anchor in this tab, and Google's page still opens its own", () => {
  for (const rel of SCREENS) {
    const code = read(rel);
    const label = code.indexOf('t("pack.addReviewToAppleCalendar")');
    assert.ok(label >= 0, `${rel} never offers the file`);
    const anchor = tag(code, code.lastIndexOf("<a", label));
    assert.match(anchor, /^<a\s/, `${rel}: the file opens through something other than a plain anchor: ${anchor}`);
    assert.match(anchor, /\bmin-h-11\b/, `${rel}: the one reminder this phone can set is a 20px line for a thumb`);
    assert.doesNotMatch(anchor, /target=|download/, `${rel}: ${anchor}`);
    // One or the other: each label sits on its own kind.
    assert.match(code.slice(0, label), /kind === "file"/, `${rel} draws the file's label on the Google link`);
    const google = code.indexOf('t("pack.addReviewToCalendar")');
    assert.ok(google >= 0, `${rel} lost the Google link`);
    assert.match(tag(code, code.lastIndexOf("<NewTabLink", google)), /^<NewTabLink\s[\s\S]*href=\{(review|calendar)\.href\}/, rel);
  }
});
