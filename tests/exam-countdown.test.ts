/**
 * The exam chip on the signed-in home picks one row out of a table keyed by
 * pack, and every way of picking the wrong one is visible on the first screen
 * of every visit: an exam that has already happened, an exam belonging to a
 * pack the student deleted, or a date nobody could parse rendered as "today".
 */

import test from "node:test";
import assert from "node:assert/strict";

import { nearestExam } from "../lib/exam-countdown";

/** A fixed local Monday, so these don't drift with the calendar. */
const NOW = new Date(2026, 8, 21, 9, 0);
const inDays = (n: number) => {
  const d = new Date(NOW);
  d.setDate(NOW.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const PACKS = [
  { id: 1, title: "Organic Chemistry" },
  { id: 2, title: "Anatomy" },
  { id: 3, title: "Statistics" },
];

test("no exams is no chip", () => {
  assert.equal(nearestExam([], PACKS, NOW), null);
});

test("the soonest future exam wins", () => {
  const rows = [
    { pack_id: 1, exam_date: inDays(20) },
    { pack_id: 2, exam_date: inDays(4) },
    { pack_id: 3, exam_date: inDays(9) },
  ];
  assert.deepEqual(nearestExam(rows, PACKS, NOW), { packId: 2, title: "Anatomy", days: 4 });
});

test("an exam today is zero days, not skipped", () => {
  const rows = [{ pack_id: 1, exam_date: inDays(0) }];
  assert.deepEqual(nearestExam(rows, PACKS, NOW), { packId: 1, title: "Organic Chemistry", days: 0 });
});

test("an exam that has been and gone is not counted down to", () => {
  // Nothing deletes the row when the day passes, so this is the common case
  // rather than the exotic one.
  const rows = [{ pack_id: 1, exam_date: inDays(-3) }];
  assert.equal(nearestExam(rows, PACKS, NOW), null);
});

test("a past exam doesn't hide a future one", () => {
  const rows = [
    { pack_id: 1, exam_date: inDays(-3) },
    { pack_id: 2, exam_date: inDays(6) },
  ];
  assert.deepEqual(nearestExam(rows, PACKS, NOW), { packId: 2, title: "Anatomy", days: 6 });
});

test("an exam whose pack this screen doesn't hold is dropped", () => {
  // A capped or partial pack read is a shorter list, and a countdown to a
  // title we can't print is not a sentence.
  const rows = [{ pack_id: 99, exam_date: inDays(2) }];
  assert.equal(nearestExam(rows, PACKS, NOW), null);
});

test("a garbled date is not an exam today", () => {
  // `getDaysUntilExam` answers 0 — meaning today — for anything it can't read.
  const rows = [{ pack_id: 1, exam_date: "not a date" }];
  assert.equal(nearestExam(rows, PACKS, NOW), null);
});

test("two exams on the same day pick the same one every render", () => {
  const rows = [
    { pack_id: 1, exam_date: inDays(5) },
    { pack_id: 2, exam_date: inDays(5) },
  ];
  assert.equal(nearestExam(rows, PACKS, NOW)?.title, "Anatomy");
  assert.equal(nearestExam([...rows].reverse(), PACKS, NOW)?.title, "Anatomy");
});

test("a timestamp column is read as the day it falls on", () => {
  const rows = [{ pack_id: 1, exam_date: `${inDays(3)}T00:00:00.000Z` }];
  assert.equal(nearestExam(rows, PACKS, NOW)?.days, 3);
});
