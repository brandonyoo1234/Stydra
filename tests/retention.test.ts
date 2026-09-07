/**
 * The fbclid retention scrub, and the thing that makes it repeat.
 *
 * db/fbclid-retention.sql argues its policy at length: clear Meta's click id
 * after thirty days, keep every row, because the funnel rows are the
 * denominator of every rate the ad spend is judged on. That argument is only
 * worth the file it is written in if the scrub runs again tomorrow, and the
 * file's own scheduler is `pg_cron` — an extension this project does not have
 * enabled, and cannot enable from the SQL editor. What it does instead is
 * `raise notice` and stop, which is a retention policy that ran once.
 *
 * So the repeat comes from the daily cron the app already has. That moves the
 * promise into TypeScript, and this file is what holds it there. Four things
 * can quietly break it — three the scrub, one the evidence that it ran — and
 * none of them are visible in a type check:
 *
 *  1. **The call stops happening**, or moves behind work that can die first.
 *     app/api/cron/reminders/route.ts walks every user, sends email, and has a
 *     300-second ceiling. A scrub placed after that walk is a scrub that skips
 *     the day the walk times out — and Vercel Cron records a timed-out run the
 *     same way it records a quiet one.
 *  2. **The schedule stops existing.** The route is only daily because
 *     vercel.json says so. Nothing else in the repository would notice.
 *  3. **The run stops being legible.** A retention policy that repeats is only
 *     worth the privacy notice it licenses if somebody can tell that it is
 *     still repeating, and the counts used to live only in an HTTP response
 *     body that Vercel Cron discards.
 *  4. **The revokes reach `service_role`.** The migration revokes EXECUTE from
 *     `public`, `anon` and `authenticated` — deliberately, because a function
 *     in `public` is a PostgREST endpoint any browser holding the publishable
 *     key may call. Add `service_role` to that list, for symmetry or out of
 *     caution, and the scrub still passes every test that runs SQL nowhere and
 *     fails in production with a 42501 nobody is watching for.
 *
 * The scrub's own SQL is covered by tests/fbclid-retention.test.ts. This file
 * is about the call site.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { scrubFbclid } from "../lib/retention";
import { src } from "./source-scan";
import { withoutComments, withoutSqlComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const SCRUB = readFileSync(join(ROOT, "db/fbclid-retention.sql"), "utf8");
const ROUTE = src("app/api/cron/reminders/route.ts");

/** A client that records the rpc it was asked for and answers with `reply`. */
function stub(reply: { data?: unknown; error?: { message: string } | null }) {
  const calls: { fn: string; args: unknown }[] = [];
  const client = {
    rpc: (fn: string, args?: unknown) => {
      calls.push({ fn, args });
      return Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null });
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

/**
 * Runs `body` with one console stream captured, and gives back what it said.
 *
 * Both streams, because both are load-bearing here and for opposite reasons: a
 * failure has to say what the database said, and a success has to say anything
 * at all. Captured one at a time rather than merged, so a test asking about the
 * success line cannot be satisfied by an error the run also printed.
 */
async function quietly(
  stream: "error" | "log",
  body: () => Promise<void>,
): Promise<string> {
  const real = console[stream];
  let said = "";
  console[stream] = (...args: unknown[]) => { said += args.map(String).join(" ") + "\n"; };
  try {
    await body();
  } finally {
    console[stream] = real;
  }
  return said;
}

test("the scrub is called by name, with no window of its own", async () => {
  // No second argument, on purpose. The window is the function's default
  // argument in db/fbclid-retention.sql, and that file spends thirty lines
  // arguing for the number. A literal here would be a second place to change
  // it, and the one somebody would forget — the SQL is what gets re-pasted.
  const { client, calls } = stub({ data: [{ funnel_events_cleared: 4, profiles_cleared: 1 }] });
  let counts: unknown;
  await quietly("log", async () => { counts = await scrubFbclid(client, "test"); });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].fn, "scrub_fbclid");
  assert.equal(calls[0].args, undefined, "the caller passed a window the SQL already decides");
  assert.deepEqual(counts, { funnelEvents: 4, profiles: 1 });
});

test("the name called is the function the migration creates", () => {
  // Two files, one identifier, and a rename in either one is a runtime 404 the
  // type checker cannot see: `rpc()` takes a string.
  const created = withoutSqlComments(SCRUB).match(/create or replace function public\.(\w+)/);
  assert.ok(created, "the migration stopped creating a function");
  assert.match(src("lib/retention.ts"), new RegExp(`rpc\\("${created[1]}"`));
});

test("a scrub that fails is a log line, not a thrown reminder run", async () => {
  // The caller is the retention-email cron. A fresh database that has not had
  // the migration pasted yet answers this rpc with "function does not exist",
  // and that must cost the day's scrub and nothing else.
  const { client } = stub({ error: { message: "function public.scrub_fbclid() does not exist" } });
  let result: unknown = "unset";
  const said = await quietly("error", async () => { result = await scrubFbclid(client, "reminders-cron"); });

  assert.equal(result, null, "a failed scrub answered with counts");
  assert.match(said, /reminders-cron/, "the log line does not name its caller");
  assert.match(said, /does not exist/, "the log line drops what the database said");
});

test("an answer with no row in it is zero, not a crash", async () => {
  // `returns table (...)` arrives as an array, and an array can be empty. This
  // is the shape that would throw on `data[0].funnel_events_cleared`.
  for (const data of [[], null, undefined]) {
    const { client } = stub({ data });
    let counts: unknown;
    await quietly("log", async () => { counts = await scrubFbclid(client, "test"); });
    assert.deepEqual(counts, { funnelEvents: 0, profiles: 0 });
  }
});

test("a scrub that worked says so, where the nightly run can be read", async () => {
  // The route puts these counts in its JSON, and that is the right place for a
  // person who curls the endpoint. Nobody does. The only caller is Vercel Cron,
  // which keeps the status code and drops the body — so before this line, the
  // one promise in that job that is about personal data ran every night and
  // left nothing behind. A scrub answering 42501 because `service_role` was
  // added to the revokes reads, from outside, exactly like a scrub with nothing
  // to clear: both are a 200 and a silence.
  //
  // Zero is deliberately not special-cased. Nothing in the database is thirty
  // days old yet, so zero is the expected reading for weeks — and a line that
  // only appears when it cleared something is a line that is missing on every
  // night the question is actually being asked.
  const { client } = stub({ data: [{ funnel_events_cleared: 0, profiles_cleared: 0 }] });
  const said = await quietly("log", async () => { await scrubFbclid(client, "reminders-cron"); });

  assert.match(said, /reminders-cron/, "the log line does not name its caller");
  assert.match(said, /fbclid/i, "the log line does not say what ran");
  assert.match(said, /\b0\b/, "the log line drops the counts it exists to report");
});

test("the daily job scrubs before it does anything that can time out", () => {
  // Placement is the whole guarantee. The walk below this call reads every
  // user, sends email per user, and declares `maxDuration = 300`; a scrub after
  // it is skipped on exactly the days the job is under the most load, and
  // Vercel Cron reports a timeout and a quiet night identically.
  const route = withoutComments(ROUTE);
  const call = route.indexOf("scrubFbclid(");
  assert.notEqual(call, -1, "the daily cron stopped scrubbing");

  const walk = route.indexOf("listUsers(");
  assert.notEqual(walk, -1, "the reminder walk moved and this guard is measuring nothing");
  assert.ok(call < walk, "the scrub runs after the work that can time out");

  // And it is reported, so a run that scrubbed nothing for a month is visible
  // in the same response the send counts are read from.
  assert.match(route, /scrubbed/, "the run does not say what it cleared");
});

test("the job that scrubs is scheduled to repeat", () => {
  // A daily route nothing invokes daily is a scrub that ran when it shipped.
  const vercel = JSON.parse(src("vercel.json")) as { crons?: { path: string; schedule: string }[] };
  const cron = (vercel.crons ?? []).find((c) => c.path === "/api/cron/reminders");
  assert.ok(cron, "the route that carries the scrub is not scheduled");
  // Five fields, and neither of the first two a `*`: a schedule that fires
  // every minute or every hour would re-run a table scan all day.
  const fields = cron.schedule.trim().split(/\s+/);
  assert.equal(fields.length, 5, `not a cron expression: ${cron.schedule}`);
  assert.notEqual(fields[0], "*", "the scrub would run every minute");
  assert.notEqual(fields[1], "*", "the scrub would run every hour");
});

test("the revokes stop the browser without stopping the caller", () => {
  // The three revokes are the reason the function is safe to leave in `public`.
  // A fourth, on `service_role`, would be the reason this stops working — and
  // it would look like tidiness in a diff.
  const sql = withoutSqlComments(SCRUB);
  const revoked = new Set(
    [...sql.matchAll(/revoke\s+all\s+on\s+function\s+public\.scrub_fbclid\(interval\)\s+from\s+(\w+)/gi)]
      .map((m) => m[1].toLowerCase()),
  );
  for (const grantee of ["public", "anon", "authenticated"]) {
    assert.ok(revoked.has(grantee), `the scrub is callable by ${grantee}`);
  }
  assert.ok(!revoked.has("service_role"), "the scrub was revoked from the role that runs it");
  assert.ok(!revoked.has("postgres"), "the scrub was revoked from the role that owns it");
});
