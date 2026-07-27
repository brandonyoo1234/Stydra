/**
 * saveProfile — the one place that creates or updates a profile row.
 *
 * The bug it exists for: four callers each did their own check-then-insert, and
 * two of them racing left the user with two profile rows. A duplicate profile
 * silently voids a subscription — every plan read answers PGRST116 and the app
 * reads that as "no profile, so free". See db/profiles-unique.sql.
 *
 * The client is a stub rather than a stub PostgREST because what's under test
 * is the decision sequence: update, insert only if nothing matched, and treat a
 * unique violation as "someone beat me to it" rather than as a failure.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { saveProfile } from "../lib/profile";

type Result = { data?: unknown; error?: { code?: string; message: string } | null };
type Call = { op: "update" | "insert"; payload: Record<string, unknown> };

/**
 * A client that answers each write from `answers` in order and records what it
 * was asked to do. The builder is thenable at two points — `.select()` for the
 * update-with-returning, and the terminal `.eq()` for the update without — so
 * both shapes saveProfile uses resolve.
 */
function fakeClient(answers: Result[]) {
  const calls: Call[] = [];
  let next = 0;
  const answer = () => {
    const a = answers[next++] ?? { data: [], error: null };
    return { data: a.data ?? null, error: a.error ?? null };
  };

  const client = {
    from() {
      return {
        update(payload: Record<string, unknown>) {
          calls.push({ op: "update", payload });
          const settled = answer();
          return {
            eq: () => ({
              select: () => Promise.resolve(settled),
              then: (res: (v: Result) => unknown) => Promise.resolve(settled).then(res),
            }),
          };
        },
        insert(payload: Record<string, unknown>) {
          calls.push({ op: "insert", payload });
          const settled = answer();
          return { then: (res: (v: Result) => unknown) => Promise.resolve(settled).then(res) };
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, calls };
}

const ROW = [{ id: "p1" }];

test("an existing profile is updated, and nothing is inserted", async () => {
  const { client, calls } = fakeClient([{ data: ROW }]);
  const { error, created } = await saveProfile(client, "user-1", { plan: "pro" });

  assert.equal(error, null);
  assert.equal(created, false);
  assert.deepEqual(calls, [{ op: "update", payload: { plan: "pro" } }]);
});

test("a missing profile is created", async () => {
  // An UPDATE that matches nothing is not an error — which is why the
  // update-only callers reported a saved username and saved nothing.
  const { client, calls } = fakeClient([{ data: [] }, {}]);
  const { error, created } = await saveProfile(client, "user-1", { username: "ana" });

  assert.equal(error, null);
  assert.equal(created, true);
  assert.deepEqual(calls, [
    { op: "update", payload: { username: "ana" } },
    { op: "insert", payload: { user_id: "user-1", username: "ana" } },
  ]);
});

test("losing the race applies the fields to the row that won", async () => {
  // The whole point of the unique index: the second writer is told it lost
  // instead of quietly creating the duplicate that voids the subscription.
  const { client, calls } = fakeClient([
    { data: [] },
    { error: { code: "23505", message: "duplicate key value violates unique constraint" } },
    { data: ROW },
  ]);
  const { error, created } = await saveProfile(client, "user-1", { plan: "max" });

  assert.equal(error, null, "a lost race is not a failure — the row exists either way");
  assert.equal(created, false);
  assert.deepEqual(
    calls.map((c) => c.op),
    ["update", "insert", "update"],
    "the fields still have to land on the surviving row"
  );
  assert.deepEqual(calls[2].payload, { plan: "max" });
});

test("a failed update is reported and never followed by an insert", async () => {
  // Inserting after a failure we don't understand is how you create the
  // duplicate this whole change exists to prevent.
  const { client, calls } = fakeClient([{ error: { code: "42501", message: "permission denied" } }]);
  const { error } = await saveProfile(client, "user-1", { plan: "pro" });

  assert.equal(error?.code, "42501");
  assert.deepEqual(calls.map((c) => c.op), ["update"]);
});

test("a taken username is surfaced, not retried into success", async () => {
  // profiles.username has its own unique index, so 23505 does not always mean
  // "someone created the profile first". The retry is allowed to run, but the
  // conflict must survive it — reporting success would show the student a name
  // the database refused.
  const { client } = fakeClient([
    { data: [] },
    { error: { code: "23505", message: "duplicate key value violates unique constraint profiles_username_key" } },
    { error: { code: "23505", message: "duplicate key value violates unique constraint profiles_username_key" } },
  ]);
  const { error } = await saveProfile(client, "user-1", { username: "taken" });

  assert.equal(error?.code, "23505");
});

test("an insert failure that isn't a conflict is reported as-is", async () => {
  const { client, calls } = fakeClient([
    { data: [] },
    { error: { code: "42501", message: "new row violates row-level security policy" } },
  ]);
  const { error, created } = await saveProfile(client, "user-1", { plan: "pro" });

  assert.equal(error?.code, "42501");
  assert.equal(created, false);
  assert.deepEqual(calls.map((c) => c.op), ["update", "insert"]);
});

test("only the given fields are written", async () => {
  // Callers pass one field at a time (language, avatar_url, plan). Sending a
  // whole profile would let a stale page overwrite a plan the webhook just set.
  const { client, calls } = fakeClient([{ data: ROW }]);
  await saveProfile(client, "user-1", { language: "si" });

  assert.deepEqual(calls[0].payload, { language: "si" });
});
