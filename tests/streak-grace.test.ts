/**
 * The morning after a missed day.
 *
 * `streakFromDays` forgives one missed day a week and answers with a number,
 * and a number cannot say that it was forgiven. So the home told a student who
 * missed yesterday to "keep your 5-day streak alive" in the words it uses for
 * one who never missed, on the one morning the grace has something to show
 * for itself. `graceHeldYesterday` is the walk's own account of whether the
 * newest thing it did was carry yesterday.
 *
 * It is held to two things here: when it says yes, and that asking it changed
 * nothing about the number, which every other screen still reads.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { GRACE_WINDOW_DAYS, graceHeldYesterday, localDateKey, streakFromDays } from "../lib/dates";

const TODAY = new Date(2026, 9, 7, 9, 15);
const day = (n: number) => {
  const d = new Date(TODAY);
  d.setDate(d.getDate() - n);
  return localDateKey(d);
};
const days = (...offsets: number[]) => offsets.map(day);

test("studied five days, missed yesterday: the streak was held", () => {
  // The brief's seed: Oct 1 to 5, nothing on the 6th, today the 7th.
  const seed = days(6, 5, 4, 3, 2);
  assert.equal(graceHeldYesterday(seed, TODAY), true);
  assert.equal(streakFromDays(seed, TODAY), 5);
});

test("studied yesterday: nothing was held", () => {
  assert.equal(graceHeldYesterday(days(1), TODAY), false);
  assert.equal(graceHeldYesterday(days(3, 2, 1), TODAY), false);
});

test("a gap of two days is a streak that ended, and nothing holds it", () => {
  const seed = days(6, 5, 4, 3);
  assert.equal(graceHeldYesterday(seed, TODAY), false);
  assert.equal(streakFromDays(seed, TODAY), 0);
});

test("once today is studied the missed day is behind a session, not held", () => {
  // Same gap at yesterday, bridged all the same, and the number counts today.
  // What the student needs to hear now is that today counted.
  const seed = days(6, 5, 4, 3, 2, 0);
  assert.equal(graceHeldYesterday(seed, TODAY), false);
  assert.equal(streakFromDays(seed, TODAY), 6);
});

test("no days, and a lone day long ago, hold nothing", () => {
  assert.equal(graceHeldYesterday([], TODAY), false);
  assert.equal(graceHeldYesterday(days(40), TODAY), false);
});

test("a day written on a calendar one ahead of ours counts as today", () => {
  // The student's clock has turned the page and they have studied on it. The
  // walk anchors there, so its yesterday is our today and our today's gap is
  // behind a session.
  const seed = days(-1, 1, 2);
  assert.equal(graceHeldYesterday(seed, TODAY), false);
  assert.equal(streakFromDays(seed, TODAY), 3);
});

test("a bridge further back is not yesterday's", () => {
  // Studied yesterday; the miss is three days back. The number stands on a
  // grace, but not on one this morning has anything to say about.
  const seed = days(1, 2, 4, 5);
  assert.equal(graceHeldYesterday(seed, TODAY), false);
  assert.equal(streakFromDays(seed, TODAY), 4);
});

test("an older miss inside the week ends the count instead of taking yesterday's grace", () => {
  // Gaps at 1 and 4. The walk spends the grace on the newest gap, so
  // yesterday is the one that was held and the older gap is where the number
  // stops: 2, not 0 and not 3. The sentence carries that 2, which is why the
  // helper has to agree with the walk rather than keep rules of its own.
  const seed = days(2, 3, 5, 6);
  assert.ok(4 - 1 <= GRACE_WINDOW_DAYS);
  assert.equal(streakFromDays(seed, TODAY), 2);
  assert.equal(graceHeldYesterday(seed, TODAY), true);
});

test("the answer is true exactly when an unstudied today still shows a streak across an unstudied yesterday", () => {
  // Every pattern of the last twelve days, against the number itself. This is
  // the property the home leans on: "we held your N-day streak" is printed
  // with the walk's N, so it must never be said over a zero, and never be
  // withheld when the only thing keeping N above zero is the bridge.
  const SPAN = 12;
  let held = 0;
  for (let mask = 0; mask < 1 << SPAN; mask++) {
    const offsets: number[] = [];
    for (let i = 0; i < SPAN; i++) if (mask & (1 << i)) offsets.push(i);
    const seed = days(...offsets);
    const want =
      !offsets.includes(0) && !offsets.includes(1) && streakFromDays(seed, TODAY) > 0;
    const got = graceHeldYesterday(seed, TODAY);
    if (got !== want) assert.fail(`days ${offsets.join(",")}: held ${got}, expected ${want}`);
    if (got) held++;
  }
  // Half of the patterns with today and yesterday empty have the day before
  // studied: 2^(12-3).
  assert.equal(held, 1 << (SPAN - 3));
});

test("order and duplicates do not change the answer", () => {
  const seed = [day(2), day(5), day(2), day(3), day(6), day(4), day(4)];
  assert.equal(graceHeldYesterday(seed, TODAY), true);
});
