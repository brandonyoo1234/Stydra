/**
 * The paging helper that works around PostgREST's silent 1000-row cap.
 *
 * `complete` is the part worth pinning down. Callers use it to decide between
 * "here's your data" and "some of this is missing" — the whole reason the
 * helper exists is that the unpaginated select couldn't tell those apart.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchAllRows, PAGE_SIZE } from "../lib/paged";

/** A fake table of `total` rows that answers range requests, recording each. */
function table(total: number) {
  const ranges: [number, number][] = [];
  const build = (from: number, to: number) => {
    ranges.push([from, to]);
    const rows = [];
    for (let i = from; i <= Math.min(to, total - 1); i++) rows.push({ i });
    return Promise.resolve({ data: rows, error: null });
  };
  return { build, ranges };
}

test("a table that fits in one page costs exactly one request", async () => {
  const t = table(42);
  const { rows, complete, error } = await fetchAllRows(t.build);

  assert.equal(rows.length, 42);
  assert.equal(complete, true);
  assert.equal(error, null);
  assert.deepEqual(t.ranges, [[0, PAGE_SIZE - 1]]);
});

test("rows past the first thousand are fetched, in order, and not duplicated", async () => {
  // The bug this exists for: a plain select returns 1000 of these and no error,
  // so the caller computes on 1000 and believes it has 2350.
  const t = table(2350);
  const { rows, complete } = await fetchAllRows<{ i: number }>(t.build);

  assert.equal(rows.length, 2350);
  assert.equal(complete, true);
  assert.deepEqual(rows.map((r) => r.i).slice(0, 3), [0, 1, 2]);
  assert.equal(rows[rows.length - 1].i, 2349);
  assert.equal(new Set(rows.map((r) => r.i)).size, 2350, "no row is read twice");
  assert.deepEqual(t.ranges, [
    [0, 999],
    [1000, 1999],
    [2000, 2999],
  ]);
});

test("an exact multiple costs one extra empty request rather than guessing", async () => {
  // A full page might be the last one or might not — there's no way to know
  // without asking. Stopping early here would silently drop the tail whenever
  // a table happened to be a round number of pages long.
  const t = table(PAGE_SIZE);
  const { rows, complete } = await fetchAllRows(t.build);

  assert.equal(rows.length, PAGE_SIZE);
  assert.equal(complete, true);
  assert.equal(t.ranges.length, 2);
});

test("an empty table is complete, not a failure", async () => {
  const { rows, complete, error } = await fetchAllRows(table(0).build);
  assert.deepEqual(rows, []);
  assert.equal(complete, true);
  assert.equal(error, null);
});

test("a page that errors reports incomplete and hands back what it has", async () => {
  // Partial rows are still useful to a caller that would rather show something
  // — but only if it can tell they're partial, which is what `complete` is for.
  let call = 0;
  const { rows, complete, error } = await fetchAllRows<{ i: number }>(async (from, to) => {
    if (call++ === 1) return { data: null, error: { message: "connection reset" } };
    const out = [];
    for (let i = from; i <= to; i++) out.push({ i });
    return { data: out, error: null };
  });

  assert.equal(rows.length, PAGE_SIZE, "the page that succeeded is kept");
  assert.equal(complete, false);
  assert.deepEqual(error, { message: "connection reset" });
});

test("null data with no error is incomplete, not an empty table", async () => {
  // supabase-js returns { data: null, error: null } on some transport failures.
  // Reading that as "you have no cards" is exactly the silent wrong answer this
  // helper is meant to stop.
  const { rows, complete } = await fetchAllRows(async () => ({ data: null, error: null }));
  assert.deepEqual(rows, []);
  assert.equal(complete, false);
});

test("a query that never returns a short page stops instead of looping forever", async () => {
  let calls = 0;
  const { complete } = await fetchAllRows(async (from, to) => {
    calls++;
    const out = [];
    for (let i = from; i <= to; i++) out.push({ i });
    return { data: out, error: null };
  });

  assert.equal(complete, false, "hitting the page ceiling is not a complete read");
  assert.ok(calls <= 200, `stopped after ${calls} pages`);
});
