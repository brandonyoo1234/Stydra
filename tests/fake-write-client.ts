import type { SupabaseClient } from "@supabase/supabase-js";

/** What a fake write answers with. Missing fields read as "no rows, no error". */
export type Result = { data?: unknown; error?: { code?: string; message: string } | null };

/** One statement the code under test issued. */
export type Call = {
  op: "update" | "insert" | "delete" | "select";
  table: string;
  payload: Record<string, unknown>;
  filters: [string, unknown][];
  /** PostgREST `or()` expressions, in the order they were added. A guarded
   *  update carries one, and which one is the difference between refusing a
   *  stale subscription event and applying it. */
  or: string[];
  /** The columns a chained `.select()` asked for, when it was given any. A
   *  write that asks for `*` back ships the whole row to the browser for the
   *  sake of counting it, which is how a subscription id ends up in a page's
   *  network response. */
  columns?: string;
  /** The ceiling a read named, when it named one. PostgREST truncates at 1000
   *  rows and says nothing, so "how many did this ask for" is a fact about
   *  whether the answer can be trusted — see tests/unbounded-reads.test.ts. */
  limit?: number;
};

/**
 * A Supabase stand-in for testing write sequences.
 *
 * It answers each write from `answers` in order and records what it was asked
 * to do. What these tests are about is the decision sequence — update, insert
 * only if nothing matched, treat a unique violation as someone else having got
 * there first — and which rows each step was aimed at. A real PostgREST would
 * add nothing to that and a live database would make the races untestable.
 *
 * `.eq()` and `.or()` chain and record, and the builder resolves both at
 * `.select()` and at the end of the chain, because `updateOrInsert` uses both
 * shapes: the first update asks for the rows back so it can tell "changed
 * nothing" from "failed", and the retry after a lost race doesn't need them.
 *
 * `.select()` off `from()` is a read, and it takes an answer from the same
 * queue — the guarded path uses one to tell "the row isn't there" from "the row
 * is there and the guard refused it".
 */
export function fakeWriteClient(answers: Result[]) {
  const calls: Call[] = [];
  let next = 0;

  const client = {
    from(table: string) {
      const build = (op: Call["op"], payload: Record<string, unknown>) => {
        const a = answers[next++] ?? { data: [], error: null };
        // `count` is derived rather than answered separately: an existence check
        // asks for the count with `head`, and having to state the rows and the
        // count apart is a way for a test to describe a database that can't
        // exist.
        const settled = {
          data: a.data ?? null,
          error: a.error ?? null,
          count: Array.isArray(a.data) ? a.data.length : null,
        };
        const call: Call = { op, table, payload, filters: [], or: [] };
        calls.push(call);

        const chain = {
          eq(col: string, val: unknown) {
            call.filters.push([col, val]);
            return chain;
          },
          // A comparison is recorded beside the equalities, tagged with its
          // operator, so a test can tell `gt` from `eq` on the same column.
          gt(col: string, val: unknown) {
            call.filters.push([`${col}.gt`, val]);
            return chain;
          },
          or(filters: string) {
            call.or.push(filters);
            return chain;
          },
          limit(n: number) {
            call.limit = n;
            return chain;
          },
          select: (columns?: string) => {
            call.columns = columns;
            return {
              ...chain,
              single: () => Promise.resolve(
                Array.isArray(settled.data)
                  ? { data: settled.data[0] ?? null, error: settled.error }
                  : settled,
              ),
              then: (res: (v: Result) => unknown) => Promise.resolve(settled).then(res),
            };
          },
          then: (res: (v: Result) => unknown) => Promise.resolve(settled).then(res),
        };
        return chain;
      };
      return {
        update: (payload: Record<string, unknown>) => build("update", payload),
        insert: (payload: Record<string, unknown>) => build("insert", payload),
        // A delete carries no payload; what it deletes is entirely in the
        // filters, which is exactly the part worth checking.
        delete: () => build("delete", {}),
        // The columns asked for are the payload here: nothing else about a read
        // distinguishes it from the write that preceded it.
        select: (columns: string) => build("select", { columns }),
      };
    },
  } as unknown as SupabaseClient;

  return { client, calls };
}
