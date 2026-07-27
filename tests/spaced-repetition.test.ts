/**
 * The scheduling and countdown arithmetic behind every study screen.
 *
 * These had no tests, and one of them was wrong in a way that only shows up
 * away from UTC: the exam countdown mixed a UTC-parsed date with a local clock,
 * so the number a student saw depended on which side of Greenwich they were on.
 * Every case below pins a specific local wall-clock time for that reason.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getNextReviewDate,
  getDaysUntilExam,
  getReadinessScore,
} from "../lib/spaced-repetition";

/** A Date at a given LOCAL wall-clock time, whatever the host timezone is. */
function at(y: number, m: number, d: number, h = 12, min = 0): Date {
  return new Date(y, m - 1, d, h, min);
}

test("easy cards stretch out as they're recalled, hard cards always return tomorrow", () => {
  const now = at(2026, 7, 27);
  assert.equal(getNextReviewDate("easy", 0, now), "2026-07-30");
  assert.equal(getNextReviewDate("easy", 1, now), "2026-08-03");
  assert.equal(getNextReviewDate("easy", 2, now), "2026-08-10");
  assert.equal(getNextReviewDate("easy", 3, now), "2026-08-26");
  assert.equal(getNextReviewDate("easy", 99, now), "2026-08-26", "the 30-day step is the ceiling");

  assert.equal(getNextReviewDate("medium", 0, now), "2026-07-28");
  assert.equal(getNextReviewDate("medium", 1, now), "2026-07-30");
  assert.equal(getNextReviewDate("medium", 2, now), "2026-08-03");

  for (const count of [0, 1, 5, 40]) {
    assert.equal(getNextReviewDate("hard", count, now), "2026-07-28", "hard ignores review count");
  }
});

test("a due date late in the day is still the right calendar day", () => {
  // 23:30 plus one day is the next date, not two dates on. This is why the
  // interval is added with setDate rather than by adding milliseconds.
  assert.equal(getNextReviewDate("hard", 0, at(2026, 7, 27, 23, 30)), "2026-07-28");
  assert.equal(getNextReviewDate("hard", 0, at(2026, 7, 27, 0, 1)), "2026-07-28");
});

test("due dates roll over month and year ends", () => {
  assert.equal(getNextReviewDate("easy", 0, at(2026, 12, 30)), "2027-01-02");
  assert.equal(getNextReviewDate("easy", 2, at(2026, 2, 20)), "2026-03-06", "2026 is not a leap year");
  assert.equal(getNextReviewDate("easy", 2, at(2028, 2, 20)), "2028-03-05", "2028 is");
});

test("the exam countdown is zero on the day of the exam, at any hour", () => {
  // The bug: "2026-12-01" parses as UTC midnight while now is local, so west
  // of Greenwich this read -1 ("exam passed") in the morning and east of it
  // read 1 ("one day left") — on the exam day itself.
  for (const hour of [0, 1, 8, 12, 17, 23]) {
    assert.equal(
      getDaysUntilExam("2026-12-01", at(2026, 12, 1, hour)),
      0,
      `exam day should read 0 at ${hour}:00 local`
    );
  }
});

test("the evening before an exam still says one day left", () => {
  // What a student in Los Angeles saw instead was 0 — the countdown told them
  // the exam was today while they still had a night to study.
  assert.equal(getDaysUntilExam("2026-12-01", at(2026, 11, 30, 22, 45)), 1);
  assert.equal(getDaysUntilExam("2026-12-01", at(2026, 11, 30, 0, 5)), 1);
});

test("the countdown counts whole days forward and back", () => {
  const now = at(2026, 7, 27, 9);
  assert.equal(getDaysUntilExam("2026-07-30", now), 3);
  assert.equal(getDaysUntilExam("2026-08-27", now), 31);
  assert.equal(getDaysUntilExam("2026-07-26", now), -1, "yesterday's exam is past, not today");
  assert.equal(getDaysUntilExam("2026-06-27", now), -30);
});

test("a DST change inside the window doesn't cost or add a day", () => {
  // A 23-hour or 25-hour day makes an unrounded division land at 6.96 or 7.04.
  // Both must still be 7. In a UTC test runner these dates are ordinary days,
  // so this asserts the arithmetic, not the host's rules.
  assert.equal(getDaysUntilExam("2026-03-15", at(2026, 3, 8, 12)), 7);
  assert.equal(getDaysUntilExam("2026-11-08", at(2026, 11, 1, 12)), 7);
});

test("a timestamp or a junk exam date doesn't produce a nonsense countdown", () => {
  assert.equal(getDaysUntilExam("2026-12-01T00:00:00+00:00", at(2026, 12, 1, 9)), 0);
  // Not a date at all: 0 reads as "today", which shows the badge rather than
  // NaN, and NaN would fail every comparison the urgency styling makes.
  assert.equal(getDaysUntilExam("", at(2026, 12, 1)), 0);
  assert.equal(getDaysUntilExam("not a date", at(2026, 12, 1)), 0);
});

test("readiness weights easy full and medium half", () => {
  assert.equal(getReadinessScore(10, 10, 0), 100);
  assert.equal(getReadinessScore(10, 0, 10), 50);
  assert.equal(getReadinessScore(10, 5, 5), 75);
  assert.equal(getReadinessScore(10, 0, 0), 0);
  assert.equal(getReadinessScore(3, 1, 1), 50, "rounds");
});

test("readiness stays inside 0-100 when the counts disagree with the pack", () => {
  // Progress rows outlive a card that was removed from the pack, so the two
  // reads can disagree. Over 100% on a progress bar reads as a bug either way.
  assert.equal(getReadinessScore(4, 6, 2), 100);
  assert.equal(getReadinessScore(0, 5, 5), 0, "an empty pack is 0%, not divide-by-zero");
  assert.equal(getReadinessScore(-1, 5, 5), 0);
});
