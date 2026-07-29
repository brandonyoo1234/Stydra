/**
 * readProfile / readPlan — the one place the client reads a profile.
 *
 * Nine screens used `.single()` for this. PostgREST answers .single() with
 * PGRST116 for "more than one row" exactly as it does for "no rows", so a user
 * with duplicate profile rows was read as having no profile — and shown the
 * upgrade wall for features they'd paid for, on every screen at once.
 *
 * The cases below are about which row wins when there's more than one, and
 * about keeping "the read failed" distinguishable from "they're on free".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { readProfile, readProfiles, readPlan, isUsernameTaken, oneRowPerUser } from "../lib/profile";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Row = Record<string, unknown>;

/** A client whose profiles select resolves to the given rows or error. */
function fakeClient(result: { data: Row[] | null; error: PostgrestError | null }) {
  const seen: { table?: string; columns?: string; filters: [string, unknown][] } = { filters: [] };

  const client = {
    from(table: string) {
      seen.table = table;
      return {
        select(columns: string) {
          seen.columns = columns;
          const chain = {
            eq(col: string, val: unknown) {
              seen.filters.push([col, val]);
              return chain;
            },
            neq(col: string, val: unknown) {
              seen.filters.push([`not:${col}`, val]);
              return chain;
            },
            in(col: string, vals: unknown[]) {
              seen.filters.push([`in:${col}`, vals]);
              return chain;
            },
            then: (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, seen };
}

const ok = (data: Row[]) => fakeClient({ data, error: null });

test("a single profile row is returned, scoped to the user", async () => {
  const { client, seen } = ok([{ plan: "pro", username: "brandon" }]);
  const { row, error } = await readProfile(client, "user-1", "plan, username");

  assert.equal(error, null);
  assert.deepEqual(row, { plan: "pro", username: "brandon" });
  assert.equal(seen.table, "profiles");
  assert.equal(seen.columns, "plan, username");
  assert.deepEqual(seen.filters, [["user_id", "user-1"]]);
});

test("no profile row is not an error — it's a user who hasn't got one yet", async () => {
  const { row, error } = await readProfile(ok([]).client, "user-1");
  assert.equal(row, null);
  assert.equal(error, null);
  assert.equal(await readPlan(ok([]).client, "user-1"), "free");
});

test("with duplicate rows the paid one wins, whichever order they arrive in", async () => {
  // This is the case .single() turned into "no profile at all". A free row
  // sitting next to a paid one is not evidence of a refund.
  assert.equal(await readPlan(ok([{ plan: "free" }, { plan: "pro" }]).client, "u"), "pro");
  assert.equal(await readPlan(ok([{ plan: "pro" }, { plan: "free" }]).client, "u"), "pro");
  assert.equal(await readPlan(ok([{ plan: "free" }, { plan: "max" }]).client, "u"), "max");
  assert.equal(await readPlan(ok([{ plan: "max" }, { plan: "pro" }]).client, "u"), "max");
});

test("a plan name we don't recognise outranks Max", async () => {
  // Adding a tier above Max shouldn't lock its subscribers out of everything
  // until this file is taught about it. Callers gate on >= a known rank, so an
  // unknown name passes every gate rather than failing all of them.
  assert.equal(await readPlan(ok([{ plan: "max" }, { plan: "ultra" }]).client, "u"), "ultra");
});

test("a row with a null or missing plan never beats a real one", async () => {
  assert.equal(await readPlan(ok([{ plan: null }, { plan: "pro" }]).client, "u"), "pro");
  assert.equal(await readPlan(ok([{}, { plan: "free" }]).client, "u"), "free");
  // Nothing usable anywhere still reads as free rather than as a failure.
  assert.equal(await readPlan(ok([{ plan: null }]).client, "u"), "free");
});

test("a failed read is null, not free", async () => {
  // The distinction the whole thing turns on. supabase-js returns { data: null,
  // error } rather than throwing, so a `?? \"free\"` on the data made every
  // outage look like a downgrade — locking subscribers out of what they pay for
  // for as long as it lasted.
  const err = { code: "57014", message: "canceling statement due to statement timeout" };
  const { client } = fakeClient({ data: null, error: err as PostgrestError });

  const { row, error } = await readProfile(client, "u");
  assert.equal(row, null);
  assert.deepEqual(error, err);
  assert.equal(await readPlan(fakeClient({ data: null, error: err as PostgrestError }).client, "u"), null);
});

test("a column list without plan still resolves duplicates by plan", async () => {
  // The ordering above is over a column the caller never asked for. Left to the
  // caller to remember, three screens didn't — including the username check
  // that decides whether somebody is marched back through onboarding — and the
  // read quietly went back to taking whichever row came first.
  const { client, seen } = ok([{ username: "brandon" }]);
  await readProfile(client, "u", "username");
  assert.equal(seen.columns, "username, plan");

  const dupes = ok([
    { username: "old", plan: "free" },
    { username: "new", plan: "pro" },
  ]);
  const { row } = await readProfile<{ username: string }>(dupes.client, "u", "username");
  assert.equal(row?.username, "new");
});

test("a caller who already asked for plan doesn't ask twice", async () => {
  // `select("plan, plan")` is not an error, but a column list that grows every
  // time it passes through here is.
  for (const columns of ["plan", "plan, username", "username, plan", "username, plan, avatar_url"]) {
    const { client, seen } = ok([{ plan: "pro" }]);
    await readProfile(client, "u", columns);
    assert.equal(seen.columns, columns);
  }
  // Not a substring match: `plan_updated_at` is a column on this table.
  const { client, seen } = ok([{}]);
  await readProfile(client, "u", "plan_updated_at");
  assert.equal(seen.columns, "plan_updated_at, plan");
});

test("the whole row already includes the plan", async () => {
  const { client, seen } = ok([{ plan: "pro" }]);
  await readProfile(client, "u");
  assert.equal(seen.columns, "*");
});

test("readPlan asks only for the plan column", async () => {
  const { client, seen } = ok([{ plan: "pro" }]);
  await readPlan(client, "u");
  assert.equal(seen.columns, "plan");
});

test("a username held by somebody else is taken", async () => {
  const { client, seen } = ok([{ user_id: "someone-else" }]);
  const { taken, error } = await isUsernameTaken(client, "brandon");

  assert.equal(taken, true);
  assert.equal(error, null);
  assert.deepEqual(seen.filters, [["username", "brandon"]]);
});

test("a username nobody holds is free", async () => {
  const { taken, error } = await isUsernameTaken(ok([]).client, "brandon");
  assert.equal(taken, false);
  assert.equal(error, null);
});

test("a name held twice reads as taken, not as available", async () => {
  // The .single() this replaces answered two matching rows with PGRST116 —
  // indistinguishable from no rows — so a name already taken twice reported as
  // free and the save then died on the unique index.
  const { taken } = await isUsernameTaken(ok([{ user_id: "a" }, { user_id: "b" }]).client, "brandon");
  assert.equal(taken, true);
});

test("keeping your own username isn't a collision with yourself", async () => {
  const { client, seen } = ok([]);
  await isUsernameTaken(client, "brandon", "me");
  assert.deepEqual(seen.filters, [["username", "brandon"], ["not:user_id", "me"]]);
});

test("a failed check is reported rather than read as available", async () => {
  // Telling someone a name is free because the lookup timed out sends them
  // into a write that fails on the unique index with nothing to act on.
  const err = { code: "57014", message: "statement timeout" };
  const { client } = fakeClient({ data: null, error: err as PostgrestError });
  const { taken, error } = await isUsernameTaken(client, "brandon");

  assert.equal(taken, false);
  assert.deepEqual(error, err);
});

test("readProfiles keys the batch by user id", async () => {
  const { client, seen } = ok([
    { user_id: "a", username: "ana" },
    { user_id: "b", username: "bo" },
  ]);
  const { rows, error } = await readProfiles<{ user_id: string; username: string }>(
    client, ["a", "b"], "user_id, username"
  );

  assert.equal(error, null);
  assert.equal(rows.get("a")?.username, "ana");
  assert.equal(rows.get("b")?.username, "bo");
  assert.deepEqual(seen.filters, [["in:user_id", ["a", "b"]]]);
});

test("readProfiles asks for each id once", async () => {
  // The friends list derives these ids from rows that can name the same person
  // twice — a pending request and an accepted one, say.
  const { client, seen } = ok([]);
  await readProfiles(client, ["a", "b", "a"], "user_id");
  assert.deepEqual(seen.filters, [["in:user_id", ["a", "b"]]]);
});

test("readProfiles asks nothing at all for an empty list", async () => {
  // `.in("user_id", [])` is a real query that always matches nothing — a round
  // trip to learn what the caller already knew.
  const { client, seen } = ok([{ user_id: "a" }]);
  const { rows } = await readProfiles(client, []);
  assert.equal(rows.size, 0);
  assert.equal(seen.table, undefined);
});

test("readProfiles resolves duplicates the same way readProfile does", async () => {
  // .find(), which this replaces, took whichever row PostgREST returned first.
  const paidFirst = ok([
    { user_id: "a", plan: "pro", username: "paid" },
    { user_id: "a", plan: "free", username: "free" },
  ]);
  const freeFirst = ok([
    { user_id: "a", plan: "free", username: "free" },
    { user_id: "a", plan: "pro", username: "paid" },
  ]);

  const a = await readProfiles<{ username: string }>(paidFirst.client, ["a"], "user_id, plan, username");
  const b = await readProfiles<{ username: string }>(freeFirst.client, ["a"], "user_id, plan, username");
  assert.equal(a.rows.get("a")?.username, "paid");
  assert.equal(b.rows.get("a")?.username, "paid");
});

test("readProfiles skips rows with no usable user_id rather than keying on undefined", async () => {
  const { rows } = await readProfiles(ok([{ username: "orphan" }, { user_id: "a" }]).client, ["a"], "user_id, username");
  assert.deepEqual([...rows.keys()], ["a"]);
});

test("a failed batch read is an error and an empty map, never a partial answer", async () => {
  // Same rule as readProfile: a screen must not read a timeout as "nobody has
  // a username" and render a list of placeholders as though that were the data.
  const err = { code: "57014", message: "statement timeout" };
  const { client } = fakeClient({ data: null, error: err as PostgrestError });
  const { rows, error } = await readProfiles(client, ["a"]);

  assert.equal(rows.size, 0);
  assert.deepEqual(error, err);
});

// ── the reads that can't be keyed by id ────────────────────────────────────

test("a person matched twice is drawn once", () => {
  // The friends search matches on the name, not the id, so a duplicate row is
  // two cards for one person — each with its own Add button, of which the
  // second appears to do nothing — and two of the ten result slots.
  const rows = [
    { user_id: "a", username: "ana" },
    { user_id: "b", username: "bo" },
    { user_id: "a", username: "ana" },
  ];
  assert.deepEqual(oneRowPerUser(rows), [
    { user_id: "a", username: "ana" },
    { user_id: "b", username: "bo" },
  ]);
});

test("the first row for a person is the one kept, and the order is left alone", () => {
  // Nothing here ranks: these rows carry no `plan` to rank by, deliberately —
  // another student's tier is not this browser's business. Whatever the caller
  // sorts by afterwards has to still see the list it handed over.
  const rows = [
    { user_id: "a", username: "first" },
    { user_id: "a", username: "second" },
  ];
  assert.deepEqual(oneRowPerUser(rows), [{ user_id: "a", username: "first" }]);
});

test("a row with no usable user_id is dropped rather than drawn", () => {
  // That field is the React key and it is what the Add button sends back, so a
  // card without one is a row that can't be acted on.
  const rows = [{ username: "orphan" }, { user_id: "", username: "blank" }, { user_id: "a" }];
  assert.deepEqual(oneRowPerUser(rows), [{ user_id: "a" }]);
});

test("collapsing the duplicates leaves the caller's list alone", () => {
  const rows = [{ user_id: "a" }, { user_id: "a" }];
  oneRowPerUser(rows);
  assert.equal(rows.length, 2);
});

// ── nothing reads profiles around this file ────────────────────────────────

/**
 * Every read of `profiles` that doesn't go through this module, and the reason
 * it is allowed to.
 *
 * `profiles` has no unique index — db/profiles-unique.sql is still to be run,
 * and the write racing the Lemon Squeezy webhook is what makes the duplicates —
 * so a read that just takes what came back takes whichever row PostgREST
 * happened to return first. That is not a tie-break, it is a coin flip, and on
 * this table one side of it says `free`.
 *
 * app/profile/page.tsx is the reason this guard exists rather than a comment:
 * it ordered by `created_at` ascending and took row 0, so on the one screen
 * that exists to show somebody their subscription, a customer whose paid row
 * arrived second was shown the Free badge and a button to buy what they had
 * already bought.
 */
const DIRECT_READS: Record<string, { why: string; resolves: RegExp }> = {
  "lib/profile.ts": {
    why: "the implementation — readProfile, readProfiles, isUsernameTaken.",
    resolves: /planRank\(/,
  },
  "lib/rate-limit.ts": {
    why: "planOf reads every row for the id and takes the strongest plan across them inline.",
    resolves: /planRank\(/,
  },
  "app/api/cron/reminders/route.ts": {
    why: "reads the whole table by page rather than by id, so it cannot be keyed by one.",
    resolves: /profilesByUser\(/,
  },
  "app/friends/page.tsx": {
    why: "the username search matches with ilike, so it cannot be keyed by id and must not ask for plan.",
    resolves: /oneRowPerUser\(/,
  },
};

/** Every file whose `.from("profiles")` chain goes on to `.select(`. */
function filesReadingProfiles(): string[] {
  const found = new Set<string>();
  for (const [file, source] of sources()) {
    const s = withoutComments(source);
    for (const m of s.matchAll(/\.from\(\s*"profiles"\s*\)/g)) {
      const end = s.indexOf(";", m.index);
      if (s.slice(m.index, end === -1 ? s.length : end).includes(".select(")) found.add(file);
    }
  }
  return [...found].sort();
}

test("a profile is read through lib/profile.ts, or the reason is written down", () => {
  assert.deepEqual(
    filesReadingProfiles(),
    Object.keys(DIRECT_READS).sort(),
    "a profiles read that neither goes through this file nor says why it can't",
  );
});

test("a read that had to go around this file still resolves the duplicates itself", () => {
  // The exemption is from the helper, not from the problem. Writing a reason in
  // the table above and then taking whichever row came first is the same defect
  // with a note attached.
  for (const [file, { resolves }] of Object.entries(DIRECT_READS)) {
    assert.match(withoutComments(src(file)), resolves, `${file} reads profiles and just takes what it gets`);
  }
});

test("the screen that shows a subscription reads the row the same way the paywalls do", () => {
  // Ordering by created_at and taking the first row is what showed a paying
  // customer the free badge. readProfile ranks by plan instead.
  const page = withoutComments(src("app/profile/page.tsx"));
  assert.match(page, /readProfile</, "the profile screen reads profiles by hand again");
  assert.doesNotMatch(page, /order\("created_at"/, "the profile screen is back to whichever row is oldest");
});
