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
import type { SupabaseClient } from "@supabase/supabase-js";
import { saveExamDate } from "../lib/profile";

type Result = { data?: unknown; error?: { code?: string; message: string } | null };
type Call = { op: "update" | "insert"; table: string; payload: Record<string, unknown>; filters: [string, unknown][] };

/**
 * A client that answers each write from `answers` in order and records the
 * filters it was given. `.eq()` chains, and the builder is thenable both at
 * `.select()` and at the end of the chain, so both shapes resolve.
 */
function fakeClient(answers: Result[]) {
  const calls: Call[] = [];
  let next = 0;

  const client = {
    from(table: string) {
      const build = (op: "update" | "insert", payload: Record<string, unknown>) => {
        const a = answers[next++] ?? { data: [], error: null };
        const settled = { data: a.data ?? null, error: a.error ?? null };
        const call: Call = { op, table, payload, filters: [] };
        calls.push(call);

        const chain = {
          eq(col: string, val: unknown) {
            call.filters.push([col, val]);
            return chain;
          },
          select: () => Promise.resolve(settled),
          then: (res: (v: Result) => unknown) => Promise.resolve(settled).then(res),
        };
        return chain;
      };
      return {
        update: (payload: Record<string, unknown>) => build("update", payload),
        insert: (payload: Record<string, unknown>) => build("insert", payload),
      };
    },
  } as unknown as SupabaseClient;

  return { client, calls };
}

test("an existing exam date is updated, filtered on both columns", () => {
  const { client, calls } = fakeClient([{ data: [{ id: 7 }] }]);
  return saveExamDate(client, "user-1", 42, "2026-12-01").then(({ error }) => {
    assert.equal(error, null);
    assert.deepEqual(calls.map((c) => c.op), ["update"]);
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
  const { client, calls } = fakeClient([{ data: [] }, {}]);
  const { error } = await saveExamDate(client, "user-1", 42, "2026-12-01");

  assert.equal(error, null);
  assert.deepEqual(calls.map((c) => c.op), ["update", "insert"]);
  assert.deepEqual(calls[1].payload, { user_id: "user-1", pack_id: 42, exam_date: "2026-12-01" });
});

test("two tabs setting a date don't produce two rows", async () => {
  // The bug: this was a check-then-insert, and exam_dates has no unique
  // constraint. Two rows make the pack page's .single() read fail exactly as
  // it does for no rows, so the date reads back as never set and both the
  // countdown and the study plan disappear.
  const { client, calls } = fakeClient([
    { data: [] },
    { error: { code: "23505", message: "duplicate key value violates unique constraint" } },
    { data: [{ id: 7 }] },
  ]);
  const { error } = await saveExamDate(client, "user-1", 42, "2026-12-01");

  assert.equal(error, null, "losing the race is not a failure — the row exists either way");
  assert.deepEqual(calls.map((c) => c.op), ["update", "insert", "update"]);
  assert.deepEqual(calls[2].filters, [["user_id", "user-1"], ["pack_id", 42]]);
  assert.deepEqual(calls[2].payload, { exam_date: "2026-12-01" });
});

test("a failed update is reported and never followed by an insert", async () => {
  const { client, calls } = fakeClient([{ error: { code: "42501", message: "permission denied" } }]);
  const { error } = await saveExamDate(client, "user-1", 42, "2026-12-01");

  assert.equal(error?.code, "42501");
  assert.deepEqual(calls.map((c) => c.op), ["update"]);
});
