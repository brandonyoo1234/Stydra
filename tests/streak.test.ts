/**
 * The streak walk.
 *
 * Streaks are the retention mechanic — the number is on the dashboard, the
 * landing page and the profile — so the failure that matters is showing zero
 * to someone who has one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { streakFromDays } from "../lib/dates";

/** A fixed local Wednesday, so the tests don't drift with the calendar. */
const TODAY = new Date(2026, 6, 27, 14, 30);
const day = (n: number) => {
  const d = new Date(TODAY);
  d.setDate(TODAY.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

test("no sessions is no streak", () => {
  assert.equal(streakFromDays([], TODAY), 0);
});

test("studying today starts a streak of one", () => {
  assert.equal(streakFromDays([day(0)], TODAY), 1);
});

test("consecutive days ending today count", () => {
  assert.equal(streakFromDays([day(0), day(1), day(2), day(3)], TODAY), 4);
});

test("a streak survives the morning before you've studied", () => {
  // The bug this file exists for: the walk compared the newest session against
  // today, so a user who hadn't opened a pack yet saw 0 instead of 30. It came
  // back the moment they studied, which reads as the app losing it and
  // handing it back.
  assert.equal(streakFromDays([day(1), day(2), day(3)], TODAY), 3);

  const thirty = Array.from({ length: 30 }, (_, i) => day(i + 1));
  assert.equal(streakFromDays(thirty, TODAY), 30);
});

test("a missed day ends the streak", () => {
  // Studied today, and the three days before last — the gap at day 1 stops it.
  assert.equal(streakFromDays([day(0), day(2), day(3), day(4)], TODAY), 1);
});

test("a gap older than yesterday is a broken streak, not a stale one", () => {
  assert.equal(streakFromDays([day(2), day(3), day(4)], TODAY), 0);
});

test("a duplicate day doesn't cut the streak short", () => {
  // logStudySession checks then inserts, so two tabs can write the same day.
  assert.equal(streakFromDays([day(0), day(0), day(1), day(2)], TODAY), 3);
});

test("rows in the wrong order still count", () => {
  // The query asks for newest first; nothing should depend on getting it.
  assert.equal(streakFromDays([day(2), day(0), day(3), day(1)], TODAY), 4);
});

test("the streak counts calendar days, not 24-hour windows", () => {
  // A session at 23:50 and the next at 00:10 is a two-day streak, and one at
  // 09:00 today after 22:00 yesterday is too — what matters is the date key.
  const lateNight = new Date(2026, 6, 27, 0, 10);
  assert.equal(streakFromDays(["2026-07-27", "2026-07-26"], lateNight), 2);
});

test("month and year boundaries don't break the walk", () => {
  const newYearsDay = new Date(2027, 0, 1, 9, 0);
  assert.equal(
    streakFromDays(["2027-01-01", "2026-12-31", "2026-12-30"], newYearsDay),
    3,
    "31 December to 1 January is consecutive"
  );

  const marchFirst = new Date(2028, 2, 1, 9, 0); // 2028 is a leap year
  assert.equal(
    streakFromDays(["2028-03-01", "2028-02-29", "2028-02-28"], marchFirst),
    3,
    "29 February exists in 2028"
  );
});
