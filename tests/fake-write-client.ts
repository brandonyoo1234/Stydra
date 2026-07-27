import type { SupabaseClient } from "@supabase/supabase-js";

/** What a fake write answers with. Missing fields read as "no rows, no error". */
export type Result = { data?: unknown; error?: { code?: string; message: string } | null };

/** One write the code under test issued. */
export type Call = {
  op: "update" | "insert";
  table: string;
  payload: Record<string, unknown>;
  filters: [string, unknown][];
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
 * `.eq()` chains and records, and the builder resolves both at `.select()` and
 * at the end of the chain, because `updateOrInsert` uses both shapes: the first
 * update asks for the rows back so it can tell "changed nothing" from "failed",
 * and the retry after a lost race doesn't need them.
 */
export function fakeWriteClient(answers: Result[]) {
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
