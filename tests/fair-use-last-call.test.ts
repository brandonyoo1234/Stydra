/**
 * The subscriber's own ceiling, from underneath. rate-limit-counting pins the
 * refusal at `fairUseCap`; nothing pinned that the call before it is served.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { meterRequest, fairUseCap, LIMITS, type RouteName } from "../lib/rate-limit";
import { monthStartIso } from "../lib/usage-month";

/** Counts as the database would after this request's own row is in. */
function db(before: { recent: number; month: number }) {
  let inserted = 0;
  const client = {
    from() {
      return {
        select() {
          let since = "";
          const chain = {
            eq: () => chain,
            in: () => chain,
            gte(_col: string, val: string) {
              since = val;
              return chain;
            },
            then: (res: (v: unknown) => unknown) =>
              Promise.resolve({
                count: (since === monthStartIso() ? before.month : before.recent) + inserted,
                error: null,
              }).then(res),
          };
          return chain;
        },
        insert() {
          inserted++;
          return Promise.resolve({ error: null });
        },
      };
    },
  } as unknown as SupabaseClient;
  return client;
}

const ROUTES = (Object.keys(LIMITS) as RouteName[]).filter(
  (r) => fairUseCap(r, "pro") > LIMITS[r].perMonth || fairUseCap(r, "max") > LIMITS[r].perMonth,
);

test("there is at least one route where a plan raises the ceiling", () => {
  assert.ok(ROUTES.length > 0);
});

for (const plan of ["pro", "max"] as const) {
  test(`${plan}: the last call under the fair-use ceiling is served, the next is refused`, async () => {
    let exercised = 0;
    for (const route of ROUTES) {
      const cap = fairUseCap(route, plan);
      if (!Number.isFinite(cap) || cap <= LIMITS[route].perMonth) continue;
      exercised++;
      // cap - 1 rows already there; this request's row makes it exactly cap.
      const last = await meterRequest(db({ recent: 0, month: cap - 1 }), "user-1", route, async () => plan);
      assert.deepEqual(last, { verdict: "ok", logged: true }, `${route}/${plan}: call ${cap} of ${cap} was refused`);
      const next = await meterRequest(db({ recent: 0, month: cap }), "user-1", route, async () => plan);
      assert.deepEqual(next, { verdict: "month", logged: true }, `${route}/${plan}: call ${cap + 1} was served`);
    }
    // A loop over nothing passes; a plan with no raised ceiling has nothing to pin.
    assert.ok(exercised > 0, `no route has a ${plan} ceiling above the free one, so this checked nothing`);
  });
}
