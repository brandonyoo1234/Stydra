/**
 * updateOrInsert with a composite match.
 *
 * tests/profile.test.ts covers the decision sequence through saveProfile,
 * which matches on one column. Exam dates match on two (user_id + pack_id),
 * and that is the case where getting the filter wrong is invisible: a write
 * that forgets pack_id succeeds, updates the wrong pack's date, and reports no
 * error at all.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { saveExamDate } from "../lib/profile";
import { fakeWriteClient, type Call } from "./fake-write-client";

/**
 * The statements aimed at `exam_dates`. A saved date is followed by one more,
 * on `card_progress`, that brings the pack's cards in before the exam — see
 * tests/exam-reschedule.test.ts, which owns it. These tests are about the
 * sequence that stores the date.
 */
const onExamDates = (calls: Call[]) => calls.filter((c) => c.table === "exam_dates");

test("an existing exam date is updated, filtered on both columns", () => {
  const { client, calls } = fakeWriteClient([{ data: [{ id: 7 }] }]);
  return saveExamDate(client, "user-1", 42, "2026-12-01").then(({ error }) => {
    assert.equal(error, null);
    assert.deepEqual(onExamDates(calls).map((c) => c.op), ["update"]);
    assert.equal(calls[0].table, "exam_dates");
    assert.deepEqual(calls[0].payload, { exam_date: "2026-12-01" });
    assert.deepEqual(
      calls[0].filters,
      [["user_id", "user-1"], ["pack_id", 42]],
      "both columns, or it overwrites another pack's date"
    );
  });
});

test("a first exam date for a pack is inserted with the match columns", async () => {
  const { client, calls } = fakeWriteClient([{ data: [] }, {}]);
  const { error } = await saveExamDate(client, "user-1", 42, "2026-12-01");

  assert.equal(error, null);
  assert.deepEqual(onExamDates(calls).map((c) => c.op), ["update", "insert"]);
  assert.deepEqual(calls[1].payload, { user_id: "user-1", pack_id: 42, exam_date: "2026-12-01" });
});

test("two tabs setting a date don't produce two rows", async () => {
  // The bug: this was a check-then-insert, and exam_dates has no unique
  // constraint. Two rows make the pack page's .single() read fail exactly as
  // it does for no rows, so the date reads back as never set and both the
  // countdown and the study plan disappear.
  const { client, calls } = fakeWriteClient([
    { data: [] },
    { error: { code: "23505", message: "duplicate key value violates unique constraint" } },
    { data: [{ id: 7 }] },
  ]);
  const { error } = await saveExamDate(client, "user-1", 42, "2026-12-01");

  assert.equal(error, null, "losing the race is not a failure — the row exists either way");
  assert.deepEqual(onExamDates(calls).map((c) => c.op), ["update", "insert", "update"]);
  assert.deepEqual(calls[2].filters, [["user_id", "user-1"], ["pack_id", 42]]);
  assert.deepEqual(calls[2].payload, { exam_date: "2026-12-01" });
});

test("a failed update is reported and never followed by an insert", async () => {
  const { client, calls } = fakeWriteClient([{ error: { code: "42501", message: "permission denied" } }]);
  const { error } = await saveExamDate(client, "user-1", 42, "2026-12-01");

  assert.equal(error?.code, "42501");
  assert.deepEqual(onExamDates(calls).map((c) => c.op), ["update"]);
  assert.equal(calls.length, 1, "and a date that was not stored reschedules nothing");
});
