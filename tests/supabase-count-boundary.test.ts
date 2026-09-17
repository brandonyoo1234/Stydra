/**
 * A missing Supabase count is not an empty result.
 *
 * Counts from `head: true` reads live in Content-Range rather than a response
 * body. A read that matched no rows has an exact total of 0; a response with no
 * readable total has `count: null`, and a total of `*` is parsed as NaN, while
 * `error` remains null in both cases. The app had three different meanings for
 * that one response: the public demo refused it, the signed-in usage meter drew
 * a fresh month, and the profile webhook treated an existence check it never
 * made as proof that the row did not exist.
 *
 * That tells students three false things: that their whole allowance remains,
 * that a rate limit is still measuring requests when it is not, and — after an
 * unsafe fallback insert — that a paid profile is free because duplicate rows
 * no longer read uniquely. The boundary rule is one property, not a blacklist:
 * only a finite number is knowledge. Zero is known-empty; every other value is a
 * read failure and must never be used to decide a cap or an insert.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { meterRequest } from "../lib/rate-limit";
import {
  countedRows,
  UNREADABLE_COUNT,
  unreadableCount,
} from "../lib/supabase-errors";
import { updateOrInsert } from "../lib/upsert";
import { countThisMonth } from "../lib/usage-month";

const READABLE = [0, 1, 27] as const;
const UNREADABLE = [null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY] as const;

test("only finite Supabase counts are knowledge", () => {
  for (const count of READABLE) assert.equal(countedRows(count), true, String(count));
  for (const count of UNREADABLE) assert.equal(countedRows(count), false, String(count));

  for (const count of UNREADABLE) {
    assert.deepEqual(unreadableCount("api_usage", count), {
      message: `api_usage answered without a usable count (count=${String(count)})`,
      code: UNREADABLE_COUNT,
    });
  }
});

function usageClient(count: number | null): SupabaseClient {
  const chain = {
    select: () => chain,
    eq: () => chain,
    gte: () => Promise.resolve({ count, error: null }),
  };
  return { from: () => chain } as unknown as SupabaseClient;
}

test("a monthly meter distinguishes an empty month from an unreadable one", async () => {
  for (const count of READABLE) {
    assert.deepEqual(await countThisMonth(usageClient(count), "u1", "generate"), {
      used: count,
      error: null,
    });
  }

  for (const count of UNREADABLE) {
    const result = await countThisMonth(usageClient(count), "u1", "generate");
    assert.equal(result.used, null, `${String(count)} became visible usage`);
    assert.equal(result.error?.code, UNREADABLE_COUNT, `${String(count)} was not reported`);
  }
});

function limiterClient(count: number | null) {
  const inserted: unknown[] = [];
  const client = {
    from() {
      return {
        select() {
          const chain = {
            eq: () => chain,
            // The window is counted over a route and its voided form, so the
            // filter on `route` is `.in(...)` rather than `.eq(...)`. Same
            // count either way — what this stub exists to vary is whether one
            // comes back at all.
            in: () => chain,
            gte: () => chain,
            then: (resolve: (value: unknown) => unknown) =>
              Promise.resolve({ count, error: null }).then(resolve),
          };
          return chain;
        },
        insert(row: unknown) {
          inserted.push(row);
          return Promise.resolve({ error: null });
        },
      };
    },
  } as unknown as SupabaseClient;
  return { client, inserted };
}

async function withErrorLog<T>(run: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const real = console.error;
  const lines: string[] = [];
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(" "));
  try {
    return { value: await run(), lines };
  } finally {
    console.error = real;
  }
}

test("the limiter logs an unreadable count instead of calling it zero", async () => {
  for (const count of UNREADABLE) {
    const { client, inserted } = limiterClient(count);
    const { value, lines } = await withErrorLog(() =>
      meterRequest(client, "u1", "generate"),
    );

    // Not a pass: enforceRateLimit refuses this on a model route and gives the
    // row back. See tests/rate-limit-counting.test.ts.
    assert.deepEqual(value, { verdict: "unavailable", logged: true });
    assert.equal(inserted.length, 1, "the row goes in before the counts are read");
    assert.equal(lines.length, 2, "both unreadable windows must be visible in the log");
    for (const line of lines) {
      assert.match(line, /api_usage answered without a usable count/);
      assert.match(line, new RegExp(`count=${String(count)}`));
    }
  }

  const { client } = limiterClient(0);
  assert.deepEqual((await withErrorLog(() => meterRequest(client, "u1", "generate"))).lines, []);
});

function guardedWriteClient(count: number | null) {
  const operations: string[] = [];
  const client = {
    from() {
      return {
        update() {
          operations.push("update");
          const chain = {
            eq: () => chain,
            or: () => chain,
            select: () => Promise.resolve({ data: [], error: null }),
          };
          return chain;
        },
        select() {
          operations.push("select");
          const chain = {
            eq: () => chain,
            then: (resolve: (value: unknown) => unknown) =>
              Promise.resolve({ count, error: null }).then(resolve),
          };
          return chain;
        },
        insert() {
          operations.push("insert");
          return Promise.resolve({ error: null });
        },
      };
    },
  } as unknown as SupabaseClient;
  return { client, operations };
}

test("a guarded write inserts only after a readable zero-row answer", async () => {
  const empty = guardedWriteClient(0);
  assert.deepEqual(
    await updateOrInsert(empty.client, "profiles", { user_id: "u1" }, { plan: "pro" }, [
      "plan_updated_at.is.null",
    ]),
    { error: null, created: true, skipped: false },
  );
  assert.deepEqual(empty.operations, ["update", "select", "insert"]);

  const present = guardedWriteClient(1);
  assert.deepEqual(
    await updateOrInsert(present.client, "profiles", { user_id: "u1" }, { plan: "pro" }, [
      "plan_updated_at.is.null",
    ]),
    { error: null, created: false, skipped: true },
  );
  assert.deepEqual(present.operations, ["update", "select"]);

  for (const count of UNREADABLE) {
    const unknown = guardedWriteClient(count);
    const result = await updateOrInsert(
      unknown.client,
      "profiles",
      { user_id: "u1" },
      { plan: "pro" },
      ["plan_updated_at.is.null"],
    );
    assert.equal(result.error?.code, UNREADABLE_COUNT, `${String(count)} reached an insert`);
    assert.equal(result.created, false);
    assert.equal(result.skipped, false);
    assert.deepEqual(unknown.operations, ["update", "select"]);
  }
});
