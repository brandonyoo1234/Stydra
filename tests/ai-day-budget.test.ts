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
 * The first ceiling (w56) priced three routes at 19 cents and the rest at 2,
 * and counted every account's rows. So 79 podcasts ($1.66 of tokens) closed
 * the free plan, a subscriber's own packs closed it, one free student's
 * thousand explanations and grades closed it, and 168 full tutor turns spent
 * the whole budget while the estimate read $3.36. The second half of this file
 * is those four days.
 *
 * Nothing here calls a model: `fetch` is replaced before anything is imported,
 * the provider's host is counted and answered 500, and any other host that is
 * not the stub throws.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";

/** Today's rows in `api_usage`, in the order they were written. */
let today: { user_id: string; route: string }[] = [];
/** `n` rows on `route` from one account. */
function put(user: string, route: string, n: number) {
  for (let i = 0; i < n; i++) today.push({ user_id: user, route });
}
/** `each` rows on `route` from each of `accounts` free accounts. */
function spread(accounts: number, route: string, each: number, prefix = "free") {
  for (let a = 0; a < accounts; a++) put(`${prefix}-${a}`, route, each);
}
/** The caller's own plan, as their profiles row has it. */
let plan: string | null = "free";
/** The accounts whose profiles row is not the free plan, by plan. */
let paying: Record<string, string> = {};
let dayCount: "ok" | "outage" | "later-pages-fail" = "ok";
let profiles: "ok" | "outage" = "ok";
let paidList: "ok" | "outage" = "ok";

type Call = { method: string; path: string; auth: string };
const calls: Call[] = [];
let providerCalls = 0;

const usage = (method: string) => calls.filter((c) => c.method === method && c.path.includes("/api_usage"));
/** The day's reads: `api_usage` reads that name no account. */
const dayReads = () => calls.filter((c) => c.path.includes("/api_usage") && c.method !== "POST" && c.method !== "DELETE" && !c.path.includes("user_id="));
/** The caller's plan being read, and the list of paying accounts being read. */
const planReads = () => calls.filter((c) => c.path.includes("/profiles") && c.path.includes("user_id=eq."));
const paidReads = () => calls.filter((c) => c.path.includes("/profiles") && !c.path.includes("user_id=eq."));

const server: Server = createServer((req, res) => {
  const path = decodeURIComponent(req.url ?? "");
  const query = new URL(req.url ?? "", "http://stub").searchParams;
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
    // The filter PostgREST would apply: rows on the routes the query names.
    const named = (/^in\.\((.*)\)$/.exec(query.get("route") ?? "")?.[1] ?? "").split(",").map((r) => r.replace(/^"|"$/g, ""));
    const rows = today.filter((r) => named.includes(r.route));
    // A count (what w56 asked for) is answered as one, so the tests below can
    // be run against that code too; rows are answered a page at a time.
    if (method === "HEAD") return json(200, "[]", { "Content-Range": `0-0/${rows.length}` });
    const offset = Number(query.get("offset") ?? 0);
    const limit = Math.min(Number(query.get("limit") ?? 1000), 1000);
    if (dayCount === "later-pages-fail" && offset > 0) return json(500, '{"message":"boom"}');
    return json(200, JSON.stringify(rows.slice(offset, offset + limit)));
  }
  if (path.includes("/profiles")) {
    if (path.includes("user_id=eq.")) {
      if (profiles === "outage") return json(500, '{"message":"boom"}');
      return json(200, JSON.stringify(plan === null ? [] : [{ plan }]));
    }
    if (paidList === "outage") return json(500, '{"message":"boom"}');
    return json(200, JSON.stringify(Object.entries(paying).map(([user_id, p]) => ({ user_id, plan: p }))));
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
let stubUrl = "";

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
  stubUrl = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_URL = stubUrl;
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
  today = [];
  plan = "free";
  paying = {};
  dayCount = "ok";
  profiles = "ok";
  paidList = "ok";
  calls.length = 0;
  providerCalls = 0;
  logged = [];
  console.error = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  delete process.env.AI_PAUSED;
  delete process.env.AI_DAY_BUDGET_USD;
  budget.resetDayBudget();
}

const signedIn = () =>
  new Request("http://localhost/api/quiz", { method: "POST", headers: { Authorization: "Bearer stub-jwt" } });

/** What a fresh free account is answered on the day the stub holds. */
async function freeCaller(route: Parameters<Limiter["enforceRateLimit"]>[2] = "quiz") {
  return (await limiter.enforceRateLimit(signedIn(), "fresh-user", route))?.status ?? 200;
}

// ── The day budget ─────────────────────────────────────────────────────────

test("a free account is told the AI is busy once other free accounts have spent the day's budget, and its row is given back", async () => {
  reset();
  spread(8, "generate", 10); // 80 x $0.191 = $15.28, over the $15 default
  const res = await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz");
  assert.equal(res?.status, 503, "a fresh free account went ahead on a day already over budget");
  assert.deepEqual(await res!.json(), {
    error: "The AI is at capacity right now. Give it a minute and try again.",
    code: "ai_busy",
  });
  assert.equal(usage("POST").length, 1);
  assert.equal(usage("DELETE").length, 1, "the refused request's row was not given back exactly once");
  assert.match(usage("DELETE")[0].path, /id=eq\.7/);
  // The rows are everyone's, so it cannot be the caller's RLS-scoped client.
  assert.ok(dayReads().length >= 1 && dayReads().every((c) => c.auth === "Bearer stub-service-key"));
  assert.ok(dayReads().every((c) => /created_at=gte\.\d{4}-\d\d-\d\dT00:00:00\.000Z/.test(c.path)), "the day does not start at 00:00 UTC");
  assert.ok(logged.some((l) => /^\[ai\] ALERT ai_day_budget 100%/.test(l)), "nothing a log alert could match was written");
});

test("a paid plan is never refused by the day budget", async () => {
  for (const paid of ["pro", "max", "a-tier-added-later"]) {
    reset();
    spread(8, "generate", 13);
    plan = paid;
    assert.equal(await limiter.enforceRateLimit(signedIn(), "payer", "quiz"), null, `${paid} was refused`);
    assert.equal(usage("DELETE").length, 0);
  }
  // And when the route has already read the plan, it is not read again.
  reset();
  spread(8, "generate", 13);
  assert.equal(await limiter.enforceRateLimit(signedIn(), "payer", "generate", "pro"), null);
  assert.equal(planReads().length, 0);
  const res = await limiter.enforceRateLimit(signedIn(), "fresh-user", "generate", "free");
  assert.equal((await res!.json()).code, "ai_busy");
});

test("under the budget nobody is refused and nobody's plan is read", async () => {
  reset();
  spread(5, "generate", 2);
  spread(8, "quiz", 5);
  assert.equal(await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz"), null);
  assert.equal(usage("DELETE").length, 0);
  assert.equal(planReads().length, 0);
});

test("each route's row is priced at the ceiling the route's own caps allow", async () => {
  const { ROUTE_COST } = await import("../lib/ai-spend");
  const routes = Object.keys(limiter.LIMITS) as (keyof typeof limiter.LIMITS)[];
  assert.deepEqual(Object.keys(budget.ROW_COST_TENTHS ?? {}).sort(), [...routes].sort());
  for (const route of routes) {
    const dollars = budget.ROW_COST_TENTHS[route] / 1000;
    assert.ok(
      Math.abs(dollars - ROUTE_COST[route].high) <= 0.0005,
      `${route} is priced at $${dollars} a row and its caps allow $${ROUTE_COST[route].high.toFixed(4)}`,
    );
  }
  assert.deepEqual(routes.filter((r) => !budget.spendsOnAi(r)).sort(), ["doc", "handoff", "youtube"]);
  // lib/ai-spend.ts imports the limiter, which imports the budget: the table
  // is copied, and held here, because importing it would be a cycle.
  assert.doesNotMatch(readFileSync("lib/ai-budget.ts", "utf8"), /from\s+"[^"]*ai-spend"/);
});

test("a day of podcasts is counted at what a podcast costs", async () => {
  reset();
  spread(8, "podcast", 10); // 79 rows: $1.66 of tokens, and $15.01 at a pack's price
  today.pop();
  assert.equal(today.length, 79);
  assert.equal(await freeCaller(), 200, "79 podcasts closed the free plan for $1.66");
  assert.equal(usage("DELETE").length, 0);
});

test("a tutor turn is counted at what a tutor turn costs", async () => {
  reset();
  spread(10, "chat", 9);
  spread(10, `chat${limiter.VOID_SUFFIX}`, 8); // a void is quota given back, not tokens
  assert.equal(today.length, 170); // 170 x $0.089 = $15.13
  assert.equal(await freeCaller("chat"), 503, "$15.13 of tutor turns read as under the budget");
  assert.ok(logged.some((l) => l.includes("$15.13 of the $15.00 day budget")), logged.join("\n"));
});

test("a paying account's rows do not spend the free plan's day", async () => {
  reset();
  put("payer-1", "generate", 100);
  paying = { "payer-1": "pro" };
  assert.equal(await freeCaller(), 200, "one subscriber's packs closed the free plan");
  assert.equal(paidReads().length, 1);
  assert.equal(paidReads()[0].auth, "Bearer stub-service-key");
  assert.match(paidReads()[0].path, /plan=neq\.free/);
  assert.equal(logged.length, 0, logged.join("\n"));

  // Any number of them, on any plan that is not the free one, voids included.
  reset();
  for (const [user, tier] of [["a", "pro"], ["b", "max"], ["c", "a-tier-added-later"], ["d", "pro"], ["e", "max"]]) {
    put(user, "generate", 60);
    put(user, `generate${limiter.VOID_SUFFIX}`, 40);
    paying[user] = tier;
  }
  assert.equal(await freeCaller(), 200);

  // The same rows from accounts that are not paying are the day spent.
  reset();
  for (const user of ["a", "b", "c", "d", "e"]) put(user, "generate", 100);
  paying = { "somebody-else": "pro" };
  assert.equal(await freeCaller(), 503);

  // A profiles row that says free, or says nothing, is not a paying account.
  reset();
  for (const user of ["a", "b", "c", "d", "e"]) put(user, "generate", 100);
  paying = { a: "free", b: "", c: "free", d: "free", e: "free" };
  assert.equal(await freeCaller(), 503);
});

test("when the paying accounts cannot be listed everybody is counted, and the log says so", async () => {
  reset();
  for (const user of ["a", "b", "c", "d"]) put(user, "generate", 100);
  paying = { a: "pro", b: "pro", c: "pro", d: "pro" };
  paidList = "outage";
  assert.equal(await freeCaller(), 503);
  assert.ok(logged.some((l) => l.includes("couldn't read the paying accounts")), logged.join("\n"));
});

test("one free account inside its own caps cannot close the free plan for the others", async () => {
  reset();
  put("reviser", "quiz-explain", 600);
  put("reviser", "grade", 400); // $11.60 at the ceilings; $20 at two cents a row
  assert.equal(await freeCaller(), 200, "one account's revision turned the free plan off");
  assert.equal(budget.estimateCents([
    { userId: "reviser", route: "quiz-explain", n: 600 },
    { userId: "reviser", route: "grade", n: 400 },
  ], 15), 500);

  // Nor can one account writing packs all day.
  reset();
  put("script", "generate", 400);
  assert.equal(await freeCaller(), 200);

  // Three such accounts are the budget exactly, and the fourth account's
  // first small row is past it: the share bounds one account, not the day.
  reset();
  for (const user of ["a", "b", "c"]) put(user, "generate", 100);
  assert.equal(await freeCaller(), 200);
  reset();
  for (const user of ["a", "b", "c"]) put(user, "generate", 100);
  put("fresh-user", "grade", 1);
  assert.equal(await freeCaller(), 503);
});

test("the budget is the last dollar that passes, and every price counts", async () => {
  // 77 packs, 3 tutor turns and a quiz: 14,707 + 267 + 26 tenths of a cent.
  const exactly = () => {
    reset();
    for (let i = 0; i < 77; i++) put(`free-${i % 10}`, "generate", 1);
    put("free-3", "chat", 3);
    put("free-4", "quiz", 1);
  };
  exactly();
  assert.equal(await freeCaller("chat"), 200);
  exactly();
  put("free-5", "grade", 1); // half a cent over
  assert.equal(await freeCaller("chat"), 503);
});

test("a day's usage that cannot be read lets the request through, and says so once", async () => {
  reset();
  spread(8, "generate", 13);
  dayCount = "outage";
  assert.equal(await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz"), null);
  assert.equal(usage("DELETE").length, 0);
  assert.ok(logged.some((l) => l.includes("couldn't count the day's usage")), "the failed count was silent");
  assert.equal(logged.filter((l) => /^\[ai\] ALERT ai_day_budget unread: /.test(l)).length, 1, logged.join("\n"));
});

test("without the service key the budget says once that it is not being applied, not on every read", async () => {
  reset();
  spread(8, "generate", 13);
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    for (let i = 0; i < 4; i++) {
      budget.forgetDayEstimate(); // the 30 seconds between reads
      assert.equal(await freeCaller(), 200);
    }
    assert.equal(dayReads().length, 0);
    assert.deepEqual(
      logged.map((l) => l.replace(/:.*/, "")),
      ["[ai] ALERT ai_day_budget unread"],
      "a deployment with no key writes a line per read, or none",
    );
    assert.match(logged[0], /SUPABASE_SERVICE_ROLE_KEY/);
  } finally {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  }
});

test("over budget with a plan that cannot be read is 'couldn't check', not 'busy', and the row goes back", async () => {
  reset();
  spread(8, "generate", 13);
  profiles = "outage";
  const res = await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz");
  assert.equal(res?.status, 503);
  assert.equal((await res!.json()).code, "usage_unavailable");
  assert.equal(usage("DELETE").length, 1);
});

test("routes that call no model are not held to the AI's budget", async () => {
  for (const route of ["doc", "youtube", "handoff"] as const) {
    reset();
    spread(8, "generate", 13);
    assert.equal(await limiter.enforceRateLimit(signedIn(), "fresh-user", route), null, route);
    assert.equal(dayReads().length, 0, `${route} paid for a read it has no use for`);
  }
});

test("the day is read once per 30 seconds on an instance, not once per request", async () => {
  reset();
  spread(5, "generate", 2);
  for (let i = 0; i < 5; i++) assert.equal(await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz"), null);
  assert.equal(dayReads().length, 1);
  assert.equal(paidReads().length, 1);

  let reads = 0;
  const read = async () => (reads++, [{ userId: "a", route: "quiz" as const, n: 1 }]);
  budget.resetDayBudget();
  const t0 = 1_800_000_000_000;
  assert.equal(await budget.dayEstimateCents(read, t0), 2.6);
  await budget.dayEstimateCents(read, t0 + budget.DAY_ESTIMATE_TTL_MS - 1);
  assert.equal(reads, 1);
  await budget.dayEstimateCents(read, t0 + budget.DAY_ESTIMATE_TTL_MS);
  assert.equal(reads, 2);
});

test("the day is read a page at a time, model routes only, and no further than five pages", async () => {
  reset();
  spread(23, "chat", 100); // 2,300 rows
  put("free-0", "doc", 50);
  assert.equal(await freeCaller(), 503);
  assert.deepEqual(dayReads().map((c) => /offset=(\d+)/.exec(c.path)?.[1]), ["0", "1000", "2000"]);
  for (const read of dayReads()) {
    assert.match(read.path, /select=route,user_id/);
    assert.match(read.path, /limit=1000/);
    assert.match(read.path, /order=created_at/);
    const named = /route=in\.\(([^)]*)\)/.exec(read.path)![1].replace(/"/g, "").split(",").sort();
    const model = (Object.keys(limiter.LIMITS) as (keyof typeof limiter.LIMITS)[]).filter(budget.spendsOnAi);
    assert.deepEqual(named, model.flatMap(limiter.spendRoutes).sort(), "a model route's rows, or its voids, are not read");
  }

  reset();
  spread(70, "grade", 100); // 7,000 rows
  await freeCaller();
  assert.equal(dayReads().length, 5);

  // A later page that fails leaves the pages already read counted.
  reset();
  spread(23, "chat", 100);
  dayCount = "later-pages-fail";
  assert.equal(await freeCaller(), 503);
  assert.equal(dayReads().length, 2);
});

test("a read that hangs costs a request the deadline, then it goes ahead, and the log says the budget was not applied", async () => {
  reset();
  const never = () => new Promise<null>(() => {});
  const started = Date.now();
  assert.equal(await budget.overDayBudget(never), false);
  const took = Date.now() - started;
  assert.ok(took >= budget.DAY_ESTIMATE_DEADLINE_MS - 50 && took < budget.DAY_ESTIMATE_DEADLINE_MS + 1_500, `waited ${took} ms`);
  assert.equal(logged.length, 1, "the deadline won and nothing was written");
  assert.match(logged[0], /^\[ai\] ALERT ai_day_budget unread: .*longer than 1500 ms/);

  for (const [read, said] of [
    [async () => { throw new Error("boom"); }, /threw: boom/],
    [async () => null, /could not be read/],
  ] as const) {
    reset();
    assert.equal(await budget.overDayBudget(read), false);
    assert.equal(logged.length, 1);
    assert.match(logged[0], said);
  }
});

test("the line that says the budget is off is one per five minutes", () => {
  reset();
  const t0 = 1_800_000_000_000;
  budget.noteDayBudget("unread", "first", t0);
  budget.noteDayBudget("unread", "second", t0 + budget.BUDGET_NOTE_EVERY_MS - 1);
  budget.noteDayBudget("paid", "the paid list", t0 + 1);
  assert.equal(logged.length, 2);
  assert.match(logged[0], /unread: first\. The day budget is not being applied/);
  assert.doesNotMatch(logged[1], /ALERT/, "an unread list of payers is not the budget being off");
  budget.noteDayBudget("unread", "third", t0 + budget.BUDGET_NOTE_EVERY_MS);
  assert.equal(logged.length, 3);
  reset();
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
  spread(8, "generate", 13); // $19.86
  process.env.AI_DAY_BUDGET_USD = "40";
  assert.equal(await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz"), null);
  reset();
  spread(8, "generate", 4); // $6.11
  process.env.AI_DAY_BUDGET_USD = "5";
  assert.equal((await limiter.enforceRateLimit(signedIn(), "fresh-user", "quiz"))?.status, 503);
  // One account's share moves with it: a third of $5, not of $15.
  reset();
  process.env.AI_DAY_BUDGET_USD = "5";
  for (const user of ["a", "b", "c"]) put(user, "generate", 20); // $3.82 each
  assert.equal(await freeCaller(), 200);
  reset();
});

test("an account's rows are added up across routes before its share is applied", () => {
  const rows = [
    { userId: "a", route: "generate" as const, n: 3 },
    { userId: "a", route: "chat" as const, n: 2 },
    { userId: "b", route: "grade" as const, n: 1 },
    { userId: "b", route: "doc" as const, n: 9 },
  ];
  assert.deepEqual(budget.accountTenths(rows).sort((x, y) => x - y), [5, 3 * 191 + 2 * 89]);
  assert.equal(budget.estimateCents(rows, 15), (5 + 751) / 10);
  // Two routes that are each under the share and together over it.
  assert.equal(
    budget.estimateCents([{ userId: "a", route: "generate", n: 20 }, { userId: "a", route: "extract", n: 20 }], 15),
    500,
  );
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
