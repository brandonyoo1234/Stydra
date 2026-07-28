/**
 * The paging helper that works around PostgREST's silent 1000-row cap.
 *
 * `complete` is the part worth pinning down. Callers use it to decide between
 * "here's your data" and "some of this is missing" — the whole reason the
 * helper exists is that the unpaginated select couldn't tell those apart.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchAllPages, fetchAllRows, MAX_PAGES, PAGE_SIZE } from "../lib/paged";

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

// ── the page-counted variant ──────────────────────────────────────────
//
// Supabase's auth admin takes { page, perPage } and counts from one, so the
// read of every account can't go through fetchAllRows. It had a hand-rolled
// loop instead, which broke on error and told nobody.

/** A fake paged endpoint of `total` items, recording the pages asked for. */
function pages(total: number, perPage = PAGE_SIZE) {
  const asked: number[] = [];
  const build = (page: number) => {
    asked.push(page);
    const start = (page - 1) * perPage;
    const out = [];
    for (let i = start; i < Math.min(start + perPage, total); i++) out.push({ i });
    return Promise.resolve({ data: out, error: null });
  };
  return { build, asked };
}

test("the page-counted read asks for page one, not page zero", async () => {
  // Off by one here silently drops the first page of accounts, and a 0-based
  // request against a 1-based API is not an error — it's just the wrong page.
  const p = pages(5, 10);
  const { rows } = await fetchAllPages<{ i: number }>(p.build, 10);

  assert.deepEqual(p.asked, [1]);
  assert.deepEqual(
    rows.map((r) => r.i),
    [0, 1, 2, 3, 4]
  );
});

test("every page is read, in order, and none twice", async () => {
  const p = pages(25, 10);
  const { rows, complete } = await fetchAllPages<{ i: number }>(p.build, 10);

  assert.equal(complete, true);
  assert.deepEqual(p.asked, [1, 2, 3]);
  assert.equal(rows.length, 25);
  assert.equal(rows[0].i, 0);
  assert.equal(rows[24].i, 24);
  assert.equal(new Set(rows.map((r) => r.i)).size, 25, "an item was read twice");
});

test("a page-counted read of an exact multiple asks once more rather than guessing", async () => {
  const p = pages(20, 10);
  const { rows, complete } = await fetchAllPages(p.build, 10);

  assert.equal(rows.length, 20, "the tail was dropped");
  assert.equal(complete, true);
  assert.deepEqual(p.asked, [1, 2, 3]);
});

test("a first page that fails is not an empty account list", async () => {
  // The bug, exactly: this used to come back as zero users and a cheerful
  // 200. Nobody gets a reminder and the run looks like a quiet day.
  const { rows, complete, error } = await fetchAllPages(async () => ({
    data: null,
    error: { message: "connection reset" },
  }));

  assert.deepEqual(rows, []);
  assert.equal(complete, false, "an unreadable list must not pass for an empty one");
  assert.deepEqual(error, { message: "connection reset" });
});

test("a later page that fails keeps the accounts already read and says so", async () => {
  let call = 0;
  const { rows, complete } = await fetchAllPages<{ i: number }>(async (page) => {
    if (call++ === 1) return { data: null, error: { message: "timeout" } };
    const out = [];
    for (let i = (page - 1) * 10; i < page * 10; i++) out.push({ i });
    return { data: out, error: null };
  }, 10);

  assert.equal(rows.length, 10, "the page that succeeded is kept");
  assert.equal(complete, false);
});

test("the page-counted read defaults to the same page size as the row-counted one", async () => {
  // Callers pass it explicitly so the size they ask the API for and the size
  // the helper compares against are one token — but the default has to agree
  // too, or a caller that omits it pages one item at a time.
  const p = pages(5);
  const { rows, complete } = await fetchAllPages<{ i: number }>(p.build);

  assert.deepEqual(p.asked, [1], "a page under the default size is the last page");
  assert.equal(complete, true);
  assert.equal(rows.length, 5);
});

test("a page-counted read with no items is complete, not a failure", async () => {
  const { rows, complete, error } = await fetchAllPages(pages(0, 10).build, 10);
  assert.deepEqual(rows, []);
  assert.equal(complete, true);
  assert.equal(error, null);
});

test("null data with no error is incomplete for the page-counted read too", async () => {
  const { rows, complete } = await fetchAllPages(async () => ({ data: null, error: null }));
  assert.deepEqual(rows, []);
  assert.equal(complete, false);
});

test("a page-counted read that never runs short stops instead of looping forever", async () => {
  let calls = 0;
  const { complete } = await fetchAllPages(async () => {
    calls++;
    return { data: [{ i: calls }], error: null };
  }, 1);

  assert.equal(complete, false, "hitting the page ceiling is not a complete read");
  assert.equal(calls, MAX_PAGES, `stopped after ${calls} pages`);
});

test("both helpers stop at the same ceiling", async () => {
  // One number, so raising the limit for one read can't quietly leave the
  // other one truncating at the old one.
  assert.equal(MAX_PAGES, 200);
});
