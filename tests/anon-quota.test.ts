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
  releaseDemo,
  clientIp,
  hashIp,
  ANON_PACKS_PER_IP,
  GLOBAL_PER_DAY,
  DEFAULT_GLOBAL_PER_DAY,
  globalPerDay,
  DEFAULT_IP_PER_HOUR,
  IP_PER_HOUR,
  ipPerHour,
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
  /** The lifetime count for a cap cookie, when one is in play. */
  anonCount?: number | null;
  /** The hourly count on the IP. Falls back to `ipCount` when unset. */
  burstCount?: number | null;
  /** The error the anon_id-keyed read answers with, for the pre-migration path. */
  anonError?: PostgrestError;
  countError?: PostgrestError;
  insert?: { data: { id: unknown }[] | null; error: PostgrestError | null };
  /** The error a row carrying anon_id comes back with, as a stale schema does. */
  anonInsertError?: PostgrestError;
  deleteError?: PostgrestError;
  /** What the `anon_id = null` write answers with. See `releaseDemo`. */
  updateError?: PostgrestError;
};

function fakeDb(o: Opts = {}) {
  const seen = {
    table: undefined as string | undefined,
    inserted: [] as unknown[],
    deletedIds: [] as unknown[],
    ipCountWindowed: undefined as boolean | undefined,
    globalCountWindowed: undefined as boolean | undefined,
    // Every row-level write and what it was scoped to. A release is an update
    // and a refund is a delete, and the whole point of the first is that it is
    // not the second.
    updates: [] as { row: unknown; filters: [string, unknown][] }[],
    // Every count query, in order, as (column it was scoped to, was it
    // windowed). This is what makes "the no-cookie path is the old path" a
    // thing a test can assert rather than a thing a reader has to believe.
    queries: [] as { column: string | null; windowed: boolean }[],
  };

  const client = {
    from(table: string) {
      seen.table = table;
      return {
        select() {
          // Three shapes of count, told apart by what they filter on: the
          // lifetime one is scoped to ip_hash or to anon_id, the velocity one
          // is ip_hash *and* windowed, and the global one is neither.
          let scopedTo: string | null = null;
          let windowed = false;
          const chain = {
            eq(col: string) {
              if (col === "ip_hash" || col === "anon_id") scopedTo = col;
              return chain;
            },
            gte(col: string) {
              if (col === "created_at") windowed = true;
              return chain;
            },
            then: (res: (v: { count: number | null; error: PostgrestError | null }) => unknown) => {
              seen.queries.push({ column: scopedTo, windowed });
              // `??` would fold an explicit null back into 0 and quietly undo
              // whatever the caller asked for.
              let asked: number | null | undefined;
              if (scopedTo === "anon_id") {
                asked = o.anonCount;
                if (o.anonError) {
                  return Promise.resolve({ count: null, error: o.anonError }).then(res);
                }
              } else if (scopedTo === "ip_hash") {
                asked = windowed ? (o.burstCount === undefined ? o.ipCount : o.burstCount) : o.ipCount;
                seen.ipCountWindowed = windowed;
              } else {
                asked = o.globalCount;
                seen.globalCountWindowed = windowed;
              }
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
          const carriesAnon =
            o.anonInsertError !== undefined &&
            typeof row === "object" &&
            row !== null &&
            "anon_id" in row;
          return {
            select: () =>
              Promise.resolve(
                carriesAnon
                  ? { data: null, error: o.anonInsertError as PostgrestError }
                  : (o.insert ?? { data: [{ id: 42 }], error: null }),
              ),
          };
        },
        update(row: unknown) {
          const filters: [string, unknown][] = [];
          seen.updates.push({ row, filters });
          const chain = {
            eq(col: string, val: unknown) {
              filters.push([col, val]);
              return chain;
            },
            // Awaited directly — `releaseDemo` asks for nothing back.
            then: (res: (v: { error: PostgrestError | null }) => unknown) =>
              Promise.resolve({ error: o.updateError ?? null }).then(res),
          };
          return chain;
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
  const claim = await claimDemo("hash-abc", null, client);

  assert.deepEqual(claim, { status: "ok", attemptId: 42 });
  assert.equal(seen.table, "anon_try_usage");
  assert.deepEqual(seen.inserted, [{ ip_hash: "hash-abc" }]);
});

test("the attempt is logged before the model runs, so hanging up still counts", async () => {
  // claimDemo returning ok IS the log. If the insert ever moved after
  // generation, the cap would be bypassed by aborting the request early.
  const { client, seen } = fakeDb({ ipCount: 0, globalCount: 5 });
  await claimDemo("hash-abc", null, client);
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
  assert.equal((await claimDemo("hash-abc", null, client)).status, "ok");
});

test("at the per-IP cap it refuses, and spends nothing", async () => {
  const { client, seen } = fakeDb({ ipCount: ANON_PACKS_PER_IP, globalCount: 0 });
  assert.deepEqual(await claimDemo("hash-abc", null, client), { status: "ip_limit" });
  assert.deepEqual(seen.inserted, [], "a refused visitor must not be logged");
});

test("the per-IP cap is lifetime; only the global one rolls over", async () => {
  // One demo per visitor, EVER. A date filter on the ip_hash count would
  // re-open the demo every midnight and turn "more requires signup" into a
  // sentence with a 24-hour hole in it. The global daily ceiling, meanwhile,
  // must stay windowed or the demo dies for good the day row 200 lands.
  const { client, seen } = fakeDb({ ipCount: 0, globalCount: 0 });
  await claimDemo("hash-abc", null, client);
  assert.equal(seen.ipCountWindowed, false, "the per-IP count must not be limited to a window");
  assert.equal(seen.globalCountWindowed, true, "the global count must stay a daily window");
});

test("at the global cap it refuses even for an IP that has used nothing", async () => {
  const { client, seen } = fakeDb({ ipCount: 0, globalCount: GLOBAL_PER_DAY });
  assert.deepEqual(await claimDemo("fresh-visitor", null, client), { status: "global_limit" });
  assert.deepEqual(seen.inserted, []);
});

test("over the cap counts as at it — the check is >=, not ===", async () => {
  // A row inserted by a race would otherwise slip past an equality check and
  // leave the endpoint uncapped from then on.
  const { client } = fakeDb({ ipCount: ANON_PACKS_PER_IP + 9, globalCount: 0 });
  assert.deepEqual(await claimDemo("hash-abc", null, client), { status: "ip_limit" });
});

test("when both caps are blown, the global one is the answer", async () => {
  // Whose IP it is stops mattering once the day's budget is gone, and "come
  // back tomorrow" is the more useful sentence than "you personally are done".
  const { client } = fakeDb({ ipCount: ANON_PACKS_PER_IP, globalCount: GLOBAL_PER_DAY });
  assert.deepEqual(await claimDemo("hash-abc", null, client), { status: "global_limit" });
});

// ── every way it can fail closed ──────────────────────────────────────────
test("a failed count refuses rather than spending", async () => {
  const { client, seen } = fakeDb({ countError: ERR });
  assert.deepEqual(await quiet(() => claimDemo("hash-abc", null, client)), { status: "unavailable" });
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
      const claim = await quiet(() => claimDemo("hash-abc", null, client));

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
  assert.deepEqual(await quiet(() => claimDemo("hash-abc", null, client)), { status: "unavailable" });
});

test("no service credentials refuses without querying anything", async () => {
  const claim = await claimDemo("hash-abc", null, null);
  assert.deepEqual(claim, { status: "unavailable" });
});

test("an insert with no id still counts, it just can't be refunded", async () => {
  const { client } = fakeDb({ ipCount: 0, globalCount: 0, insert: { data: [], error: null } });
  assert.deepEqual(await claimDemo("hash-abc", null, client), { status: "ok", attemptId: null });
});

test("a non-numeric id is treated as no id rather than passed on", async () => {
  const { client } = fakeDb({
    ipCount: 0,
    globalCount: 0,
    insert: { data: [{ id: "42" }], error: null },
  });
  assert.deepEqual(await claimDemo("hash-abc", null, client), { status: "ok", attemptId: null });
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

// ── releases ──────────────────────────────────────────────────────────────
/**
 * The case a refund cannot have: the 200 went out, the stream opened, and it
 * carried no usable card. Tokens were spent, so the row may not be deleted —
 * the file header's promise is that moving the counter back costs the caller
 * nothing, and an abuser who could delete a row by making the model emit
 * nothing would have an unmetered public endpoint. But the visitor saw no
 * pack, and charging their one lifetime demo for it means the retry the page
 * invites them to make is answered with "you have already used your free demo
 * pack" — the most expensive sentence in the paid funnel.
 *
 * So a release gives back one of the three counters the row is. What each of
 * these holds is which one.
 */
test("a release clears the lifetime identity off exactly one attempt", async () => {
  const { client, seen } = fakeDb();
  await releaseDemo(7, "anon-1", client);

  assert.equal(seen.updates.length, 1);
  assert.deepEqual(seen.updates[0].row, { anon_id: null });
  assert.deepEqual(
    seen.updates[0].filters,
    [["id", 7]],
    "an update with no id filter releases every demo this table has ever counted",
  );
});

test("a release is not a refund: the row, and the spend it stands for, stays", async () => {
  // The whole of the difference. `ip_hash` and `created_at` are untouched, so
  // the hourly velocity ceiling and the global daily ceiling both still count
  // this attempt — a script looping on empty output gets its demo back and
  // still runs out of road at IP_PER_HOUR.
  const { client, seen } = fakeDb();
  await releaseDemo(7, "anon-1", client);
  assert.deepEqual(seen.deletedIds, [], "the release deleted the row it was meant to keep");
});

test("there is nothing to release without a cap cookie", async () => {
  // Without one the lifetime cap is counted on ip_hash (see claimDemo), and
  // there is no way to release that which does not also release the velocity
  // ceiling. The fix for a visitor on that path is db/anon-try-cookie.sql.
  for (const id of [null, undefined, ""]) {
    const { client, seen } = fakeDb();
    await releaseDemo(7, id, client);
    assert.deepEqual(seen.updates, [], `a ${JSON.stringify(id)} anon id wrote anyway`);
  }
});

test("there is nothing to release without an id", async () => {
  const { client, seen } = fakeDb();
  await releaseDemo(null, "anon-1", client);
  assert.deepEqual(seen.updates, [], "a null id must not become an update with no filter");
});

test("a release without credentials is a no-op", async () => {
  await releaseDemo(7, "anon-1", null);
});

test("a release that fails is swallowed — the response has already gone out", async () => {
  const { client } = fakeDb({ updateError: ERR });
  await quiet(() => releaseDemo(7, "anon-1", client));
});

test("a database with no anon_id column yet is not an error worth shouting about", async () => {
  // The claim falls back to the IP-only path when the column is missing, and
  // says so loudly once. There was never an anon_id on this row to clear, so
  // the write was never going to land and a second log line about it is noise.
  const missing = { message: "no column", details: "", hint: "", code: "42703" } as PostgrestError;
  const said: unknown[] = [];
  const real = console.error;
  console.error = (...a: unknown[]) => said.push(a);
  try {
    await releaseDemo(7, "anon-1", fakeDb({ updateError: missing }).client);
  } finally {
    console.error = real;
  }
  assert.deepEqual(said, []);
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
  /** The row found by cap cookie, when the fold is asked to look by one. */
  anonUnclaimed?: { id: unknown }[];
  anonFindError?: PostgrestError;
  claimed?: { id: unknown }[];
  claimError?: PostgrestError;
  chargeError?: PostgrestError;
};

function fakeClaimDb(o: ClaimOpts = {}) {
  const seen = {
    updates: [] as { row: unknown; filters: [string, unknown][] }[],
    charges: [] as unknown[],
    lookedForUnclaimed: false,
    /** Which columns the unclaimed lookup was tried on, in order. */
    lookedBy: [] as string[],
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
          let asked: "mine" | "unclaimed" | "unclaimedAnon" = "mine";
          const chain = {
            eq(col: string) {
              if (col === "ip_hash") asked = "unclaimed";
              if (col === "anon_id") asked = "unclaimedAnon";
              return chain;
            },
            is: () => chain,
            order: () => chain,
            limit: () => chain,
            then: (res: (v: { data: unknown; error: PostgrestError | null }) => unknown) => {
              if (asked !== "mine") {
                seen.lookedForUnclaimed = true;
                seen.lookedBy.push(asked === "unclaimedAnon" ? "anon_id" : "ip_hash");
              }
              const answer =
                asked === "mine"
                  ? { data: o.mine ?? [], error: o.mineError ?? null }
                  : asked === "unclaimedAnon"
                    ? { data: o.anonUnclaimed ?? [], error: o.anonFindError ?? null }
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
  await claimAnonPack("user-1", "hash-abc", null, client);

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
  await claimAnonPack("user-1", "hash-abc", null, client);

  assert.equal(seen.lookedForUnclaimed, false);
  assert.deepEqual(seen.updates, []);
  assert.deepEqual(seen.charges, []);
});

test("no anon row behind this IP means nothing to fold, and no charge", async () => {
  // The hotel-wifi case: tried on one network, signed up on another. The demo
  // goes uncounted, which is the direction we lose in.
  const { client, seen } = fakeClaimDb({ unclaimed: [] });
  await claimAnonPack("user-1", "hash-abc", null, client);
  assert.deepEqual(seen.updates, []);
  assert.deepEqual(seen.charges, []);
});

test("losing the race charges nothing — the winner's account carries the demo", async () => {
  // Two signups behind one NAT reach for the same row; the second's update
  // matches nothing because claimed_by is no longer null. Charging the loser
  // anyway would bill two students for one demo.
  const { client, seen } = fakeClaimDb({ unclaimed: [{ id: 7 }], claimed: [] });
  await claimAnonPack("user-1", "hash-abc", null, client);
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
    await quiet(() => claimAnonPack("user-1", "hash-abc", null, client));
  }
});

test("a failed claim never reaches the charge — claim first, charge second", async () => {
  // The ordering is the fairness property: a charge that lands without a claim
  // bills a student for a pack somebody else made.
  const { client, seen } = fakeClaimDb({ unclaimed: [{ id: 7 }], claimError: ERR });
  await quiet(() => claimAnonPack("user-1", "hash-abc", null, client));
  assert.deepEqual(seen.charges, []);
});

test("the fold does not charge for a pack that never arrived", async () => {
  // The Instagram case, end to end: the demo is generated in the in-app
  // webview and the account is made in Safari, so the cookie is gone and the
  // IP fallback is what matches the row — for a visitor whose pack is not in
  // this account and never will be. /claim sent them to /upload?carry=lost,
  // /upload sends that back on the generation, and the route passes charge:
  // false. The row is still claimed, so no other account folds it in and this
  // one is not asked for it again; the usage row is what must not be written,
  // because it would spend a second of the free plan's three on nothing.
  const { client, seen } = fakeClaimDb({ unclaimed: [{ id: 7 }], claimed: [{ id: 7 }] });
  await claimAnonPack("user-1", "hash-abc", null, client, false);
  assert.equal(seen.updates.length, 1, "the row is still claimed");
  assert.deepEqual(seen.updates[0].row, { claimed_by: "user-1" });
  assert.deepEqual(seen.charges, [], "and nothing is charged for it");
});

test("folding without credentials is a no-op", async () => {
  await claimAnonPack("user-1", "hash-abc", null, null);
});

// ── the cap cookie ─────────────────────────────────────────────────────────
/**
 * What the cookie is for, in one sentence: a mobile carrier gives thousands of
 * people one egress IP, so "one demo per IP, ever" refuses the second paid
 * click of the day and tells that person they have already used something they
 * have never seen. The cookie moves the lifetime cap onto the visitor and
 * leaves the IP holding an hourly ceiling, which is the job it can actually do.
 *
 * The branch that matters most here is the one where none of that is switched
 * on. With `ANON_COOKIE_SECRET` unset the route passes `null` and every
 * assertion below about query shape and inserted row has to come out as the
 * IP-only path did before any of this existed.
 */
const MISSING_COLUMN = {
  message: 'column anon_try_usage.anon_id does not exist',
  details: "",
  hint: "",
  code: "42703",
} as PostgrestError;

/** The count queries claimDemo made, as (column, windowed) pairs. */
const IP_ONLY_QUERIES = [
  { column: "ip_hash", windowed: false },
  { column: null, windowed: true },
];

test("without a cookie the queries and the row are the ones from before", async () => {
  const { client, seen } = fakeDb({ ipCount: 0, globalCount: 0 });
  const claim = await claimDemo("hash-abc", null, client);

  assert.deepEqual(claim, { status: "ok", attemptId: 42 });
  assert.deepEqual(
    seen.queries,
    IP_ONLY_QUERIES,
    "the no-cookie path must ask exactly what it always asked: a lifetime count " +
      "on ip_hash and the unscoped day window, and nothing else",
  );
  assert.deepEqual(seen.inserted, [{ ip_hash: "hash-abc" }], "no anon_id column in the row");
});

test("an absent cookie and an empty one are the same thing", async () => {
  for (const anon of [null, undefined, ""]) {
    const { client, seen } = fakeDb({ ipCount: 0, globalCount: 0 });
    await claimDemo("hash-abc", anon, client);
    assert.deepEqual(seen.queries, IP_ONLY_QUERIES, `${JSON.stringify(anon)} is not a cookie`);
    assert.deepEqual(seen.inserted, [{ ip_hash: "hash-abc" }]);
  }
});

test("two visitors behind one carrier IP each get their one demo", async () => {
  // The IP already has five demos on it, lifetime — which under the old cap
  // was the end of the conversation for everyone behind that carrier.
  for (const visitor of ["visitor-a", "visitor-b"]) {
    const { client, seen } = fakeDb({ ipCount: 5, globalCount: 0, anonCount: 0, burstCount: 5 });
    assert.deepEqual(
      await claimDemo("carrier-hash", visitor, client),
      { status: "ok", attemptId: 42 },
      `${visitor} is a different person from whoever else is behind this NAT`,
    );
    assert.deepEqual(seen.inserted, [{ ip_hash: "carrier-hash", anon_id: visitor }]);
  }
});

test("the same cookie never gets a second demo", async () => {
  const { client } = fakeDb({ ipCount: 0, globalCount: 0, anonCount: 1 });
  assert.deepEqual(await claimDemo("hash-abc", "visitor-a", client), { status: "ip_limit" });
});

test("the cookie path counts the lifetime on anon_id and the hour on the IP", async () => {
  const { client, seen } = fakeDb({ ipCount: 0, globalCount: 0, anonCount: 0, burstCount: 0 });
  await claimDemo("hash-abc", "visitor-a", client);
  assert.deepEqual(seen.queries, [
    { column: "anon_id", windowed: false },
    { column: null, windowed: true },
    { column: "ip_hash", windowed: true },
  ]);
});

test("an IP bursting past the hourly ceiling is refused", async () => {
  const { client } = fakeDb({
    globalCount: 0,
    anonCount: 0,
    burstCount: IP_PER_HOUR,
  });
  assert.deepEqual(await claimDemo("hash-abc", "visitor-a", client), { status: "ip_velocity" });
});

test("one under the hourly ceiling still runs", async () => {
  const { client } = fakeDb({ globalCount: 0, anonCount: 0, burstCount: IP_PER_HOUR - 1 });
  assert.equal((await claimDemo("hash-abc", "visitor-a", client)).status, "ok");
});

test("a velocity count nobody can read refuses, like every other count here", async () => {
  // countError answers every count, so this also covers the two above it; what
  // it pins is that the new query joined the fail-closed matrix rather than
  // being the one read whose failure is shrugged off.
  const { client } = fakeDb({ countError: ERR, anonCount: 0 });
  assert.deepEqual(
    await quiet(() => claimDemo("hash-abc", "visitor-a", client)),
    { status: "unavailable" },
  );
});

test("before the migration the cookie is ignored, not fatal", async () => {
  const { client, seen } = fakeDb({ ipCount: 0, globalCount: 0, anonError: MISSING_COLUMN });
  const claim = await quiet(() => claimDemo("hash-abc", "visitor-a", client));

  assert.deepEqual(claim, { status: "ok", attemptId: 42 });
  assert.deepEqual(
    seen.queries.slice(-2),
    IP_ONLY_QUERIES,
    "a deployment whose database has not had db/anon-try-cookie.sql run on it " +
      "falls back to the old cap rather than turning the demo off",
  );
  assert.deepEqual(seen.inserted, [{ ip_hash: "hash-abc" }], "and writes the old row");
});

test("a write that refuses the column falls back the same way", async () => {
  // The read can succeed against a stale schema cache and the write still be
  // refused — PGRST204 is PostgREST's own version of the same news.
  const { client, seen } = fakeDb({
    ipCount: 0,
    globalCount: 0,
    anonCount: 0,
    burstCount: 0,
    anonInsertError: { ...MISSING_COLUMN, code: "PGRST204" } as PostgrestError,
  });
  const claim = await quiet(() => claimDemo("hash-abc", "visitor-a", client));
  assert.equal(claim.status, "ok", "a missing column is a migration, not an outage");
  assert.deepEqual(
    seen.inserted[seen.inserted.length - 1],
    { ip_hash: "hash-abc" },
    "the retry writes the row the old schema has room for",
  );
});

test("a real insert failure on the cookie path still refuses", async () => {
  const { client } = fakeDb({
    globalCount: 0,
    anonCount: 0,
    burstCount: 0,
    insert: { data: null, error: ERR },
  });
  assert.deepEqual(
    await quiet(() => claimDemo("hash-abc", "visitor-a", client)),
    { status: "unavailable" },
    "only a missing column is forgiven; everything else is the fail-closed path",
  );
});

test("the hourly ceiling reads its env like every other number here", () => {
  assert.equal(ipPerHour(undefined), DEFAULT_IP_PER_HOUR);
  for (const raw of ["", " ", "-1", "1e3", "twelve", "12.5", "9007199254740993"]) {
    assert.equal(ipPerHour(raw), DEFAULT_IP_PER_HOUR, `"${raw}" must not change the ceiling`);
  }
  assert.equal(ipPerHour("50"), 50);
});

test("the fold looks by cookie first and by IP only if that finds nothing", async () => {
  const { client, seen } = fakeClaimDb({ anonUnclaimed: [{ id: 7 }], claimed: [{ id: 7 }] });
  await claimAnonPack("user-1", "hash-abc", "visitor-a", client);
  assert.deepEqual(seen.lookedBy, ["anon_id"], "the cookie found it; the IP is not consulted");
  assert.deepEqual(seen.charges.length, 1);
});

test("a cookie with no row of its own falls back to the IP", async () => {
  const { client, seen } = fakeClaimDb({ unclaimed: [{ id: 7 }], claimed: [{ id: 7 }] });
  await claimAnonPack("user-1", "hash-abc", "visitor-a", client);
  assert.deepEqual(seen.lookedBy, ["anon_id", "ip_hash"]);
});

test("the fold without a cookie asks only the IP", async () => {
  const { client, seen } = fakeClaimDb({ unclaimed: [{ id: 7 }], claimed: [{ id: 7 }] });
  await claimAnonPack("user-1", "hash-abc", null, client);
  assert.deepEqual(seen.lookedBy, ["ip_hash"]);
});

test("the fold survives a database that has no anon_id column yet", async () => {
  const { client, seen } = fakeClaimDb({
    anonFindError: MISSING_COLUMN,
    unclaimed: [{ id: 7 }],
    claimed: [{ id: 7 }],
  });
  await quiet(() => claimAnonPack("user-1", "hash-abc", "visitor-a", client));
  assert.deepEqual(seen.lookedBy, ["anon_id", "ip_hash"]);
  assert.equal(seen.charges.length, 1, "the pack is still folded in");
});
