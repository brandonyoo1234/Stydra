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
  claimAnonPack,
  refundDemo,
  clientIp,
  hashIp,
  ANON_PACKS_PER_IP,
  GLOBAL_PER_DAY,
  DEFAULT_GLOBAL_PER_DAY,
  globalPerDay,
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
    ipCountWindowed: undefined as boolean | undefined,
    globalCountWindowed: undefined as boolean | undefined,
  };

  const client = {
    from(table: string) {
      seen.table = table;
      return {
        select() {
          // Only the per-IP count filters on ip_hash; the global one doesn't.
          let scopedToIp = false;
          let windowed = false;
          const chain = {
            eq(col: string) {
              if (col === "ip_hash") scopedToIp = true;
              return chain;
            },
            gte(col: string) {
              if (col === "created_at") windowed = true;
              return chain;
            },
            then: (res: (v: { count: number | null; error: PostgrestError | null }) => unknown) => {
              // `??` would fold an explicit null back into 0 and quietly undo
              // whatever the caller asked for.
              const asked = scopedToIp ? o.ipCount : o.globalCount;
              if (scopedToIp) seen.ipCountWindowed = windowed;
              else seen.globalCountWindowed = windowed;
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
  const { client, seen } = fakeDb({ ipCount: 0, globalCount: 5 });
  await claimDemo("hash-abc", client);
  assert.equal(seen.inserted.length, 1);
});

// ── the ceiling the environment sets ───────────────────────────
/**
 * `GLOBAL_PER_DAY` is read once, at import, so it cannot be varied per test —
 * which is exactly why the reading is a function. The matrix goes to the
 * function.
 *
 * The direction that matters is one-way. Every unreadable value has to land on
 * the default and never above it, because this is the only limiter in the app
 * that fails closed and the only endpoint that spends money with no account
 * behind it. A parser that answered `Infinity` to a typo would not look like a
 * bug in any log; it would look like a demo nobody was capping.
 */
test("an unset variable is the number that was hardcoded here before it existed", () => {
  assert.equal(globalPerDay(undefined), DEFAULT_GLOBAL_PER_DAY);
  assert.equal(DEFAULT_GLOBAL_PER_DAY, 200, "the pre-variable default was 200");
});

test("a plain number is the ceiling, above and below the default", () => {
  assert.equal(globalPerDay("500"), 500);
  assert.equal(globalPerDay("50"), 50);
  assert.equal(globalPerDay("1"), 1);
  assert.equal(globalPerDay("  500  "), 500, "a variable pasted with whitespace still reads");
});

test("zero is an instruction, not a mistake — it closes the demo", () => {
  // The one value a fail-closed parser can take at face value: it errs in the
  // direction the whole file errs in, and it is the kill switch the owner can
  // reach without a deploy of code.
  assert.equal(globalPerDay("0"), 0);
});

test("nothing the parser cannot read lifts the cap", () => {
  // Named one at a time rather than in a loop, because the failure message
  // should say WHICH input opened the endpoint.
  for (const raw of [
    "", "   ", "abc", "two hundred", "20 0",
    // Number("Infinity") is Infinity, and this is the input that would end the
    // ceiling outright: `globalCount >= Infinity` is false for every count
    // there will ever be.
    "Infinity", "-Infinity", "NaN",
    // parseInt reads each of these as a number the owner did not type.
    "200abc", "500/day", "1_000", "5,000",
    // Not integers, or not positive.
    "-1", "-500", "1.5", "2e3", "0x10", "+500",
    // Past the point digits round-trip.
    "9007199254740993", "99999999999999999999",
  ]) {
    assert.equal(globalPerDay(raw), DEFAULT_GLOBAL_PER_DAY, `"${raw}" must not change the ceiling`);
  }
});

test("whatever it answers is a finite integer that is not negative", () => {
  // The property, rather than the list: the caps compare with `>=`, and any
  // answer that is not a real count is an answer no count can ever reach.
  for (const raw of [undefined, "", "500", "0", "Infinity", "-1", "1.5", "abc", "9e99"]) {
    const n = globalPerDay(raw);
    assert.ok(Number.isSafeInteger(n), `${raw} gave ${n}`);
    assert.ok(n >= 0, `${raw} gave ${n}`);
  }
});

test("the exported constant is what the parser makes of the environment", () => {
  // The wiring itself: without this, the const could drift back to a literal
  // and every test above would still pass while the variable did nothing.
  assert.equal(GLOBAL_PER_DAY, globalPerDay(process.env.ANON_TRY_GLOBAL_PER_DAY));
});

// ── the caps ──────────────────────────────────────────────────────────────
test("one demo below the per-IP cap still passes", async () => {
  const { client } = fakeDb({ ipCount: ANON_PACKS_PER_IP - 1, globalCount: 0 });
  assert.equal((await claimDemo("hash-abc", client)).status, "ok");
});

test("at the per-IP cap it refuses, and spends nothing", async () => {
  const { client, seen } = fakeDb({ ipCount: ANON_PACKS_PER_IP, globalCount: 0 });
  assert.deepEqual(await claimDemo("hash-abc", client), { status: "ip_limit" });
  assert.deepEqual(seen.inserted, [], "a refused visitor must not be logged");
});

test("the per-IP cap is lifetime; only the global one rolls over", async () => {
  // One demo per visitor, EVER. A date filter on the ip_hash count would
  // re-open the demo every midnight and turn "more requires signup" into a
  // sentence with a 24-hour hole in it. The global daily ceiling, meanwhile,
  // must stay windowed or the demo dies for good the day row 200 lands.
  const { client, seen } = fakeDb({ ipCount: 0, globalCount: 0 });
  await claimDemo("hash-abc", client);
  assert.equal(seen.ipCountWindowed, false, "the per-IP count must not be limited to a window");
  assert.equal(seen.globalCountWindowed, true, "the global count must stay a daily window");
});

test("at the global cap it refuses even for an IP that has used nothing", async () => {
  const { client, seen } = fakeDb({ ipCount: 0, globalCount: GLOBAL_PER_DAY });
  assert.deepEqual(await claimDemo("fresh-visitor", client), { status: "global_limit" });
  assert.deepEqual(seen.inserted, []);
});

test("over the cap counts as at it — the check is >=, not ===", async () => {
  // A row inserted by a race would otherwise slip past an equality check and
  // leave the endpoint uncapped from then on.
  const { client } = fakeDb({ ipCount: ANON_PACKS_PER_IP + 9, globalCount: 0 });
  assert.deepEqual(await claimDemo("hash-abc", client), { status: "ip_limit" });
});

test("when both caps are blown, the global one is the answer", async () => {
  // Whose IP it is stops mattering once the day's budget is gone, and "come
  // back tomorrow" is the more useful sentence than "you personally are done".
  const { client } = fakeDb({ ipCount: ANON_PACKS_PER_IP, globalCount: GLOBAL_PER_DAY });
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
 * spending: one is the day's entire budget, the other is every visitor's one.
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
  // internet behind one edge node and cap everyone at its one shared demo.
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

// ── folding the demo into the account it became ───────────────────────────
/**
 * claimAnonPack is the other temperament: everyone here has an account, so it
 * fails OPEN — bookkeeping must never block a generation. What's pinned instead
 * is the exactly-once shape: the `claimed_by is null` filter is the whole race,
 * and the api_usage charge only follows a claim that stuck.
 */
type ClaimOpts = {
  mine?: { id: unknown }[];
  mineError?: PostgrestError;
  unclaimed?: { id: unknown }[];
  findError?: PostgrestError;
  claimed?: { id: unknown }[];
  claimError?: PostgrestError;
  chargeError?: PostgrestError;
};

function fakeClaimDb(o: ClaimOpts = {}) {
  const seen = {
    updates: [] as { row: unknown; filters: [string, unknown][] }[],
    charges: [] as unknown[],
    lookedForUnclaimed: false,
  };

  const client = {
    from(table: string) {
      if (table === "api_usage") {
        return {
          insert(row: unknown) {
            seen.charges.push(row);
            return Promise.resolve({ error: o.chargeError ?? null });
          },
        };
      }
      return {
        select() {
          // The two reads are told apart by what they filter on: "have I
          // already folded this user" filters on claimed_by, "is there a row
          // to claim" on ip_hash.
          let asked: "mine" | "unclaimed" = "mine";
          const chain = {
            eq(col: string) {
              if (col === "ip_hash") asked = "unclaimed";
              return chain;
            },
            is: () => chain,
            order: () => chain,
            limit: () => chain,
            then: (res: (v: { data: unknown; error: PostgrestError | null }) => unknown) => {
              if (asked === "unclaimed") seen.lookedForUnclaimed = true;
              const answer =
                asked === "mine"
                  ? { data: o.mine ?? [], error: o.mineError ?? null }
                  : { data: o.unclaimed ?? [], error: o.findError ?? null };
              return Promise.resolve(answer.error ? { data: null, error: answer.error } : answer).then(res);
            },
          };
          return chain;
        },
        update(row: unknown) {
          const filters: [string, unknown][] = [];
          seen.updates.push({ row, filters });
          const chain = {
            eq(col: string, val: unknown) {
              filters.push([col, val]);
              return chain;
            },
            is(col: string, val: unknown) {
              filters.push([col, val]);
              return chain;
            },
            select: () =>
              Promise.resolve(
                o.claimError
                  ? { data: null, error: o.claimError }
                  : { data: o.claimed ?? [], error: null },
              ),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, seen };
}

test("a fresh signup claims the row and is charged one generate", async () => {
  const { client, seen } = fakeClaimDb({ unclaimed: [{ id: 7 }], claimed: [{ id: 7 }] });
  await claimAnonPack("user-1", "hash-abc", client);

  assert.equal(seen.updates.length, 1);
  assert.deepEqual(seen.updates[0].row, { claimed_by: "user-1" });
  assert.deepEqual(
    seen.updates[0].filters,
    [["id", 7], ["claimed_by", null]],
    "the update must only match the still-unclaimed row — that filter IS the race",
  );
  assert.deepEqual(seen.charges, [{ user_id: "user-1", route: "generate" }]);
});

test("a user who already claimed is charged nothing more", async () => {
  // This is the path every generation after the first takes; it must stop at
  // one indexed read, or signing up would cost a pack per pack.
  const { client, seen } = fakeClaimDb({ mine: [{ id: 7 }], unclaimed: [{ id: 7 }] });
  await claimAnonPack("user-1", "hash-abc", client);

  assert.equal(seen.lookedForUnclaimed, false);
  assert.deepEqual(seen.updates, []);
  assert.deepEqual(seen.charges, []);
});

test("no anon row behind this IP means nothing to fold, and no charge", async () => {
  // The hotel-wifi case: tried on one network, signed up on another. The demo
  // goes uncounted, which is the direction we lose in.
  const { client, seen } = fakeClaimDb({ unclaimed: [] });
  await claimAnonPack("user-1", "hash-abc", client);
  assert.deepEqual(seen.updates, []);
  assert.deepEqual(seen.charges, []);
});

test("losing the race charges nothing — the winner's account carries the demo", async () => {
  // Two signups behind one NAT reach for the same row; the second's update
  // matches nothing because claimed_by is no longer null. Charging the loser
  // anyway would bill two students for one demo.
  const { client, seen } = fakeClaimDb({ unclaimed: [{ id: 7 }], claimed: [] });
  await claimAnonPack("user-1", "hash-abc", client);
  assert.equal(seen.updates.length, 1, "the losing update itself is fine to attempt");
  assert.deepEqual(seen.charges, []);
});

test("every failure is swallowed — an account holder is never blocked by bookkeeping", async () => {
  for (const broken of [
    { mineError: ERR },
    { findError: ERR },
    { unclaimed: [{ id: 7 }], claimError: ERR },
    { unclaimed: [{ id: 7 }], claimed: [{ id: 7 }], chargeError: ERR },
  ] satisfies ClaimOpts[]) {
    const { client } = fakeClaimDb(broken);
    await quiet(() => claimAnonPack("user-1", "hash-abc", client));
  }
});

test("a failed claim never reaches the charge — claim first, charge second", async () => {
  // The ordering is the fairness property: a charge that lands without a claim
  // bills a student for a pack somebody else made.
  const { client, seen } = fakeClaimDb({ unclaimed: [{ id: 7 }], claimError: ERR });
  await quiet(() => claimAnonPack("user-1", "hash-abc", client));
  assert.deepEqual(seen.charges, []);
});

test("folding without credentials is a no-op", async () => {
  await claimAnonPack("user-1", "hash-abc", null);
});
