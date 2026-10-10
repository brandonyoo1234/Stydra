/**
 * Two study days waiting, and the connection gives out between them. The day
 * that landed leaves the box; the one that did not stays in it. Every test of
 * a kept day had exactly one day queued, so "drop this day" and "drop the
 * days" passed the same suite — and the second one costs a streak.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeWriteClient, type Result } from "./fake-write-client";
import { flushOutbox } from "../lib/outbox-flush";
import { dropStudyDay, pending, queueStudyDay, readOutbox } from "../lib/rating-outbox";
import { SupabaseDeadlineError } from "../lib/supabase-deadline";

const stalled = (): Result => {
  const e = new SupabaseDeadlineError(15_000, "/rest/v1/study_sessions");
  return { error: { code: "", message: `${e.name}: ${e.message}` } };
};
let n = 0;
const user = () => `days-user-${++n}`;

test("dropping one day leaves the others where they were", () => {
  const userId = user();
  for (const day of ["2026-10-03", "2026-10-04", "2026-10-05"]) queueStudyDay(userId, day);
  dropStudyDay(userId, "2026-10-04");
  assert.deepEqual(readOutbox(userId).days, ["2026-10-03", "2026-10-05"]);
});

test("queueing a day twice keeps it once", () => {
  const userId = user();
  queueStudyDay(userId, "2026-10-03");
  queueStudyDay(userId, "2026-10-03");
  assert.deepEqual(readOutbox(userId).days, ["2026-10-03"]);
  assert.equal(pending(userId).days, 1, "the settings line would count one day of study as two");
});

test("a flush that lands the first day and loses the connection on the second keeps the second", async () => {
  const userId = user();
  queueStudyDay(userId, "2026-10-04");
  queueStudyDay(userId, "2026-10-03");
  // Day one: not on record, written. Day two: the read never comes back.
  const { client, calls } = fakeWriteClient([{ data: [] }, { data: null }, stalled()]);
  const result = await flushOutbox(client, userId);
  assert.deepEqual(result, { ratingsLeft: 0, daysLeft: 1, daysRecorded: ["2026-10-03"] });
  assert.deepEqual(readOutbox(userId).days, ["2026-10-04"], "the day that never reached the table left the box with the one that did");
  assert.equal(calls.length, 3);

  // And with the connection back, it lands.
  const back = fakeWriteClient([{ data: [] }, { data: null }]);
  assert.deepEqual(await flushOutbox(back.client, userId), { ratingsLeft: 0, daysLeft: 0, daysRecorded: ["2026-10-04"] });
});
