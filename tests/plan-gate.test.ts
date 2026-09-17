/**
 * Plan gates and quotas, against a stub PostgREST.
 *
 * The helpers build a real supabase-js client from NEXT_PUBLIC_SUPABASE_URL, so
 * pointing that at a local server exercises the query they actually send — the
 * decision itself, not a mock of it.
 *
 * The case worth keeping honest is the outage: supabase-js does not throw on a
 * failed query, it returns { data: null, error }. Reading that as "free" locks
 * subscribers out of what they pay for and charges them a quota they never used.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";

/** What the stub answers with next. One entry per profile row. */
let profileRows: Record<string, unknown>[] = [{ plan: "free" }];

/** The ordinary case: exactly one profile row, on this plan. */
function setPlan(plan: string | null) {
  profileRows = [plan === null ? {} : { plan }];
}
let usageCount = 0;
let mode: "ok" | "outage" | "no-rows" = "ok";
let lastPath = "";
let lastAuth = "";
/** The usage count once a row is written: another request landing in between. */
let usageAfterInsert: number | null = null;
/** Every request the stub answered, as "METHOD path". */
const calls: string[] = [];

const server: Server = createServer((req, res) => {
  lastPath = req.url ?? "";
  lastAuth = req.headers.authorization ?? "";
  calls.push(`${req.method} ${lastPath}`);

  if (mode === "outage") {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end('{"message":"boom"}');
    return;
  }
  if (mode === "no-rows") {
    profileRows = [];
  }
  if (lastPath.includes("api_usage")) {
    if (req.method === "POST" && usageAfterInsert !== null) usageCount = usageAfterInsert;
    // An exact head-count: PostgREST puts the total in Content-Range.
    res.writeHead(200, { "Content-Type": "application/json", "Content-Range": `0-0/${usageCount}` });
    res.end("[]");
    return;
  }
  // The plan read is a list, not .single() — see planOf. PostgREST answers a
  // list read with an array and a 200 whether it matched none, one or many.
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(profileRows));
});

type Limiter = typeof import("../lib/rate-limit");
let enforcePlanFeature: Limiter["enforcePlanFeature"];
let enforceGenerateQuota: Limiter["enforceGenerateQuota"];
let enforceSolveQuota: Limiter["enforceSolveQuota"];
let enforcePodcastQuota: Limiter["enforcePodcastQuota"];
let enforceRateLimit: Limiter["enforceRateLimit"];
let isFirstFreePack: Limiter["isFirstFreePack"];

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  // Set before the import: the module reads these when it builds a client.
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-key";
  // So a refund reaches this stub too, rather than stopping at a missing key.
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  ({ enforcePlanFeature, enforceGenerateQuota, enforceSolveQuota, enforcePodcastQuota, enforceRateLimit, isFirstFreePack } =
    await import("../lib/rate-limit"));
});

after(() => server.close());

const withToken = () =>
  new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { Authorization: "Bearer stub-jwt" },
  });

function reset() {
  setPlan("free");
  usageCount = 0;
  mode = "ok";
  usageAfterInsert = null;
  calls.length = 0;
}

test("a free account is refused a Pro feature", async () => {
  reset();
  const res = await enforcePlanFeature(withToken(), "user-1", "deepdive");
  assert.equal(res?.status, 403);
  const body = await res!.json();
  assert.equal(body.code, "pro_required");
  assert.ok(typeof body.error === "string" && body.error.length > 10);
  // And nothing to interpolate. "deepdive" is the word this file indexes a
  // table with; the sentence a student reads names the plan, not the endpoint.
  //
  // It used to be "tutor". That stopped being a GatedFeature on 2026-09-07 —
  // the tutor is metered now, PLAN_CHAT_QUOTA, and its refusal is a 403 with a
  // quota in it rather than a flat pro_required — so every case in this file
  // moved onto the feature that is still a yes/no on the plan.
  assert.equal(body.vars, undefined);
});

test("the plan is read as the caller, scoped to their own row", async () => {
  reset();
  await enforcePlanFeature(withToken(), "user-1", "deepdive");
  assert.match(lastPath, /profiles/);
  assert.match(lastPath, /plan/);
  assert.match(lastPath, /user-1/);
  // Never the service role: RLS has to be the thing enforcing the scope.
  assert.equal(lastAuth, "Bearer stub-jwt");
});

test("paying plans pass through", async () => {
  for (const paid of ["pro", "max"]) {
    reset();
    setPlan(paid);
    assert.equal(await enforcePlanFeature(withToken(), "user-1", "deepdive"), null);
  }
});

test("a Max-only feature is refused to Pro, not just to free", async () => {
  // /podcast walls at plan !== "max" and Max is priced on audio recaps being
  // exclusive to it. A free/paid gate handed the $24.99 feature to $7.99.
  reset();
  setPlan("pro");
  const res = await enforcePlanFeature(withToken(), "user-1", "podcast");
  assert.equal(res?.status, 403);
  const body = await res!.json();
  assert.equal(body.code, "max_required");
  assert.equal(body.vars, undefined);
  assert.match(body.error, /Max/);
  assert.doesNotMatch(body.error, /Pro/, "telling a Pro subscriber to upgrade to Pro helps nobody");

  reset();
  setPlan("max");
  assert.equal(await enforcePlanFeature(withToken(), "user-1", "podcast"), null);
});

test("Pro features stay available to Max", async () => {
  // The ordering has to run both ways: a higher tier is never refused a
  // lower tier's feature.
  reset();
  setPlan("max");
  for (const feature of ["deepdive"] as const) {
    assert.equal(await enforcePlanFeature(withToken(), "user-1", feature), null);
  }
});

test("a plan name we don't recognise is let through, not locked out", async () => {
  // Adding a tier above Max shouldn't take every feature away from the people
  // on it until the rank table catches up.
  reset();
  setPlan("ultra");
  assert.equal(await enforcePlanFeature(withToken(), "user-1", "podcast"), null);
});

test("a profile row with no plan reads as free", async () => {
  reset();
  setPlan(null);
  assert.equal((await enforcePlanFeature(withToken(), "user-1", "podcast"))?.status, 403);
});

test("no profile row at all reads as free, not as an outage", async () => {
  reset();
  mode = "no-rows";
  assert.equal((await enforcePlanFeature(withToken(), "user-1", "deepdive"))?.status, 403);
});

test("a duplicate profile row doesn't cost a subscriber their plan", async () => {
  // Four places created profiles with the same check-then-insert and nothing in
  // the schema stopped two of them racing, so a user could end up with two
  // rows. This read used .single(), and PostgREST answers .single() with
  // PGRST116 for "more than one row" — the very same code as "no rows" — so
  // the gate read a paying subscriber as having no profile and refused them
  // the feature they were paying for. db/profiles-unique.sql stops new
  // duplicates; this makes sure an existing one isn't charged to the customer.
  for (const rows of [
    [{ plan: "free" }, { plan: "pro" }],
    [{ plan: "pro" }, { plan: "free" }],
  ]) {
    reset();
    profileRows = rows;
    assert.equal(
      await enforcePlanFeature(withToken(), "user-1", "deepdive"),
      null,
      `a paid row among ${JSON.stringify(rows)} is proof of a purchase`
    );
  }

  // And it still refuses when none of the rows is paid.
  reset();
  profileRows = [{ plan: "free" }, { plan: "free" }];
  assert.equal((await enforcePlanFeature(withToken(), "user-1", "deepdive"))?.status, 403);
});

test("duplicate rows don't hand out a plan nobody bought", async () => {
  // The strongest plan wins, but only among plans that are actually there:
  // two Pro rows are still Pro, and Max stays out of reach.
  reset();
  profileRows = [{ plan: "pro" }, { plan: "pro" }];
  const res = await enforcePlanFeature(withToken(), "user-1", "podcast");
  assert.equal(res?.status, 403);
  assert.equal((await res!.json()).code, "max_required");
});

test("an unreadable plan fails open rather than locking a subscriber out", async () => {
  reset();
  mode = "outage";
  assert.equal(await enforcePlanFeature(withToken(), "user-1", "deepdive"), null);
});

test("a request with no bearer token is left to requireAuth", async () => {
  reset();
  const anonymous = new Request("http://localhost/api/chat", { method: "POST" });
  assert.equal(await enforcePlanFeature(anonymous, "user-1", "deepdive"), null);
});

test("the free pack quota applies at the limit, not before", async () => {
  reset();
  usageCount = 2;
  assert.equal(await enforceGenerateQuota(withToken(), "user-1"), null);

  usageCount = 3; // PLAN_PACK_QUOTA.free
  const res = await enforceGenerateQuota(withToken(), "user-1");
  assert.equal(res?.status, 403);
  const body = await res!.json();
  assert.equal(body.code, "quota_packs_free");
  assert.equal(body.vars.quota, 3);
});

test("Pro has no pack quota", async () => {
  reset();
  setPlan("pro");
  usageCount = 999;
  assert.equal(await enforceGenerateQuota(withToken(), "user-1"), null);
});

test("an unreadable plan never charges a quota, and never skips one either", async () => {
  // Refused with a retryable 503 rather than let through: the pack route
  // spends Sonnet tokens, and an outage is not a free month.
  reset();
  usageCount = 999;
  mode = "outage";
  const res = await enforceGenerateQuota(withToken(), "user-1");
  assert.equal(res?.status, 503);
  assert.equal((await res!.json()).code, "usage_unavailable");
});

test("Max's audio recaps stop at 7 a month", async () => {
  // The number the Terms commit to. It was counted from a podcast_usage table
  // read with an anonymous client, so under a user-scoped RLS policy it matched
  // nothing and the cap never fired however many recaps had been made.
  reset();
  setPlan("max");
  usageCount = 6;
  assert.equal(await enforcePodcastQuota(withToken(), "user-1"), null);

  usageCount = 7;
  const res = await enforcePodcastQuota(withToken(), "user-1");
  assert.equal(res?.status, 403);
  const body = await res!.json();
  assert.equal(body.code, "quota_podcast");
  assert.equal(body.vars.quota, 7);
});

test("the recap count is read as the caller, from the table the server logs to", async () => {
  reset();
  setPlan("max");
  await enforcePodcastQuota(withToken(), "user-1");
  assert.match(lastPath, /api_usage/, "counting its own table is what broke it");
  assert.match(lastPath, /podcast/, "the count has to be scoped to this route");
  assert.equal(lastAuth, "Bearer stub-jwt", "an anonymous client sees none of the caller's rows");
});

test("an unreadable plan doesn't hand out unlimited recaps", async () => {
  // The plan gate before this still fails open, so this is the check that
  // stands between an outage and uncounted audio.
  reset();
  mode = "outage";
  const res = await enforcePodcastQuota(withToken(), "user-1");
  assert.equal(res?.status, 503);
  assert.equal((await res!.json()).code, "usage_unavailable");
});

test("a model route refuses when its usage can't be recorded; a no-model route doesn't", async () => {
  reset();
  mode = "outage";
  const quiet = console.error;
  console.error = () => {};
  try {
    const res = await enforceRateLimit(withToken(), "user-1", "generate", "free");
    assert.equal(res?.status, 503);
    assert.equal((await res!.json()).code, "usage_unavailable");
    // Office text extraction calls no model: unmetered, it costs a request.
    assert.equal(await enforceRateLimit(withToken(), "user-1", "doc"), null);
  } finally {
    console.error = quiet;
  }
});

test("a quota passed on a stale count is asked again once the row is in", async () => {
  // Two packs used, and another request lands between this one's quota check
  // and its row. Both read 2 and both passed; the recount sees 4.
  reset();
  usageCount = 2;
  const req = withToken();
  assert.equal(await enforceGenerateQuota(req, "user-1"), null);
  usageAfterInsert = 4;
  const res = await enforceRateLimit(req, "user-1", "generate", "free");
  assert.equal(res?.status, 403);
  const body = await res!.json();
  assert.equal(body.code, "quota_packs_free");
  assert.equal(body.vars.quota, 3);
  assert.ok(
    calls.some((c) => c.startsWith("GET") && /api_usage/.test(c) && /order=created_at\.desc/.test(c)),
    "the refused request's row was never looked for to give back",
  );

  // And this request's own row, landing on the last pack, is not refused.
  reset();
  usageCount = 2;
  const last = withToken();
  assert.equal(await enforceGenerateQuota(last, "user-1"), null);
  usageAfterInsert = 3;
  assert.equal(await enforceRateLimit(last, "user-1", "generate", "free"), null);
});

test("the solve quota tells free and Pro users different things", async () => {
  reset();
  usageCount = 5; // PLAN_SOLVE_QUOTA.free
  const free = await enforceSolveQuota(withToken(), "user-1");
  assert.equal((await free!.json()).code, "quota_solve_free");

  reset();
  setPlan("pro");
  usageCount = 40; // PLAN_SOLVE_QUOTA.pro
  const pro = await enforceSolveQuota(withToken(), "user-1");
  assert.equal((await pro!.json()).code, "quota_solve_plan");

  reset();
  setPlan("max");
  usageCount = 9999;
  assert.equal(await enforceSolveQuota(withToken(), "user-1"), null);
});

test("the first pack on a free account is the one that qualifies for Pro's size", async () => {
  // An account with no generate row has never built a pack — the /try demo is
  // not written to api_usage, so a preview somebody saw before signing up does
  // not spend the one pack that is meant to sell them.
  reset();
  usageCount = 0;
  assert.equal(await isFirstFreePack(withToken(), "user-1", "free"), true);

  // The count is all-time and the caller's own, on the exact route: a
  // `generate:void` row is a generation the student never received.
  assert.match(lastPath, /api_usage/);
  assert.match(lastPath, /route=eq\.generate(?!:)/);
  assert.match(lastPath, /user-1/);
  assert.equal(lastAuth, "Bearer stub-jwt");
  assert.equal(/created_at=gte/.test(lastPath), false, "the first pack came back every month");

  // The second pack is a free pack, at the free plan's size.
  reset();
  usageCount = 1;
  assert.equal(await isFirstFreePack(withToken(), "user-1", "free"), false);
});

test("nobody above free, and nobody whose plan is unknown, is offered the first pack", async () => {
  // Pro already builds 25 and Max is unlimited, so there is nothing to give;
  // an unreadable plan is about to be refused outright by the quota check, and
  // a Pro-size generation spent on a request that is turned down is pure cost.
  for (const plan of ["pro", "max", "enterprise", null]) {
    reset();
    usageCount = 0;
    assert.equal(await isFirstFreePack(withToken(), "user-1", plan), false, `${plan} was offered it`);
    assert.deepEqual(calls, [], `${plan} cost us an api_usage read to say no`);
  }
});

test("a usage read that fails is not somebody's first pack", async () => {
  // Every uncertainty reads as "not the first": the generous direction spends
  // Pro-size generations on every free request for as long as the outage lasts,
  // and the cost of being wrong the other way is a 10-card pack.
  reset();
  mode = "outage";
  assert.equal(await isFirstFreePack(withToken(), "user-1", "free"), false);

  // Including a request with no bearer token at all, which can read nothing.
  reset();
  const anon = new Request("http://localhost/api/generate", { method: "POST" });
  assert.equal(await isFirstFreePack(anon, "user-1", "free"), false);
  assert.deepEqual(calls, []);
});
