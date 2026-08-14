/**
 * The spending cap on the free demo.
 *
 * /api/try is the only route in this app that calls a paid model with no
 * account behind it. Every other limiter fails OPEN so a hiccup never blocks a
 * paying customer; this one fails CLOSED, because an unmetered public AI
 * endpoint is a billing incident waiting to happen. That inversion is one
 * "let's make this consistent with the other routes" away from being undone,
 * and nothing about the code's shape would flag it — so each way the metering
 * can fail is pinned here, and each one has to end in a refusal.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import {
  claimDemo,
  refundDemo,
  clientIp,
  hashIp,
  PER_IP_PER_DAY,
  GLOBAL_PER_DAY,
} from "../lib/anon-quota";

const ERR = { message: "boom", details: "", hint: "", code: "57014" } as PostgrestError;

/** Run something whose failure path is expected to log. */
async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const real = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = real;
  }
}

type Opts = {
  // `null` is a real answer from supabase-js and not the same as leaving it
  // out: the count comes out of the Content-Range header, and a response
  // without a readable one is `{ count: null, error: null }`. A fake that could
  // only say a number could only ever ask half the question.
  ipCount?: number | null;
  globalCount?: number | null;
  countError?: PostgrestError;
  insert?: { data: { id: unknown }[] | null; error: PostgrestError | null };
  deleteError?: PostgrestError;
};

function fakeDb(o: Opts = {}) {
  const seen = {
    table: undefined as string | undefined,
    inserted: [] as unknown[],
    deletedIds: [] as unknown[],
  };

  const client = {
    from(table: string) {
      seen.table = table;
      return {
        select() {
          // Only the per-IP count filters on ip_hash; the global one doesn't.
          let scopedToIp = false;
          const chain = {
            eq(col: string) {
              if (col === "ip_hash") scopedToIp = true;
              return chain;
            },
            gte: () => chain,
            then: (res: (v: { count: number | null; error: PostgrestError | null }) => unknown) => {
              // `??` would fold an explicit null back into 0 and quietly undo
              // whatever the caller asked for.
              const asked = scopedToIp ? o.ipCount : o.globalCount;
              return Promise.resolve(
                o.countError
                  ? { count: null, error: o.countError }
                  : { count: asked === undefined ? 0 : asked, error: null },
              ).then(res);
            },
          };
          return chain;
        },
        insert(row: unknown) {
          seen.inserted.push(row);
          return {
            select: () => Promise.resolve(o.insert ?? { data: [{ id: 42 }], error: null }),
          };
        },
        delete: () => ({
          eq(_col: string, val: unknown) {
            seen.deletedIds.push(val);
            return Promise.resolve({ error: o.deleteError ?? null });
          },
        }),
      };
    },
  } as unknown as SupabaseClient;

  return { client, seen };
}

// ── the happy path ────────────────────────────────────────────────────────
test("a visitor under both caps gets an attempt, logged against their hash", async () => {
  const { client, seen } = fakeDb({ ipCount: 0, globalCount: 0 });
  const claim = await claimDemo("hash-abc", client);

  assert.deepEqual(claim, { status: "ok", attemptId: 42 });
  assert.equal(seen.table, "anon_try_usage");
  assert.deepEqual(seen.inserted, [{ ip_hash: "hash-abc" }]);
});

test("the attempt is logged before the model runs, so hanging up still counts", async () => {
  // claimDemo returning ok IS the log. If the insert ever moved after
  // generation, the cap would be bypassed by aborting the request early.
  const { client, seen } = fakeDb({ ipCount: 1, globalCount: 5 });
  await claimDemo("hash-abc", client);
  assert.equal(seen.inserted.length, 1);
});

// ── the caps ──────────────────────────────────────────────────────────────
test("one demo below the per-IP cap still passes", async () => {
  const { client } = fakeDb({ ipCount: PER_IP_PER_DAY - 1, globalCount: 0 });
  assert.equal((await claimDemo("hash-abc", client)).status, "ok");
});

test("at the per-IP cap it refuses, and spends nothing", async () => {
  const { client, seen } = fakeDb({ ipCount: PER_IP_PER_DAY, globalCount: 0 });
  assert.deepEqual(await claimDemo("hash-abc", client), { status: "ip_limit" });
  assert.deepEqual(seen.inserted, [], "a refused visitor must not be logged");
});

test("at the global cap it refuses even for an IP that has used nothing", async () => {
  const { client, seen } = fakeDb({ ipCount: 0, globalCount: GLOBAL_PER_DAY });
  assert.deepEqual(await claimDemo("fresh-visitor", client), { status: "global_limit" });
  assert.deepEqual(seen.inserted, []);
});

test("over the cap counts as at it — the check is >=, not ===", async () => {
  // A row inserted by a race would otherwise slip past an equality check and
  // leave the endpoint uncapped from then on.
  const { client } = fakeDb({ ipCount: PER_IP_PER_DAY + 9, globalCount: 0 });
  assert.deepEqual(await claimDemo("hash-abc", client), { status: "ip_limit" });
});

test("when both caps are blown, the global one is the answer", async () => {
  // Whose IP it is stops mattering once the day's budget is gone, and "come
  // back tomorrow" is the more useful sentence than "you personally are done".
  const { client } = fakeDb({ ipCount: PER_IP_PER_DAY, globalCount: GLOBAL_PER_DAY });
  assert.deepEqual(await claimDemo("hash-abc", client), { status: "global_limit" });
});

// ── every way it can fail closed ──────────────────────────────────────────
test("a failed count refuses rather than spending", async () => {
  const { client, seen } = fakeDb({ countError: ERR });
  assert.deepEqual(await quiet(() => claimDemo("hash-abc", client)), { status: "unavailable" });
  assert.deepEqual(seen.inserted, []);
});

/**
 * A count nobody could read is not a count of nothing.
 *
 * supabase-js doesn't do the counting: it sends `Prefer: count=exact` and
 * parses the total out of the Content-Range header the server sends back. Its
 * declared answer is `count: number | null`, and every inhabitant of that type
 * that isn't a finite number is the database declining to say how full the
 * table is: `null` when no readable header came back (with `error: null`,
 * because nothing failed), and NaN when the header's total is `*` and
 * `parseInt` gets nowhere — a `number` by the type system's reckoning and still
 * not an answer.
 *
 * So the rule isn't "reject null". It is: a cap can only hold against a finite
 * number, and any other answer has to end in a refusal. Below is the whole
 * cross product of what either count can come back as, asserted in both
 * directions — the unreadable pairs must spend nothing, and the readable pair
 * must still be served, because a guard that refuses everyone closes the funnel
 * just as thoroughly as one that refuses no one. Both counts, separately, since
 * a fix aimed only at the one it was reported against leaves the other cap
 * spending: one is the day's entire budget, the other is every visitor's three.
 */
const COUNT_ANSWERS = [
  ["a number", 0],
  ["null", null],
  ["NaN", Number.NaN],
] as const;

const readable = (c: number | null) => typeof c === "number" && Number.isFinite(c);

for (const [ipWord, ipCount] of COUNT_ANSWERS) {
  for (const [globalWord, globalCount] of COUNT_ANSWERS) {
    const metered = readable(ipCount) && readable(globalCount);
    test(`per-IP count ${ipWord}, global count ${globalWord}: ${metered ? "metered" : "nothing is spent"}`, async () => {
      const { client, seen } = fakeDb({ ipCount, globalCount });
      const claim = await quiet(() => claimDemo("hash-abc", client));

      if (metered) {
        assert.deepEqual(
          claim,
          { status: "ok", attemptId: 42 },
          "both caps were readable and under — refusing here closes the funnel for everyone",
        );
        assert.deepEqual(seen.inserted, [{ ip_hash: "hash-abc" }]);
      } else {
        assert.deepEqual(
          claim,
          { status: "unavailable" },
          "a count nobody could read was compared against a cap, and the cap stopped holding",
        );
        assert.deepEqual(seen.inserted, [], "a demo was metered against a count that was never read");
      }
    });
  }
}

test("a failed insert refuses — otherwise the demo runs uncapped", async () => {
  // supabase-js returns { error } instead of throwing, so an unchecked insert
  // would count nothing and let this IP, and everyone, generate for free.
  const { client } = fakeDb({ ipCount: 0, globalCount: 0, insert: { data: null, error: ERR } });
  assert.deepEqual(await quiet(() => claimDemo("hash-abc", client)), { status: "unavailable" });
});

test("no service credentials refuses without querying anything", async () => {
  const claim = await claimDemo("hash-abc", null);
  assert.deepEqual(claim, { status: "unavailable" });
});

test("an insert with no id still counts, it just can't be refunded", async () => {
  const { client } = fakeDb({ ipCount: 0, globalCount: 0, insert: { data: [], error: null } });
  assert.deepEqual(await claimDemo("hash-abc", client), { status: "ok", attemptId: null });
});

test("a non-numeric id is treated as no id rather than passed on", async () => {
  const { client } = fakeDb({
    ipCount: 0,
    globalCount: 0,
    insert: { data: [{ id: "42" }], error: null },
  });
  assert.deepEqual(await claimDemo("hash-abc", client), { status: "ok", attemptId: null });
});

// ── refunds ───────────────────────────────────────────────────────────────
test("a refund deletes exactly the attempt it was given", async () => {
  const { client, seen } = fakeDb();
  await refundDemo(7, client);
  assert.deepEqual(seen.deletedIds, [7]);
});

test("there is nothing to refund without an id", async () => {
  const { client, seen } = fakeDb();
  await refundDemo(null, client);
  assert.deepEqual(seen.deletedIds, [], "a null id must not become a delete with no filter");
});

test("a refund without credentials is a no-op", async () => {
  await refundDemo(7, null);
});

test("a refund that fails is swallowed — the visitor still gets their error", async () => {
  const { client } = fakeDb({ deleteError: ERR });
  await quiet(() => refundDemo(7, client));
});

// ── who the visitor is ────────────────────────────────────────────────────
test("the first hop of x-forwarded-for is the client", async () => {
  // Vercel appends proxies to the right; taking the last would bucket the whole
  // internet behind one edge node and cap everyone at three demos a day.
  const req = new Request("https://x/", {
    headers: { "x-forwarded-for": "203.0.113.5, 70.41.3.18, 150.172.238.178" },
  });
  assert.equal(clientIp(req), "203.0.113.5");
});

test("x-real-ip is the fallback, and 'unknown' the last resort", () => {
  assert.equal(clientIp(new Request("https://x/", { headers: { "x-real-ip": " 198.51.100.7 " } })), "198.51.100.7");
  assert.equal(clientIp(new Request("https://x/")), "unknown");
});

test("the stored hash is stable, per-IP, and not the IP", () => {
  const a = hashIp("203.0.113.5");
  assert.equal(a, hashIp("203.0.113.5"), "the same visitor must land in the same bucket");
  assert.notEqual(a, hashIp("203.0.113.6"));
  assert.ok(!a.includes("203.0.113.5"), "the table must never hold a readable IP");
  assert.match(a, /^[0-9a-f]{64}$/);
});
