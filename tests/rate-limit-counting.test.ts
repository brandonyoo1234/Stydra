/**
 * What the fair-use limiter does when the database won't answer.
 *
 * The limiter exists for one reason: this app calls Anthropic and ElevenLabs on
 * a budget that has no headroom in it. So the failure that matters isn't the
 * limiter refusing someone it shouldn't — it's the limiter quietly ceasing to
 * be a limiter. supabase-js resolves with `{ error }` instead of throwing, and
 * every result in `meterRequest` used to be destructured without it: a count
 * that failed read as null, `?? 0` turned that into "no usage yet", and a log
 * write that failed left no trace at all. One wrong RLS policy on `api_usage`
 * and every check answers "under the limit" forever, with nothing in the
 * product looking wrong.
 *
 * It used to allow the request in that state. It now answers `unavailable`,
 * which `enforceRateLimit` refuses on every route that spends model tokens: an
 * outage that switches the limiter off is the window a scripted caller spends
 * in. And it still says why, in the log.
 *
 * The row is written before anything is counted, so every count here includes
 * the request being metered. The fake below adds the rows it was sent to the
 * number it was told, which keeps `recent: perMinute` meaning what it always
 * meant here: that many requests before this one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { meterRequest, fairUseCap, LIMITS, spendRoutes, voidRoute } from "../lib/rate-limit";
import { monthStartIso } from "../lib/usage-month";

const ERR = { message: "permission denied for table api_usage", details: "", hint: "", code: "42501" } as PostgrestError;

const ROUTE = "generate" as const;
const { perMinute, perMonth } = LIMITS[ROUTE];

type Opts = {
  /** Requests in the last minute, or an error instead of a number. */
  recent?: number | PostgrestError;
  /** Requests this month, or an error instead of a number. */
  month?: number | PostgrestError;
  insertError?: PostgrestError;
};

/**
 * Which of the two counts a read is, from the lower bound it asked for.
 *
 * They used to be told apart by the order they were issued in, which was sound
 * while the limiter awaited one and then the other, and became a coin flip the
 * moment it asked for both at once. The fake would have gone on answering, with
 * the two numbers swapped, and every assertion in this file would quietly have
 * been about the other read.
 *
 * The bound is what actually distinguishes them, and it is also the thing the
 * limiter is being trusted to get right — a window that is neither the month's
 * start nor the last minute fails here rather than being filed as the burst one.
 */
function windowOf(since: unknown): "recent" | "month" {
  assert.equal(typeof since, "string", "a count with no created_at bound counts the whole table");
  const bound = String(since);
  if (bound === monthStartIso()) return "month";
  const at = Date.parse(bound);
  assert.ok(
    Number.isFinite(at) && Date.now() - at <= 5 * 60_000,
    `neither this month's start nor a recent burst window: ${bound}`,
  );
  return "recent";
}

/**
 * A database that answers the two counting reads and records what was asked.
 *
 * Both are `head: true` counts, which resolve at the end of the chain rather
 * than at a `.select()` — so the answer is chosen when the chain is read back,
 * by which point every filter on it has been recorded.
 */
function fakeDb(o: Opts = {}) {
  const seen = {
    /** "insert" and "count", in the order the limiter issued them. */
    order: [] as string[],
    tables: [] as string[],
    inserted: [] as unknown[],
    filters: [] as [string, unknown][][],
    /**
     * How many reads had been issued by the time each one was answered. Two
     * awaited one after the other give [1, 2]; two asked together give [2, 2],
     * because both chains are built before either of them is read back.
     */
    openWhenRead: [] as number[],
  };

  const client = {
    from(table: string) {
      seen.tables.push(table);
      return {
        select() {
          const filters: [string, unknown][] = [];
          seen.filters.push(filters);
          const chain = {
            eq(col: string, val: unknown) {
              filters.push([col, val]);
              return chain;
            },
            gte(col: string, val: unknown) {
              filters.push([col, val]);
              return chain;
            },
            /**
             * Recorded exactly like `eq`, because to this fake the only thing a
             * filter is is a column and the value it was given. The limiter
             * moved the route filter from `eq` to `in` when a spent-but-undone
             * attempt started being parked on a second route name instead of
             * being deleted; without this method the chain simply stopped
             * existing and every test in the file died on the same TypeError.
             */
            in(col: string, vals: unknown) {
              filters.push([col, vals]);
              return chain;
            },
            then: (res: (v: unknown) => unknown) => {
              seen.order.push("count");
              seen.openWhenRead.push(seen.filters.length);
              const answer =
                windowOf(filters.find(([col]) => col === "created_at")?.[1]) === "month"
                  ? o.month
                  : o.recent;
              const settled =
                typeof answer === "object" && answer !== null
                  ? { count: null, error: answer }
                  : { count: (answer ?? 0) + (o.insertError ? 0 : seen.inserted.length), error: null };
              return Promise.resolve(settled).then(res);
            },
          };
          return chain;
        },
        insert(row: unknown) {
          seen.order.push("insert");
          seen.inserted.push(row);
          return Promise.resolve({ error: o.insertError ?? null });
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, seen };
}

/** Run something whose failure path is expected to log, and capture what it said. */
async function logged<T>(fn: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const real = console.error;
  const lines: string[] = [];
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(" "));
  try {
    return { value: await fn(), lines };
  } finally {
    console.error = real;
  }
}

// ── the ordinary path ─────────────────────────────────────────────────────
test("a request under both caps goes ahead and is counted", async () => {
  const { client, seen } = fakeDb({ recent: 0, month: 0 });
  assert.deepEqual(await meterRequest(client, "user-1", ROUTE), { verdict: "ok", logged: true });
  assert.deepEqual(seen.inserted, [{ user_id: "user-1", route: ROUTE }]);
  assert.deepEqual(new Set(seen.tables), new Set(["api_usage"]));
});

test("the count is scoped to this user and this route's whole family", async () => {
  // Without both filters the burst cap is shared across every route in the
  // app, or across every account — either one refuses people who did nothing.
  //
  // The route filter used to be `["route", ROUTE]` and is now the list
  // `spendRoutes(ROUTE)`. That is a change of premise, not a loosening, and
  // the reason is the whole point of these two meters: an attempt whose output
  // never reached the student comes off their pack quota but must not come off
  // the burst and fair-use caps, because the model still ran on 8000 tokens of
  // budget and "hand the attempt back when the output was unusable" is a lever
  // a caller can pull on purpose. So the route is renamed rather than deleted,
  // and this read is the one that has to keep seeing it under its new name.
  const { client, seen } = fakeDb({ recent: 0, month: 0 });
  await meterRequest(client, "user-1", ROUTE);
  for (const filters of seen.filters) {
    assert.deepEqual(filters.slice(0, 2), [
      ["user_id", "user-1"],
      ["route", spendRoutes(ROUTE)],
    ]);
  }
});

test("the counted family is this route plus its voided form, and nothing else", async () => {
  // Pinned separately from the filter above so the two ways of getting this
  // wrong fail with different names. Dropping ROUTE stops counting ordinary
  // spend; dropping the voided name is the unmetered-Sonnet hole reopening;
  // and a third entry would be some other route's spend charged to this cap.
  assert.deepEqual(spendRoutes(ROUTE), [ROUTE, voidRoute(ROUTE)]);
  assert.notEqual(voidRoute(ROUTE), ROUTE, "a void that reuses the name undoes nothing");
  assert.ok(
    voidRoute(ROUTE).startsWith(ROUTE),
    "the voided name has to carry the route in it, or this filter cannot find it",
  );
});

// ── the caps still bite ───────────────────────────────────────────────────
test("at the burst cap it refuses, and says there is a row to give back", async () => {
  // A refusal still costs nothing: `logged: true` is what tells
  // enforceRateLimit to refund the row this request was counted with.
  const { client, seen } = fakeDb({ recent: perMinute, month: 0 });
  assert.deepEqual(await meterRequest(client, "user-1", ROUTE), { verdict: "burst", logged: true });
  assert.equal(seen.inserted.length, 1);
});

test("at the monthly cap it refuses", async () => {
  const { client, seen } = fakeDb({ recent: 0, month: perMonth });
  assert.deepEqual(await meterRequest(client, "user-1", ROUTE), { verdict: "month", logged: true });
  assert.equal(seen.inserted.length, 1);
});

test("the row is written before anything is counted", async () => {
  // Count-then-insert let a burst of parallel requests all read the count from
  // before any of them landed, and all pass.
  const { client, seen } = fakeDb({ recent: 0, month: 0 });
  await meterRequest(client, "user-1", ROUTE);
  assert.deepEqual(seen.order, ["insert", "count", "count"]);
});

test("requests fired together can't all get through on the same stale count", async () => {
  // One database, a burst of requests asked at once. Every insert is in before
  // the counts are read, which is the worst case for count-then-insert and the
  // case insert-first is for.
  const { client } = fakeDb({ recent: 0, month: 0 });
  const burst = await Promise.all(
    Array.from({ length: perMinute + 3 }, () => meterRequest(client, "user-1", ROUTE)),
  );
  const passed = burst.filter((m) => m.verdict === "ok").length;
  assert.ok(passed <= perMinute, `${passed} of ${burst.length} passed a burst cap of ${perMinute}`);
  assert.ok(burst.every((m) => m.logged), "every refused row is flagged to be given back");
});

test("one under either cap still passes", async () => {
  const { client } = fakeDb({ recent: perMinute - 1, month: perMonth - 1 });
  assert.equal((await meterRequest(client, "user-1", ROUTE)).verdict, "ok");
});

// ── the failures that used to be invisible ────────────────────────────────
test("a count that failed is not read as zero usage", async () => {
  // The whole point. `?? 0` on a null count said "nothing used this month" for
  // every request, so a broken policy on api_usage removed the limiter and
  // left no evidence anywhere except the Anthropic invoice.
  const { client } = fakeDb({ recent: ERR, month: ERR });
  const { value, lines } = await logged(() => meterRequest(client, "user-1", ROUTE));

  assert.deepEqual(value, { verdict: "unavailable", logged: true }, "an unread count is not a pass");
  assert.equal(lines.length, 2, "both counts failed, and both said so");
  for (const line of lines) {
    assert.match(line, /rate-limit/);
    assert.match(line, /count/);
    assert.match(line, /user-1/);
    assert.match(line, new RegExp(ROUTE));
    assert.match(line, /permission denied/, "the database's reason, not a generic one");
  }
});

test("a failed burst count doesn't skip the monthly one", async () => {
  // The monthly cap is the expensive one, and the two reads differ only by a
  // date — whatever broke the first may well leave the second readable. Both
  // are in flight before either answers now, which makes this harder to lose,
  // but the verdict is still the thing being pinned.
  const { client } = fakeDb({ recent: ERR, month: perMonth });
  const { value } = await logged(() => meterRequest(client, "user-1", ROUTE));
  assert.equal(value.verdict, "month");
});

test("the two counts are asked at once, not one after the other", async () => {
  // They were two serial round trips in front of every metered request in the
  // app, preserving an ordering that was never one: the burst verdict still
  // wins, it just no longer has to arrive before the monthly question may be
  // asked. Read off the shape of the calls rather than a stopwatch — the fake
  // records how many reads were outstanding when each of them was answered.
  const { client, seen } = fakeDb({ recent: 0, month: 0 });
  await meterRequest(client, "user-1", ROUTE);
  assert.deepEqual(seen.openWhenRead, [2, 2], "one count waited for the other to come back");
});

test("a burst refusal is still a burst refusal, not this month's sentence", async () => {
  // Both counts run now, so a request that is over both caps has two true
  // answers available and has to keep giving the one it gave before. "Wait a
  // few seconds" is retryable; "reach out if you genuinely need more" is the
  // month, and telling someone that for a double-click is a support email.
  const { client, seen } = fakeDb({ recent: perMinute, month: perMonth });
  assert.deepEqual(await meterRequest(client, "user-1", ROUTE), { verdict: "burst", logged: true });
  assert.equal(seen.inserted.length, 1);
});

test("a request that couldn't be logged is not waved through, and says so", async () => {
  // This is the one that compounds: if the request went through with no row
  // written, the next check would count the same number as this one did, and
  // every request thereafter would be under the limit because none of them
  // ever land. Nothing is counted either — there is no row to count with.
  const { client, seen } = fakeDb({ recent: 0, month: 0, insertError: ERR });
  const { value, lines } = await logged(() => meterRequest(client, "user-1", ROUTE));

  assert.deepEqual(value, { verdict: "unavailable", logged: false });
  assert.equal(seen.inserted.length, 1, "it tried");
  assert.deepEqual(seen.order, ["insert"]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /couldn't log usage/);
  assert.match(lines[0], /permission denied/);
});

test("nothing is logged when nothing failed", async () => {
  // A limiter that cries wolf on every ordinary request is a limiter whose
  // logs nobody reads, which is the same as not logging at all.
  const { client } = fakeDb({ recent: 0, month: 0 });
  const { lines } = await logged(() => meterRequest(client, "user-1", ROUTE));
  assert.deepEqual(lines, []);
});

// ── the ceiling depends on who is paying ──────────────────────────────────
/**
 * The monthly cap used to be one number per route, applied to everybody. What
 * a plan bought stopped at `PLAN_*_QUOTA`, and this limiter sat underneath it
 * refusing Max at the same count as free — see tests/fair-use-vs-plan.test.ts
 * for the arithmetic that made $24.99 worth nothing on photo solves.
 *
 * The cap is per-plan now, and the plan arrives as a function so that the
 * profiles read only happens where it can change the answer. That laziness is
 * behaviour, not an optimisation detail: it is one round trip added to every
 * metered request in the app if it stops working.
 */
test("a subscriber is not refused at the free tier's ceiling", async () => {
  const { client, seen } = fakeDb({ recent: 0, month: perMonth });
  const paid = await meterRequest(client, "user-1", ROUTE, async () => "max");
  assert.deepEqual(paid, { verdict: "ok", logged: true });
  assert.equal(seen.inserted.length, 1, "and the request counts toward their own ceiling");
});

test("a free account is still refused there", async () => {
  const { client } = fakeDb({ recent: 0, month: perMonth });
  const free = await meterRequest(client, "user-1", ROUTE, async () => "free");
  assert.deepEqual(free, { verdict: "month", logged: true });
});

test("a subscriber is refused at their own ceiling", async () => {
  const { client } = fakeDb({ recent: 0, month: fairUseCap(ROUTE, "max") });
  const over = await meterRequest(client, "user-1", ROUTE, async () => "max");
  assert.deepEqual(over, { verdict: "month", logged: true });
});

test("the plan is only fetched when it could change the answer", async () => {
  // Under the free ceiling no plan can raise it, so asking is a wasted round
  // trip in front of every metered request in the app — which is the reason
  // this is a function and not a value.
  let asks = 0;
  const who = async () => {
    asks++;
    return "max";
  };

  const { client } = fakeDb({ recent: 0, month: perMonth - 1 });
  await meterRequest(client, "user-1", ROUTE, who);
  assert.equal(asks, 0, "the ordinary request paid for a profiles read");

  const { client: atCap } = fakeDb({ recent: 0, month: perMonth });
  await meterRequest(atCap, "user-1", ROUTE, who);
  assert.equal(asks, 1, "the request at the ceiling didn't ask who was paying");

  const { client: bursting } = fakeDb({ recent: perMinute, month: perMonth });
  await meterRequest(bursting, "user-1", ROUTE, who);
  assert.equal(asks, 1, "a burst refusal is the same on every plan and asked anyway");
});

test("a plan read that failed is neither the free tier nor Max's", async () => {
  // planOf answers null when the query itself failed. Reading that as free
  // refuses a subscriber over our outage; reading it as Max hands a free
  // account eight times its ceiling. At the ceiling it is the one thing that
  // decides, so the answer is that we couldn't tell.
  const { client } = fakeDb({ recent: 0, month: perMonth });
  assert.deepEqual(await meterRequest(client, "user-1", ROUTE, async () => null), {
    verdict: "unavailable",
    logged: true,
  });
});

test("with nobody to ask, the free ceiling is what applies", async () => {
  // Every call site passes one. If one ever stops, the failure has to be a
  // limiter that is too strict rather than one that isn't there.
  const { client } = fakeDb({ recent: 0, month: perMonth });
  assert.deepEqual(await meterRequest(client, "user-1", ROUTE), {
    verdict: "month",
    logged: true,
  });
});
