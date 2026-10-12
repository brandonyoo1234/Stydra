/**
 * The paging helper that works around PostgREST's silent 1000-row cap.
 *
 * Two things are worth pinning down. `complete` is the first: callers use it to
 * decide between "here's your data" and "some of this is missing" — the whole
 * reason the helper exists is that the unpaginated select couldn't tell those
 * apart.
 *
 * The order is the second, and it is not cosmetic. Offset paging asks the same
 * question twice and assumes the two answers line up, and Postgres promises no
 * order without an ORDER BY. A row rewritten between page one and page two
 * moves to the back of the heap and pulls everything behind it forward a place,
 * so the row on the boundary is never returned. The last test here does exactly
 * that to a fake table and watches the row vanish.
 *
 * The third is which key the callers choose, and that one can only be checked
 * by reading the source. The helper takes the order as an argument, so the
 * compiler makes every caller name one — but it cannot tell `id` from a column
 * with ties, and a key with ties only moves the problem into the ties. The last
 * test here reads every call site and insists on the primary key.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chunkIds, fetchAllIn, fetchAllPages, fetchAllRows, ID_CHUNK, MAX_PAGES, PAGE_SIZE,
  type PagedQuery,
} from "../lib/paged";
import { closeParen, skipString, sources, src, typeArgsEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** A PagedQuery whose `range` is whatever a test needs it to be. */
function query<T>(
  range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): PagedQuery<T> {
  const q: PagedQuery<T> = { order: () => q, range };
  return q;
}

/** A fake table of `total` rows, recording every range and every order asked for. */
function table(total: number) {
  const ranges: [number, number][] = [];
  const orders: string[] = [];
  const build = () => {
    const q: PagedQuery<{ i: number }> = {
      order(column) { orders.push(column); return q; },
      range(from, to) {
        ranges.push([from, to]);
        const rows = [];
        for (let i = from; i <= Math.min(to, total - 1); i++) rows.push({ i });
        return Promise.resolve({ data: rows, error: null });
      },
    };
    return q;
  };
  return { build, ranges, orders };
}

test("a table that fits in one page costs exactly one request", async () => {
  const t = table(42);
  const { rows, complete, error } = await fetchAllRows(t.build, "id");

  assert.equal(rows.length, 42);
  assert.equal(complete, true);
  assert.equal(error, null);
  assert.deepEqual(t.ranges, [[0, PAGE_SIZE - 1]]);
});

test("rows past the first thousand are fetched, in order, and not duplicated", async () => {
  // The bug this exists for: a plain select returns 1000 of these and no error,
  // so the caller computes on 1000 and believes it has 2350.
  const t = table(2350);
  const { rows, complete } = await fetchAllRows<{ i: number }>(t.build, "id");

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

test("every page is put in the same order, by the key the caller named", async () => {
  // Ordering page one and not page two is no better than ordering neither: the
  // two reads still disagree about which rows sit either side of row 1000.
  const t = table(2350);
  await fetchAllRows(t.build, "id");

  assert.equal(t.orders.length, t.ranges.length, "a page was taken without an order");
  assert.deepEqual(t.orders, ["id", "id", "id"]);
});

test("an exact multiple costs one extra empty request rather than guessing", async () => {
  // A full page might be the last one or might not — there's no way to know
  // without asking. Stopping early here would silently drop the tail whenever
  // a table happened to be a round number of pages long.
  const t = table(PAGE_SIZE);
  const { rows, complete } = await fetchAllRows(t.build, "id");

  assert.equal(rows.length, PAGE_SIZE);
  assert.equal(complete, true);
  assert.equal(t.ranges.length, 2);
});

test("an empty table is complete, not a failure", async () => {
  const { rows, complete, error } = await fetchAllRows(table(0).build, "id");
  assert.deepEqual(rows, []);
  assert.equal(complete, true);
  assert.equal(error, null);
});

test("a page that errors reports incomplete and hands back what it has", async () => {
  // Partial rows are still useful to a caller that would rather show something
  // — but only if it can tell they're partial, which is what `complete` is for.
  let call = 0;
  const { rows, complete, error } = await fetchAllRows<{ i: number }>(
    () => query(async (from, to) => {
      if (call++ === 1) return { data: null, error: { message: "connection reset" } };
      const out = [];
      for (let i = from; i <= to; i++) out.push({ i });
      return { data: out, error: null };
    }),
    "id",
  );

  assert.equal(rows.length, PAGE_SIZE, "the page that succeeded is kept");
  assert.equal(complete, false);
  assert.deepEqual(error, { message: "connection reset" });
});

test("null data with no error is incomplete, not an empty table", async () => {
  // supabase-js returns { data: null, error: null } on some transport failures.
  // Reading that as "you have no cards" is exactly the silent wrong answer this
  // helper is meant to stop.
  const { rows, complete } = await fetchAllRows(
    () => query(async () => ({ data: null, error: null })), "id");
  assert.deepEqual(rows, []);
  assert.equal(complete, false);
});

test("a query that never returns a short page stops instead of looping forever", async () => {
  let calls = 0;
  const { complete } = await fetchAllRows(
    () => query(async (from, to) => {
      calls++;
      const out = [];
      for (let i = from; i <= to; i++) out.push({ i });
      return { data: out, error: null };
    }),
    "id",
  );

  assert.equal(complete, false, "hitting the page ceiling is not a complete read");
  assert.ok(calls <= 200, `stopped after ${calls} pages`);
});

/**
 * A table whose physical row order changes under the read.
 *
 * That is what an UPDATE does: Postgres writes a new tuple and leaves the old
 * one dead, so the row moves to the back of an unordered scan. Here one row is
 * rewritten between the first page and the second, which is a student rating a
 * card while the dashboard loads.
 */
function shiftingTable(total: number, rewriteAt: number) {
  const heap = Array.from({ length: total }, (_, i) => ({ i }));
  let reads = 0;
  const build = () => {
    let sorted = false;
    const q: PagedQuery<{ i: number }> = {
      order() { sorted = true; return q; },
      range(from, to) {
        if (reads++ === 1) heap.push(...heap.splice(rewriteAt, 1));
        const rows = sorted ? [...heap].sort((a, b) => a.i - b.i) : heap;
        return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
      },
    };
    return q;
  };
  return { build };
}

test("a row rewritten between two pages is still read exactly once", async () => {
  // The bug, in the shape it actually takes. 2350 rows, and row 5 is updated
  // after page one comes back. Every row behind it shifts forward a place, so
  // the row that was sitting at offset 1000 is now at 999 — already behind the
  // cursor — and page two starts past it.
  const { rows, complete } = await fetchAllRows<{ i: number }>(
    shiftingTable(2350, 5).build, "i");

  assert.equal(complete, true);
  assert.equal(rows.length, 2350, "a row fell through the page boundary");
  assert.equal(new Set(rows.map((r) => r.i)).size, 2350, "or was read twice");
});

test("and without the order, it isn't — which is why the order is an argument", async () => {
  // The same table, paged the way this helper used to page: build, range, next.
  // Nothing here is contrived except the rewrite, and the rewrite is a student
  // pressing Good on a flashcard.
  const t = shiftingTable(2350, 5);
  const seen: number[] = [];
  for (let page = 0; page < 3; page++) {
    const from = page * PAGE_SIZE;
    const { data } = await t.build().range(from, from + PAGE_SIZE - 1);
    seen.push(...(data ?? []).map((r) => r.i));
  }

  // And here is why nobody noticed. The row that moved back is read a second
  // time on the last page, so the *count* comes out at exactly 2350 — the
  // number a caller would check — while the contents are wrong in both
  // directions at once.
  assert.equal(seen.length, 2350, "the count is right, which is the trap");
  assert.equal(new Set(seen).size, 2349, "and one row short, which is the bug");
  assert.ok(!seen.includes(1000), "the row on the page boundary is never read");
  assert.equal(seen.filter((i) => i === 5).length, 2, "and the rewritten row is read twice");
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

// ── the other cap: how many ids one request can name ──────────────────

/** `n` fake user ids, in order. */
const userIds = (n: number) => Array.from({ length: n }, (_, i) => `u${i}`);

/**
 * A fake table with `perId` rows per id, recording every request.
 *
 * `asked` grows once per *request*, not once per chunk — `fetchAllRows` builds a
 * fresh query for every page, so a chunk big enough to page shows up more than
 * once. That is what lets these tests tell "read the chunk" from "paged the
 * chunk".
 */
function inTable(perId: number, fails?: (chunk: string[]) => unknown) {
  const asked: string[][] = [];
  const build = (chunk: string[]): PagedQuery<{ id: string; n: number }> => {
    asked.push(chunk);
    const all = chunk.flatMap((id) => Array.from({ length: perId }, (_, n) => ({ id, n })));
    const error = fails?.(chunk) ?? null;
    const q: PagedQuery<{ id: string; n: number }> = {
      order: () => q,
      range: (from, to) =>
        Promise.resolve(error ? { data: null, error } : { data: all.slice(from, to + 1), error: null }),
    };
    return q;
  };
  return { build, asked };
}

test("an empty id list is no chunks, and costs no requests", async () => {
  assert.deepEqual(chunkIds([]), []);

  const t = inTable(1);
  const { rows, complete, error } = await fetchAllIn<{ id: string; n: number }, string>([], t.build, "id");

  // `.in("user_id", [])` is a valid query that always matches nothing, so the
  // old shape of this read was a round trip to learn what the input said.
  assert.deepEqual(t.asked, []);
  assert.deepEqual(rows, []);
  assert.equal(complete, true);
  assert.equal(error, null);
});

test("chunking keeps every id, once, in order", () => {
  const ids = userIds(250);
  const chunks = chunkIds(ids);

  assert.deepEqual(chunks.map((c) => c.length), [100, 100, 50]);
  assert.deepEqual(chunks.flat(), ids);
});

test("an exact multiple doesn't end in an empty chunk", () => {
  // The trailing empty chunk is the classic off-by-one here, and it isn't
  // harmless: it would issue one `.in(col, [])` per call, a request whose answer
  // is always nothing.
  assert.deepEqual(chunkIds(userIds(200)).map((c) => c.length), [100, 100]);
});

test("a chunk size of zero doesn't hang", () => {
  // This runs in a browser tab. `i += 0` is an infinite loop that allocates.
  assert.deepEqual(chunkIds(["a", "b"], 0), [["a"], ["b"]]);
  assert.deepEqual(chunkIds(["a", "b"], -5), [["a"], ["b"]]);
  assert.deepEqual(chunkIds(["a", "b", "c"], 1.7), [["a"], ["b"], ["c"]]);
});

test("a chunk of user ids leaves room for the rest of the request line", () => {
  // A UUID is 36 characters and rides in the query string with a separator, so
  // 40 bytes an id is a generous per-id cost. Supabase's proxy takes about 8 KB
  // of request line, and what's left has to hold the project host, the table
  // name, the select list and every other filter on the query.
  const list = ID_CHUNK * 40;
  assert.ok(list < 8 * 1024 - 2048, `an id list of ${list} bytes leaves too little over`);
});

test("every chunk is read, and every row comes back", async () => {
  const t = inTable(1);
  const { rows, complete, error } = await fetchAllIn<{ id: string; n: number }, string>(
    userIds(250), t.build, "id",
  );

  assert.deepEqual(t.asked.map((c) => c.length), [100, 100, 50]);
  assert.equal(rows.length, 250);
  assert.deepEqual(rows.map((r) => r.id), userIds(250));
  assert.equal(complete, true);
  assert.equal(error, null);
});

test("a chunk that overflows a page is paged too", async () => {
  // Both caps at once: 100 ids is one chunk, and 11 rows each is 1100 rows —
  // past the 1000 PostgREST will answer with and say nothing about.
  const t = inTable(11);
  const { rows, complete } = await fetchAllIn<{ id: string; n: number }, string>(
    userIds(100), t.build, "id",
  );

  assert.equal(t.asked.length, 2, "the chunk was read in one request");
  assert.equal(rows.length, 1100);
  assert.equal(complete, true);
});

test("a chunk that fails half way keeps the half that arrived", async () => {
  // `fetchAllRows` hands back a prefix when a page fails, and this has to pass
  // that prefix on rather than decide a chunk is all-or-nothing: the caller is
  // the one being told `complete: false`, and it is the one that knows whether a
  // prefix is worth anything.
  const built: string[][] = [];
  const build = (chunk: string[]): PagedQuery<{ i: number }> => {
    built.push(chunk);
    const q: PagedQuery<{ i: number }> = {
      order: () => q,
      range: (from) => Promise.resolve(
        built.length === 2
          ? { data: null, error: { message: "gone" } }
          : { data: Array.from({ length: PAGE_SIZE }, (_, i) => ({ i: from + i })), error: null },
      ),
    };
    return q;
  };

  const { rows, complete, error } = await fetchAllIn<{ i: number }, string>(userIds(100), build, "id");
  assert.equal(built.length, 2, "the second page was never asked for");
  assert.equal(rows.length, PAGE_SIZE, "the page that did arrive was thrown away");
  assert.equal(complete, false);
  assert.deepEqual(error, { message: "gone" });
});

test("a chunk that fails says so, and stops asking", async () => {
  const t = inTable(1, (chunk) => (chunk.includes("u150") ? { message: "boom" } : null));
  const { rows, complete, error } = await fetchAllIn<{ id: string; n: number }, string>(
    userIds(250), t.build, "id",
  );

  // The rows that did arrive are handed back — and `complete` is what says they
  // are a prefix. A chunk that fails leaves out every id in it, which reads as a
  // hundred people who own nothing rather than as an error.
  assert.equal(rows.length, 100);
  assert.equal(complete, false);
  assert.deepEqual(error, { message: "boom" });
  assert.equal(t.asked.length, 2, "kept going after a failed chunk");
});

test("the page key reaches the query, per chunk", async () => {
  const orders: string[] = [];
  const build = (chunk: string[]): PagedQuery<{ i: number }> => {
    const q: PagedQuery<{ i: number }> = {
      order(column) { orders.push(column); return q; },
      range: () => Promise.resolve({ data: chunk.map((_, i) => ({ i })), error: null }),
    };
    return q;
  };

  await fetchAllIn<{ i: number }, string>(userIds(150), build, "id");
  assert.deepEqual(orders, ["id", "id"]);
});

// ── the key the callers pick ──────────────────────────────────────────

/** The depth-1 arguments of the call whose `(` sits at `open`. */
function args(code: string, open: number): string[] {
  const inner = code.slice(open + 1, closeParen(code, open) - 1);
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(inner, i); continue; }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) { out.push(inner.slice(start, i).trim()); start = i + 1; }
  }
  out.push(inner.slice(start).trim());
  // A trailing comma before the `)` — which is how prettier writes a call this
  // long — leaves an empty last argument that is punctuation, not an argument.
  if (out.length > 1 && out[out.length - 1] === "") out.pop();
  return out;
}

/**
 * Every paged read in the app, as [where it is, the key it pages on].
 *
 * `fetchAll` as well as `fetchAllRows`, because app/api/cron/reminders wraps the
 * helper to log its own truncation and its three reads call the wrapper. A scan
 * that only knew the helper's name would pass over the file with the most rows
 * to page through in it. Declarations are skipped — a `function fetchAll…(` is
 * where the parameter is named, not where it is chosen.
 *
 * `fetchAllIn` for the same reason as `fetchAll`: it takes an `orderBy` and hands
 * it to `fetchAllRows` per chunk, so it is a paged read under a different name,
 * and a read that moved onto it would have quietly left this guard.
 *
 * The type arguments are walked rather than matched. `<[^<>]*>` cannot span a
 * generic that has a generic inside it, and both of /dashboard's paged reads are
 * written that way — `fetchAllRows<Omit<CardProgress, "ease"> & { ease: string }>`
 * and `fetchAllIn<Omit<Pack, "flashcards"> & { flashcards: unknown }, number>`.
 * The scan looked for the `(`, found a `<`, and passed the call over: the two
 * heaviest reads on the busiest screen in the app were never checked at all.
 */
function pagedReads(files: Iterable<[string, string]> = sources()): [string, string][] {
  const found: [string, string][] = [];
  for (const [file, source] of files) {
    const code = withoutComments(source);
    for (const m of code.matchAll(/\bfetchAll(?:Rows|In)?\b/g)) {
      const at = m.index;
      if (/\bfunction\s+$/.test(code.slice(Math.max(0, at - 24), at))) continue;
      // A call, optionally through explicit type arguments: `fetchAllRows<T>(`.
      let i = at + m[0].length;
      const space = () => { while (/\s/.test(code[i] ?? "")) i++; };
      space();
      if (code[i] === "<") { i = typeArgsEnd(code, i); space(); }
      if (code[i] !== "(") continue;
      found.push([`${file}: ${m[0]}`, args(code, i).at(-1)!]);
    }
  }
  return found;
}

test("every paged read in the app pages on a primary key", () => {
  const reads = pagedReads();
  // The call sites by name, not a count with a floor under it. `>= 13` is what
  // this was, and it was satisfied by a scan that had lost two of them — a floor
  // says how many were found and nothing about which, so the day the walk stops
  // recognising a shape it stays green with a smaller list under it. Named, the
  // read that goes missing is the one printed.
  assert.deepEqual(reads.map(([where]) => where).sort(), [
    // Two through the cron's own wrapper — the streak walk, where a short read
    // costs a duller subject line, and the exam dates, where it costs the
    // countdown and the mail goes out as an ordinary one — plus the wrapper's
    // own call. Both are held on those terms on purpose. The five that
    // go direct are the ones whose truncation the run has to answer for rather
    // than log: the four behind the due count and the activation branch, where a
    // short pack list makes a pack look like one the student left and the email
    // goes to nobody — and a short list of who has ever rated a card would make
    // a student mid-course look like one who has never started, which is the one
    // person the activation nudge must never go to — and the profile prefs,
    // where a short read makes an opt-out look like consent.
    "app/api/cron/reminders/route.ts: fetchAll",
    "app/api/cron/reminders/route.ts: fetchAll",
    "app/api/cron/reminders/route.ts: fetchAllRows",
    "app/api/cron/reminders/route.ts: fetchAllRows",
    "app/api/cron/reminders/route.ts: fetchAllRows",
    "app/api/cron/reminders/route.ts: fetchAllRows",
    "app/api/cron/reminders/route.ts: fetchAllRows",
    "app/api/cron/reminders/route.ts: fetchAllRows",
    "app/api/leaderboard/route.ts: fetchAllIn",
    // One the nested generic hid — the card progress — and the exam dates and
    // study sessions beside it. The other three the dashboard used to make
    // itself are `lib/study-packs.ts`'s now, at the bottom of this list.
    "app/dashboard/page.tsx: fetchAllRows",
    "app/dashboard/page.tsx: fetchAllRows",
    "app/dashboard/page.tsx: fetchAllRows",
    // One, not two: the pack picker's read went to lib/study-packs.ts with the
    // four others below, and this is the list of dives it already had.
    "app/deepdive/page.tsx: fetchAllRows",
    "app/knowledge/page.tsx: fetchAllRows",
    "app/profile/page.tsx: fetchAllIn",
    "app/profile/page.tsx: fetchAllRows",
    "app/profile/page.tsx: fetchAllRows",
    "app/profile/page.tsx: fetchAllRows",
    "app/review/page.tsx: fetchAllRows",
    "app/signed-in-home.tsx: fetchAllRows",
    "app/signed-in-home.tsx: fetchAllRows",
    "app/signed-in-home.tsx: fetchAllRows",
    "app/weak-spots/page.tsx: fetchAllRows",
    "lib/account-export.ts: fetchAllRows",
    // The exam dates /review and /weak-spots clamp their intervals against.
    "lib/exam-dates.ts: fetchAllRows",
    // The study days the review's finish counts its "3 day streak" from.
    "lib/finish-streak.ts: fetchAllRows",
    "lib/friendship.ts: fetchAllRows",
    "lib/pack-delete.ts: fetchAllRows",
    "lib/pack-members.ts: fetchAllRows",
    // `fetchAllIn` paging each chunk with the key its caller named.
    "lib/paged.ts: fetchAllRows",
    // The paying accounts the free plan's day leaves out, by `id` like
    // the cron's own read of the same table.
    "lib/rate-limit.ts: fetchAllRows",
    "lib/streak.ts: fetchAllRows",
    // The pack list every screen studies from, which each of them used to build
    // for itself: owned packs, the memberships, and the joined packs those name.
    // /review, /weak-spots, the home screen and the dashboard each lost a `packs`
    // read to this, and the dashboard its membership read and its `fetchAllIn`
    // as well; then the five pickers — /quiz, /deepdive, /podcast, /voice-tutor
    // and the tutor context in the shell — lost theirs, which is the read that
    // used to be owner-only and is why a shared pack could not be quizzed.
    // Eleven call sites became three, and none of them is on a screen — which is
    // the point, because the reason they were consolidated is that a hand-written
    // copy of a join is a chance for one of them to be narrower than the rows it
    // gets joined to, and every one of them was. See lib/study-packs.ts.
    "lib/study-packs.ts: fetchAllIn",
    "lib/study-packs.ts: fetchAllRows",
    "lib/study-packs.ts: fetchAllRows",
  ], "a paged read appeared, moved, or stopped being recognised as one");

  const offenders = reads.filter(([, key]) => key !== '"id"' && key !== "orderBy");
  // `id` because it is the primary key on all six tables these reads touch, and
  // a page key has to be unique: ordering by a column with ties leaves the ties
  // free to reshuffle across the boundary, which is the same bug in a smaller
  // window. `profiles` is the one worth naming — it is paged by `id` and not by
  // `user_id`, because the unique index on `user_id` lives in
  // db/profiles-unique.sql, and that migration having been run is a fact about
  // one database rather than about the reads this test walks.
  //
  // `orderBy` is the cron's wrapper handing its own parameter through, and its
  // three callers are in this same list under their own names.
  assert.deepEqual(offenders, [], "paged on something that isn't a unique key");
});

test("a paged read is found through a generic with a generic inside it", () => {
  // The two shapes /dashboard actually writes, side by side with the plain one.
  // The list above is over a tree that holds these today, so it would fail if
  // the walk stopped seeing them — but it would fail by naming a file, and the
  // thing that broke is the reader. This says which spelling stopped being read.
  const fixture = [
    'const a = fetchAllRows<QueueProgress>(() => q.select("x"), "id");',
    'const b = fetchAllRows<Omit<CardProgress, "ease"> & { ease: string }>(() => q, "pack_id");',
    'const c = fetchAllIn<Omit<Pack, "flashcards"> & { flashcards: unknown }, number>(ids, f, "id");',
    // A function type inside the generic: its `=>` is not the closing angle, and
    // an arrow read as one ends the list at `(row` and finds no call.
    "const d = fetchAllRows<(row: Row) => Key>(build, \"id\");",
  ].join("\n");

  assert.deepEqual(pagedReads([["fixture.ts", fixture]]), [
    ["fixture.ts: fetchAllRows", '"id"'],
    ["fixture.ts: fetchAllRows", '"pack_id"'],
    ["fixture.ts: fetchAllIn", '"id"'],
    ["fixture.ts: fetchAllRows", '"id"'],
  ], "a paged read is being passed over, or its page key misread");

  // And the key is read, not just the call: `b` above pages on a column with
  // ties, which is what the guard exists to catch.
  assert.deepEqual(
    pagedReads([["fixture.ts", fixture]]).filter(([, key]) => key !== '"id"'),
    [["fixture.ts: fetchAllRows", '"pack_id"']],
  );
});

// ── the ids the callers name in the URL ───────────────────────────────

/**
 * The columns whose values are row ids.
 *
 * These are the `in` lists whose length is a fact about an account rather than a
 * number written in the source, and chunking them is the only thing standing
 * between a heavy user and a request line nobody will serve.
 *
 * It was `user_id` and `friend_id` alone, on the reasoning that a user id is a
 * 36-character UUID costing 39 in the URL against a bigint pack id's seven, and
 * that the pack-id lists had a ceiling anyway. Both halves were true and the
 * conclusion was still wrong, because the ceiling *was* PostgREST's silent
 * 1000-row cap on the `pack_members` read that produced the list — and a thousand
 * seven-digit ids is about 7 KB, past the 8 KB Supabase's proxy accepts once the
 * select list, the ordering and the project host are counted. The exemption's own
 * bound was over the limit, on the dashboard and /profile, for the students in the
 * most shared packs.
 */
const ID_COLUMNS = ['"id"', '"user_id"', '"friend_id"', '"pack_id"'];

/** Every `.in(column, list)` in the source, as [where, column, list]. */
function inFilters(files: Iterable<[string, string]>): [string, string, string][] {
  const found: [string, string, string][] = [];
  for (const [file, source] of files) {
    const code = withoutComments(source);
    for (const m of code.matchAll(/\.in\s*\(/g)) {
      const parts = args(code, m.index + m[0].length - 1);
      if (parts.length < 2) continue;
      found.push([file, parts[0], parts[1]]);
    }
  }
  return found;
}

/**
 * The id lists a request can't be shown to survive: not a chunk, not a literal.
 *
 * `scope.ids` is the third spelling of a chunk and the only one that isn't
 * obvious from the line it appears on. It is the `ids` branch of `PackScope`,
 * and the one thing in the tree that builds that branch is `readOwnedAndShared`,
 * from the chunk `fetchAllIn` hands it — the callers below receive it, they
 * never assemble it. That producer is pinned in tests/shared-pickers.test.ts,
 * which is what keeps this exemption honest: an exemption whose bound is
 * argued for in a comment is how the last one got here, and its bound was over
 * the limit.
 */
function unboundedIdFilters(files: Iterable<[string, string]>): string[] {
  return inFilters(files)
    .filter(([, column, list]) =>
      ID_COLUMNS.includes(column) && list !== "chunk" && list !== "scope.ids" && !list.startsWith("["))
    .map(([file, column, list]) => `${file}: .in(${column}, ${list})`);
}

test("no read names an unbounded list of user ids in its URL", () => {
  const found = inFilters(sources()).filter(([, column]) => ID_COLUMNS.includes(column));
  // The call sites by name rather than a count with a floor under it, which is
  // what this was: `>= 7` is satisfied by a scan that has lost track of which
  // seven, and satisfied by a `>= 0` nobody would notice. Named, a scan that has
  // stopped reading a file fails on the file it stopped reading, and a new id
  // filter fails here — which is the moment somebody should be made to decide
  // whether it is chunked, rather than the moment it 414s for one account.
  assert.deepEqual([...new Set(found.map(([file]) => file))].sort(), [
    // The shell tutor is one of the five pickers below; it sorts first only
    // because its file does.
    "app/ai-tutor-chrome.tsx",
    "app/api/cron/reminders/route.ts",
    "app/api/leaderboard/route.ts",
    // The five pickers, each naming the ids of the packs shared with the
    // student — a list they are handed one chunk at a time and never build.
    // See lib/study-packs.ts and the note above `unboundedIdFilters`.
    "app/deepdive/page.tsx",
    "app/friends/page.tsx",
    "app/podcast/page.tsx",
    "app/profile/page.tsx",
    "app/quiz/page.tsx",
    "app/voice-tutor/page.tsx",
    "lib/pack-delete.ts",
    "lib/profile.ts",
    // The dashboard's, moved: the joined-pack read now lives in
    // lib/study-packs.ts, where /review, /weak-spots and the home screen read it
    // too. One id list instead of one per screen, chunked in the one place.
    "lib/study-packs.ts",
  ]);

  // `chunk` is the loop variable `chunkIds` hands out; a `[a, b]` literal is a
  // list whose length is written down. Anything else is a list whose length is
  // however many friends somebody has, in a GET request line that Supabase's
  // proxy answers with a 414 — no rows, no truncation, and only for the accounts
  // that use the social features most.
  assert.deepEqual(unboundedIdFilters(sources()), []);
});

/**
 * Does this file name a chunk it didn't get from `lib/paged.ts`?
 *
 * A file that chunks by hand can still call its variable `chunk` and satisfy the
 * scan above without going through the helper — the id list would be bounded by
 * whatever number that file wrote down, which is the arrangement `ID_CHUNK`
 * exists to end. Either import counts: `fetchAllIn` is `chunkIds` with the
 * paging attached, and its callers name the chunk without ever naming the
 * function that handed it to them.
 *
 * Every column in `ID_COLUMNS`, built from it rather than spelled again, because
 * a list of columns that has to be kept in step with another list of columns is
 * how `"id"` and `"pack_id"` came to be missing from the first one.
 */
function chunksByHand(code: string): boolean {
  const columns = ID_COLUMNS.map((c) => c.slice(1, -1)).join("|");
  if (!new RegExp(`\\.in\\s*\\(\\s*"(?:${columns})"\\s*,\\s*chunk\\b`).test(code)) return false;
  return !(code.includes("chunkIds(") || code.includes("fetchAllIn"));
}

test("the chunking rule has one home", () => {
  const offenders: string[] = [];
  const handRolled: string[] = [];
  for (const [file, source] of sources()) {
    const code = withoutComments(source);
    // Two copies of this rule is how it went missing from the two reads that
    // needed it: `lib/pack-delete.ts` kept its own constant and the reminder
    // cron kept its own loop, so neither read like something the app already
    // knew, and `readProfiles` and the leaderboard had neither.
    if (file !== "lib/paged.ts" && /\bID_CHUNK\s*=/.test(code)) offenders.push(file);
    if (chunksByHand(code)) handRolled.push(file);
  }
  assert.deepEqual(offenders, [], "a second copy of the chunk size");
  assert.deepEqual(handRolled, [], "chunked by hand instead of through chunkIds");
});

test("a hand-rolled chunk is caught on every id column, not just the two", () => {
  // Nothing in the tree chunks by hand any more, so the rejection above is never
  // reached from the source and a narrowed rule would report the same empty list.
  // That is not hypothetical: the version of this that only watched `user_id` and
  // `friend_id` is what let the two shared-pack reads name a thousand ids each.
  for (const column of ["id", "user_id", "friend_id", "pack_id"]) {
    const byHand = `for (const chunk of slices(ids)) await supabase.from("t").in("${column}", chunk);`;
    assert.equal(chunksByHand(byHand), true, `${column}: a hand-rolled chunk passed`);
    // `chunkIds(` — the call, not the import. A file that imports the helper and
    // then slices the list itself is the thing being looked for.
    assert.equal(chunksByHand(byHand.replace("slices(ids)", "chunkIds(ids)")), false);
    assert.equal(chunksByHand(`await fetchAllIn(ids, (chunk) => q.in("${column}", chunk), "id")`), false);
  }
  // A column that isn't an id is somebody else's problem: a list of eases or
  // locales has a length written down in the source.
  assert.equal(chunksByHand('for (const chunk of x) q.in("ease", chunk);'), false);
});

test("a membership list is de-duplicated before it becomes a URL", () => {
  // Two reads ask `packs` which of the packs you joined are still there, and
  // `pack_members` is free to name the same pack twice. The duplicate id buys
  // nothing either way — it just lengthens the request line — and the two copies
  // of this read had drifted: /profile de-duplicated, the dashboard didn't.
  // The dashboard's is lib/study-packs.ts now, and it is four screens' read
  // rather than one, so this matters on four screens.
  for (const rel of ["lib/study-packs.ts", "app/profile/page.tsx"]) {
    const code = withoutComments(src(rel));
    assert.match(code, /const sharedIds = \[\.\.\.new Set\(/, `${rel}: not de-duplicated`);
  }
});

test("the id-list scan catches the read it was written for", () => {
  // The leaderboard's pack read, before and after. Without this the scan above
  // could be quietly satisfied by a bug in its own parsing.
  const before = 'admin.from("packs").select("user_id, flashcards").in("user_id", ids)';
  const after = 'admin.from("packs").select("user_id, flashcards").in("user_id", chunk)';

  assert.equal(unboundedIdFilters([["before.ts", before]]).length, 1);
  assert.deepEqual(unboundedIdFilters([["after.ts", after]]), []);
  // And the two shared-pack reads, which this line used to assert were fine:
  // `.in("id", sharedIds)` was exempt because a pack id is short and the list was
  // bounded, and the bound turned out to be a thousand ids — 7 KB of request line.
  // The exemption is gone; a numeric id list is chunked like any other.
  assert.equal(unboundedIdFilters([["dashboard.tsx", '.in("id", sharedIds)']]).length, 1);
  assert.deepEqual(unboundedIdFilters([["dashboard.tsx", '.in("id", chunk)']]), []);
});

test("neither shared-pack read hands its own ids to one request", () => {
  // The two call sites by name, because the scan above proves the shape and not
  // the place. Both build the list from `pack_members` and both used to name every
  // id in it at once; the dashboard renders those packs and /profile counts them,
  // so a 414 was an empty shared-packs row on one screen and a locked
  // collaboration badge on the other, for the accounts furthest from either.
  //
  // The dashboard's is `lib/study-packs.ts` now, which is also what /review,
  // /weak-spots and the home screen study from — so this is four screens' worth
  // of shared packs going missing rather than one, and the helper takes its
  // client as a parameter, which is the only reason the spelling below allows
  // a name other than `supabase`.
  // `lib/study-packs.ts` names its ids one layer further out than /profile does:
  // the select belongs to the caller — six screens want six different column
  // lists off the same union — so what it hands the builder is the chunk, and
  // the `.in("id", …)` is written on the other side of that callback. Which
  // means the callers have to use the chunk they are given rather than close
  // over the whole list, and that is what tests/shared-pickers.test.ts checks.
  for (const [rel, chunked] of [
    ["lib/study-packs.ts", /\(chunk\) => build\(\{ ids: chunk \}\)/],
    ["app/profile/page.tsx", /\.in\("id", chunk\)/],
  ] as const) {
    const code = withoutComments(src(rel));
    assert.match(code, /fetchAllIn</, `${rel}: the shared-pack read is one request again`);
    assert.match(code, chunked, `${rel}: names its ids outside a chunk`);
    // And the list is as long as the membership read allows, which is now every
    // row rather than the first thousand — so the chunking above is what bounds
    // the URL, and nothing else is pretending to.
    assert.match(
      code, /fetchAllRows<\{ pack_id: number \}>\(\s*\(\)\s*=>\s*\w+\.from\("pack_members"\)/,
      `${rel}: the membership read is capped at 1000 again`,
    );
  }
});
