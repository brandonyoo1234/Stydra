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
import { readProfile, readProfiles, readPlan, isUsernameTaken } from "../lib/profile";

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
