/**
 * The pause switch and the day's spend ceiling (lib/ai-budget.ts), against a
 * stub PostgREST and with the provider's address answered here.
 *
 * Before these there was no bound in the app that added accounts together.
 * Each free account's caps let it spend about $19 of model tokens, a hundred
 * accounts spend a hundred times that, and the first sign was the provider's
 * credit running out and every AI route failing for subscribers too. And the
 * only way to stop spending was to delete the API key.
 *
 * Nothing here calls a model: `fetch` is replaced before anything is imported,
 * the provider's host is counted and answered 500, and any other host that is
 * not the stub throws.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";

/** Today's rows across every account, by price. What the two day counts read. */
let heavyToday = 0;
let lightToday = 0;
let plan: string | null = "free";
let dayCount: "ok" | "outage" = "ok";
let profiles: "ok" | "outage" = "ok";

type Call = { method: string; path: string; auth: string };
const calls: Call[] = [];
let providerCalls = 0;

const usage = (method: string) => calls.filter((c) => c.method === method && c.path.includes("/api_usage"));
/** The day counts: `api_usage` reads that name no account. */
const dayReads = () => calls.filter((c) => c.path.includes("/api_usage") && c.method !== "POST" && c.method !== "DELETE" && !c.path.includes("user_id="));

const server: Server = createServer((req, res) => {
  const path = decodeURIComponent(req.url ?? "");
  const method = req.method ?? "GET";
  calls.push({ method, path, auth: req.headers.authorization ?? "" });
  const json = (status: number, body: string, extra: Record<string, string> = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...extra });
    res.end(method === "HEAD" ? undefined : body);
  };

  if (path.includes("/api_usage")) {
    if (method === "POST") return json(201, "");
    if (method === "DELETE") return json(204, "");
    if (path.includes("user_id=")) {
      // The refund's lookup of the caller's newest row, then the caller's own
      // minute and month: one row, this request's.
      if (path.includes("order=")) return json(200, '[{"id":7}]');
      return json(200, "[]", { "Content-Range": "0-0/1" });
    }
    if (dayCount === "outage") return json(500, '{"message":"boom"}');
    const n = /route=in\.\("?generate\b/.test(path) ? heavyToday : lightToday;
    return json(200, "[]", { "Content-Range": `0-0/${n}` });
  }
  if (path.includes("/profiles")) {
    if (profiles === "outage") return json(500, '{"message":"boom"}');
    return json(200, JSON.stringify(plan === null ? [] : [{ plan }]));
  }
  if (path.includes("/anon_try_usage")) {
    if (method === "POST") {
      const one = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
      return json(201, one ? '{"id":"a1"}' : '[{"id":"a1"}]');
    }
    if (method === "DELETE" || method === "PATCH") return json(204, "");
    return json(200, "[]", { "Content-Range": "*/0" });
  }
  return json(200, "[]");
});

type Limiter = typeof import("../lib/rate-limit");
type Budget = typeof import("../lib/ai-budget");
let limiter: Limiter;
let budget: Budget;
const realFetch = globalThis.fetch;
const realError = console.error;
let logged: string[] = [];

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  // The kill switch, in place before any module that could reach out is loaded.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
    if (url.hostname === "127.0.0.1" && Number(url.port) === port) return realFetch(input, init);
    if (url.hostname === "api.anthropic.com") {
      providerCalls++;
      return new Response('{"error":{"message":"stub"}}', { status: 500 });
    }
    throw new Error(`a test reached ${url.hostname}`);
  }) as typeof fetch;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  process.env.ANTHROPIC_API_KEY = "stub-anthropic-key";
  delete process.env.AI_PAUSED;
  delete process.env.AI_DAY_BUDGET_USD;
  limiter = await import("../lib/rate-limit");
  budget = await import("../lib/ai-budget");
});

after(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
  server.close();
});

function reset() {
  heavyToday = 0;
  lightToday = 0;
  plan = "free";
  dayCount = "ok";
  profiles = "ok";
  calls.length = 0;
  providerCalls = 0;
  logged = [];
  console.error = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
  delete process.env.AI_PAUSED;
  delete process.env.AI_DAY_BUDGET_USD;
  budget.resetDayBudget();
}

const signedIn = () =>
  new Request("http://localhost/api/quiz", { method: "POST", headers: { Authorization: "Bearer stub-jwt" } });

// ── The day budget ─────────────────────────────────────────────────────────

test("a free account is told the AI is busy once other accounts have spent the day's budget, and its row is given back", async () => {
  reset();
  heavyToday = 100; // 100 x $0.19 = $19, over the $15 default
  const res = await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz");
  assert.equal(res?.status, 503, "a fresh free account went ahead on a day already over budget");
  assert.deepEqual(await res!.json(), {
    error: "The AI is at capacity right now. Give it a minute and try again.",
    code: "ai_busy",
  });
  assert.equal(usage("POST").length, 1);
  assert.equal(usage("DELETE").length, 1, "the refused request's row was not given back exactly once");
  assert.match(usage("DELETE")[0].path, /id=eq\.7/);
  // The count is everyone's, so it cannot be the caller's RLS-scoped client.
  assert.ok(dayReads().length === 2 && dayReads().every((c) => c.auth === "Bearer stub-service-key"));
  assert.ok(dayReads().every((c) => /created_at=gte\.\d{4}-\d\d-\d\dT00:00:00\.000Z/.test(c.path)), "the day does not start at 00:00 UTC");
  assert.ok(logged.some((l) => /^\[ai\] ALERT ai_day_budget 100%/.test(l)), "nothing a log alert could match was written");
});

test("a paid plan is never refused by the day budget", async () => {
  for (const paid of ["pro", "max", "a-tier-added-later"]) {
    reset();
    heavyToday = 100;
    plan = paid;
    assert.equal(await limiter.enforceRateLimit(signedIn(), "payer", "quiz"), null, `${paid} was refused`);
    assert.equal(usage("DELETE").length, 0);
  }
  // And when the route has already read the plan, it is not read again.
  reset();
  heavyToday = 100;
  assert.equal(await limiter.enforceRateLimit(signedIn(), "payer", "generate", "pro"), null);
  assert.equal(calls.filter((c) => c.path.includes("/profiles")).length, 0);
  const res = await limiter.enforceRateLimit(signedIn(), "fresh-user", "generate", "free");
  assert.equal((await res!.json()).code, "ai_busy");
});

test("under the budget nobody is refused and nobody's plan is read", async () => {
  reset();
  heavyToday = 10;
  lightToday = 40;
  assert.equal(await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz"), null);
  assert.equal(usage("DELETE").length, 0);
  assert.equal(calls.filter((c) => c.path.includes("/profiles")).length, 0);
});

test("the budget is the last dollar that passes, and both prices count", async () => {
  reset();
  heavyToday = 78; // $14.82
  lightToday = 9; //  $0.18 → $15.00 exactly
  assert.equal(await limiter.enforceRateLimit(signedIn(), "fresh-user", "chat"), null);
  reset();
  heavyToday = 78;
  lightToday = 10; // $15.02
  assert.equal((await limiter.enforceRateLimit(signedIn(), "fresh-user", "chat"))?.status, 503);
  reset();
  lightToday = 751; // $15.02 of small turns alone
  assert.equal((await limiter.enforceRateLimit(signedIn(), "fresh-user", "chat"))?.status, 503);
});

test("a day count that cannot be read lets the request through", async () => {
  reset();
  heavyToday = 100;
  dayCount = "outage";
  assert.equal(await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz"), null);
  assert.equal(usage("DELETE").length, 0);
  assert.ok(logged.some((l) => l.includes("couldn't count the day's usage")), "the failed count was silent");
});

test("over budget with a plan that cannot be read is 'couldn't check', not 'busy', and the row goes back", async () => {
  reset();
  heavyToday = 100;
  profiles = "outage";
  const res = await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz");
  assert.equal(res?.status, 503);
  assert.equal((await res!.json()).code, "usage_unavailable");
  assert.equal(usage("DELETE").length, 1);
});

test("routes that call no model are not held to the AI's budget", async () => {
  for (const route of ["doc", "youtube", "handoff"] as const) {
    reset();
    heavyToday = 100;
    assert.equal(await limiter.enforceRateLimit(signedIn(), "fresh-user", route), null, route);
    assert.equal(dayReads().length, 0, `${route} paid for a count it has no use for`);
  }
});

test("the estimate is read once per 30 seconds on an instance, not once per request", async () => {
  reset();
  heavyToday = 10;
  for (let i = 0; i < 5; i++) assert.equal(await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz"), null);
  assert.equal(dayReads().length, 2);

  let reads = 0;
  const read = async () => (reads++, 1);
  budget.resetDayBudget();
  const t0 = 1_800_000_000_000;
  await budget.dayEstimateCents(read, t0);
  await budget.dayEstimateCents(read, t0 + budget.DAY_ESTIMATE_TTL_MS - 1);
  assert.equal(reads, 2);
  await budget.dayEstimateCents(read, t0 + budget.DAY_ESTIMATE_TTL_MS);
  assert.equal(reads, 4);
});

test("a count that hangs costs a request the deadline, and then it goes ahead", async () => {
  reset();
  const never = () => new Promise<number | null>(() => {});
  const started = Date.now();
  assert.equal(await budget.overDayBudget(never), false);
  const took = Date.now() - started;
  assert.ok(took >= budget.DAY_ESTIMATE_DEADLINE_MS - 50 && took < budget.DAY_ESTIMATE_DEADLINE_MS + 1_500, `waited ${took} ms`);
  reset();
  assert.equal(await budget.overDayBudget(async () => { throw new Error("boom"); }), false);
});

test("AI_DAY_BUDGET_USD can lower or raise the budget and cannot remove it", async () => {
  reset();
  for (const unreadable of ["abc", "0", "-5", "", " ", "15.5", "1e3", "99999999999999999999", "Infinity"]) {
    assert.equal(budget.dayBudgetUsd(unreadable), 15, JSON.stringify(unreadable));
  }
  assert.equal(budget.dayBudgetUsd(undefined), 15);
  assert.equal(budget.dayBudgetUsd("40"), 40);
  assert.equal(budget.dayBudgetUsd(" 5 "), 5);

  // And it is the environment's number the limiter holds the day to.
  heavyToday = 100; // $19
  process.env.AI_DAY_BUDGET_USD = "40";
  assert.equal(await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz"), null);
  reset();
  heavyToday = 30; // $5.70
  process.env.AI_DAY_BUDGET_USD = "5";
  assert.equal((await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz"))?.status, 503);
  reset();
});

test("every metered route has a price, voids are counted, and the three with no model are free", () => {
  const routes = Object.keys(limiter.LIMITS) as (keyof typeof limiter.LIMITS)[];
  assert.deepEqual(Object.keys(budget.ROW_COST_CENTS).sort(), [...routes].sort());
  assert.deepEqual(routes.filter((r) => !budget.spendsOnAi(r)).sort(), ["doc", "handoff", "youtube"]);
  const heavy = budget.routesCosting(budget.HEAVY_CENTS);
  assert.deepEqual(heavy, (["generate", "extract", "podcast"] as const).flatMap(limiter.spendRoutes));
  const light = budget.routesCosting(budget.LIGHT_CENTS);
  assert.deepEqual(
    [...heavy, ...light].sort(),
    routes.filter(budget.spendsOnAi).flatMap(limiter.spendRoutes).sort(),
    "a model route's rows are in neither count",
  );
  assert.ok(light.includes(`chat${limiter.VOID_SUFFIX}`));
  assert.equal(budget.estimateCents({ heavy: 3, light: 4 }), 3 * 19 + 4 * 2);
  assert.equal(budget.dayStartIso(Date.UTC(2026, 9, 12, 23, 59, 59)), "2026-10-12T00:00:00.000Z");
});

test("the alert is one line per level per five minutes, at 80% and past 100%", () => {
  reset();
  const t0 = 1_800_000_000_000;
  budget.alertDayBudget(1199, 15, t0);
  assert.deepEqual(logged, [], "alerted under 80%");
  budget.alertDayBudget(1200, 15, t0);
  budget.alertDayBudget(1400, 15, t0 + 1_000);
  assert.equal(logged.length, 1);
  assert.match(logged[0], /^\[ai\] ALERT ai_day_budget 80%: .*\$12\.00 of the \$15\.00 day budget/);
  budget.alertDayBudget(1500, 15, t0 + 2_000);
  assert.equal(logged.length, 1, "exactly on budget is not over it");
  budget.alertDayBudget(1501, 15, t0 + 3_000);
  budget.alertDayBudget(1900, 15, t0 + 4_000);
  assert.equal(logged.length, 2);
  assert.match(logged[1], /^\[ai\] ALERT ai_day_budget 100%: /);
  assert.match(logged[1], /AI_DAY_BUDGET_USD/);
  budget.alertDayBudget(1900, 15, t0 + 3_000 + budget.BUDGET_ALERT_EVERY_MS);
  assert.equal(logged.length, 3);
  reset();
});

// ── The pause switch ───────────────────────────────────────────────────────

test("AI_PAUSED is on for 1 and true and for nothing else", () => {
  reset();
  for (const on of ["1", "true", "TRUE", " true "]) assert.equal(budget.aiPaused(on), true, on);
  for (const off of [undefined, "", "0", "false", "yes", "on", "2", "11"]) assert.equal(budget.aiPaused(off), false, String(off));
});

test("AI_PAUSED answers every model route before a row is written, and leaves the others alone", async () => {
  for (const flag of ["1", "true"]) {
    for (const route of ["chat", "generate", "quiz", "solve", "extract", "podcast", "grade"] as const) {
      reset();
      process.env.AI_PAUSED = flag;
      const res = await limiter.enforceRateLimit(signedIn(), "user-1", route);
      assert.equal(res?.status, 502, `${route} went ahead with AI_PAUSED=${flag}`);
      assert.deepEqual(await res!.json(), {
        error: "Couldn't reach the AI just now. Try again in a moment.",
        code: "ai_unavailable",
      });
      assert.equal(calls.length, 0, `${route} reached the database while paused`);
    }
  }
  assert.ok(logged.some((l) => l.includes("AI_PAUSED is set")), "a switch left on says nothing in the log");

  for (const route of ["doc", "youtube", "handoff"] as const) {
    reset();
    process.env.AI_PAUSED = "1";
    assert.equal(await limiter.enforceRateLimit(signedIn(), "user-1", route), null, `${route} calls no model and was paused`);
    assert.equal(usage("POST").length, 1);
  }

  reset();
  process.env.AI_PAUSED = "0";
  assert.equal(await limiter.enforceRateLimit(signedIn(), "user-1", "chat"), null);
  reset();
});

const NOTES =
  "Photosynthesis turns light energy into chemical energy inside the chloroplast. The light reactions run on the " +
  "thylakoid membrane, split water, release oxygen and make ATP and NADPH. The Calvin cycle runs in the stroma, fixes " +
  "carbon dioxide with rubisco and spends that ATP and NADPH to build a three-carbon sugar. Chlorophyll a absorbs " +
  "red and blue light best, which is why a leaf looks green. Stomata open to let carbon dioxide in and lose water " +
  "as they do, so a plant in a drought closes them and photosynthesis slows.";

const demoPost = () =>
  new Request("http://localhost/api/try", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.9" },
    body: JSON.stringify({ notes: NOTES }),
  });

function photoPost() {
  const form = new FormData();
  form.set("file", new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])], "page.png", { type: "image/png" }));
  return new Request("http://localhost/api/try/photo", { method: "POST", headers: { "x-forwarded-for": "203.0.113.9" }, body: form });
}

test("AI_PAUSED closes the demo before a visitor's one pack is claimed or the model is asked", async () => {
  const { POST } = await import("../app/api/try/route");
  reset();
  process.env.AI_PAUSED = "1";
  const res = await POST(demoPost());
  assert.equal(res.status, 502);
  assert.equal((await res.json()).code, "ai_unavailable");
  assert.equal(calls.filter((c) => c.path.includes("/anon_try_usage")).length, 0, "the demo was claimed while paused");
  assert.equal(providerCalls, 0, "the model was asked while paused");

  // A body the route would refuse anyway is still told why, and the sample
  // costs nothing, so neither is what the switch is for.
  const empty = await POST(
    new Request("http://localhost/api/try", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }),
  );
  assert.equal((await empty.json()).code, "demo_empty");
  reset();
});

test("AI_PAUSED closes the demo's photo read the same way", async () => {
  const { POST } = await import("../app/api/try/photo/route");
  reset();
  process.env.AI_PAUSED = "true";
  const res = await POST(photoPost());
  assert.equal(res.status, 502);
  assert.equal((await res.json()).code, "ai_unavailable");
  assert.equal(calls.filter((c) => c.path.includes("/anon_try_usage")).length, 0, "a photo read was claimed while paused");
  assert.equal(providerCalls, 0, "the model was asked while paused");
  reset();
});
