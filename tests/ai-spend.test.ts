/**
 * `npm run ai-spend` tells the owner what spent the AI credit.
 *
 * The provider's balance ran out and nobody could say whether a student, a
 * script or a laptop experiment emptied it: token counts go to a console the
 * host keeps for an hour. What lasts is the usage ledger, one row per call that
 * reached the provider, and until now nothing read it.
 *
 * The report is an estimate, because a row records no tokens, so what is pinned
 * here is what makes the estimate trustworthy: every route has a price, a call
 * that was billed and delivered nothing is still priced, an unmetered route
 * costs nothing, the totals add up, and the command cannot write to the
 * production database it is pointed at.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  ABRUPT_MIN_CALLS,
  DEMO_COST,
  DEMO_ROUTE,
  ROUTE_COST,
  TOP_USERS,
  formatReport,
  priceOf,
  summarise,
  type UsageRow,
} from "../lib/ai-spend";
import { LIMITS, voidRoute, type RouteName } from "../lib/rate-limit";
import { PAGE_SIZE } from "../lib/paged";
import { DEFAULT_DAYS, NO_CREDENTIALS, daysFrom, readLedger } from "../scripts/ai-spend";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const NOW = new Date("2026-10-10T12:00:00Z");
const at = (day: string, hour: number, minute = 0) =>
  `${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+00:00`;

/** `n` rows for one account on one route, a minute apart from `hour`. */
const calls = (user: string, route: string, n: number, day: string, hour: number): UsageRow[] =>
  Array.from({ length: n }, (_, i) => ({ user_id: user, route, created_at: at(day, hour, i) }));

const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} is not ${b}`);

const DAY = "2026-10-08";
const FIXED: UsageRow[] = [
  ...calls(A, "quiz-explain", 40, DAY, 9),
  ...calls(A, voidRoute("generate"), 3, DAY, 10),
  ...calls(B, "chat", 2, DAY, 11),
  ...calls(C, "doc", 5, DAY, 12),
];

test("the report counts every call by route and prices it", () => {
  const s = summarise(FIXED, [], { days: 30, now: NOW });
  const route = (name: string) => s.byRoute.find((r) => r.route === name);

  assert.equal(route("quiz-explain")?.calls, 40);
  assert.equal(route("generate:void")?.calls, 3);
  assert.equal(route("chat")?.calls, 2);
  assert.equal(route("doc")?.calls, 5);
  assert.equal(s.total.calls, 50);

  near(route("quiz-explain")!.high, 40 * ROUTE_COST["quiz-explain"].high, "quiz-explain at the caps");
  near(route("quiz-explain")!.low, 40 * ROUTE_COST["quiz-explain"].low, "quiz-explain, ordinary");
  near(route("chat")!.high, 2 * ROUTE_COST.chat.high, "chat at the caps");
  assert.deepEqual(s.unpriced, []);
});

test("a call that was billed and delivered nothing is priced as its route", () => {
  // A `:void` row is the provider having answered and the student having got
  // nothing. At $0 the account looping on a pack that always truncates, the
  // dearest thing an account can do here, would be the one the report misses.
  assert.deepEqual(priceOf("generate:void"), ROUTE_COST.generate);
  assert.deepEqual(priceOf(voidRoute("quiz")), ROUTE_COST.quiz);
  assert.ok(ROUTE_COST.generate.low > 0);

  const s = summarise(FIXED, [], { days: 30, now: NOW });
  const voided = s.byRoute.find((r) => r.route === "generate:void")!;
  near(voided.high, 3 * ROUTE_COST.generate.high, "three voided packs at the caps");
  near(voided.low, 3 * ROUTE_COST.generate.low, "three voided packs, ordinary");
});

test("a route that calls no model costs nothing, and still shows its calls", () => {
  const s = summarise(FIXED, [], { days: 30, now: NOW });
  const doc = s.byRoute.find((r) => r.route === "doc")!;
  assert.deepEqual([doc.calls, doc.low, doc.high], [5, 0, 0]);
  for (const free of ["doc", "youtube", "handoff"] as const) {
    assert.deepEqual(ROUTE_COST[free], { low: 0, high: 0 }, free);
  }
});

test("the accounts are ranked by what they could have cost", () => {
  const s = summarise(FIXED, [], { days: 30, now: NOW });
  assert.deepEqual(s.topUsers.map((u) => u.user_id), [A, B, C]);

  const a = s.topUsers[0];
  assert.equal(a.calls, 43);
  near(a.high, 40 * ROUTE_COST["quiz-explain"].high + 3 * ROUTE_COST.generate.high, "A at the caps");
  assert.equal(a.first, "2026-10-08T09:00:00.000Z");
  assert.equal(a.last, "2026-10-08T10:02:00.000Z");
  assert.deepEqual(a.routes.map((r) => [r.route, r.calls]).sort(), [["generate:void", 3], ["quiz-explain", 40]]);

  assert.equal(s.topUsers[2].high, 0);
  assert.equal(s.topUsers[2].calls, 5);
});

test("the ordinary figure never passes the at-the-caps one, and the totals add up", () => {
  const s = summarise(
    [...FIXED, ...calls(B, "generate", 2, "2026-10-09", 8), ...calls(C, "solve", 1, "2026-10-09", 9)],
    [{ created_at: at("2026-10-09", 10) }],
    { days: 30, now: NOW },
  );
  const every = [s.total, ...s.byDay, ...s.byRoute, ...s.topUsers, ...s.byDay.flatMap((d) => d.routes)];
  for (const line of every) assert.ok(line.low <= line.high, JSON.stringify(line));

  assert.deepEqual(s.byDay.map((d) => [d.day, d.calls]), [["2026-10-08", 50], ["2026-10-09", 4]]);
  for (const key of ["calls", "low", "high"] as const) {
    const days = s.byDay.reduce((n, d) => n + d[key], 0);
    const routes = s.byRoute.reduce((n, r) => n + r[key], 0);
    near(days, s.total[key], `the days' ${key}`);
    near(routes, s.total[key], `the routes' ${key}`);
    for (const d of s.byDay) near(d.routes.reduce((n, r) => n + r[key], 0), d[key], `${d.day} ${key}`);
  }
  // The accounts leave out the demo row, which belongs to nobody.
  near(s.topUsers.reduce((n, u) => n + u.high, 0) + DEMO_COST.high, s.total.high, "accounts plus the demo");
});

test("every metered route has a price, so a new route cannot go unpriced", () => {
  for (const route of Object.keys(LIMITS) as RouteName[]) {
    const price = ROUTE_COST[route];
    assert.ok(price, `${route} is in LIMITS and has no entry in ROUTE_COST`);
    assert.ok(price.low >= 0 && price.low <= price.high, `${route}: ${JSON.stringify(price)}`);
    assert.deepEqual(priceOf(route), price);
  }
  assert.deepEqual(Object.keys(ROUTE_COST).sort(), Object.keys(LIMITS).sort());
  // Every route that calls a model costs something.
  for (const route of Object.keys(LIMITS) as RouteName[]) {
    if (["doc", "youtube", "handoff"].includes(route)) continue;
    assert.ok(ROUTE_COST[route].low > 0, `${route} calls a model and is priced at $0`);
  }
});

test("the prices are the arithmetic the limits were set by", () => {
  // lib/rate-limit.ts works a full English pack out at $0.191 beside
  // LIMITS.generate, and the plan ceilings rest on it.
  assert.equal(ROUTE_COST.generate.high.toFixed(3), "0.191");
  // The pack is the dearest call and the tutor the dearest Haiku one.
  const dearest = Object.entries(ROUTE_COST).sort(([, a], [, b]) => b.high - a.high).map(([r]) => r);
  assert.deepEqual(dearest.slice(0, 3), ["generate", "extract", "chat"]);
  // app/api/try/route.ts bounds a demo at about seven cents.
  assert.ok(DEMO_COST.high > 0.04 && DEMO_COST.high < 0.08, String(DEMO_COST.high));
  assert.ok(DEMO_COST.low <= DEMO_COST.high);
});

test("a route nobody priced is counted and named, not dropped", () => {
  const s = summarise([{ user_id: A, route: "summarise-v2", created_at: at(DAY, 9) }], [], { days: 30, now: NOW });
  assert.equal(priceOf("summarise-v2"), null);
  assert.equal(priceOf("constructor"), null);
  assert.equal(s.total.calls, 1);
  assert.deepEqual(s.unpriced.map((r) => [r.route, r.calls]), [["summarise-v2", 1]]);
  assert.match(formatReport(s), /ROUTES WITH NO PRICE[\s\S]*summarise-v2/);
});

test("the demo's rows are priced and belong to no account", () => {
  const s = summarise([], [{ created_at: at(DAY, 9) }, { created_at: at(DAY, 10) }], { days: 30, now: NOW });
  const demo = s.byRoute.find((r) => r.route === DEMO_ROUTE)!;
  assert.equal(demo.calls, 2);
  near(demo.high, 2 * DEMO_COST.high, "two demos at the caps");
  assert.deepEqual(s.topUsers, []);
});

test("rows outside the window are left out", () => {
  const s = summarise(
    [
      { user_id: A, route: "chat", created_at: "2026-10-02T12:00:01Z" },
      { user_id: B, route: "chat", created_at: "2026-10-02T11:59:59Z" },
      { user_id: C, route: "chat", created_at: "not a date" },
    ],
    [{ created_at: "2026-09-01T00:00:00Z" }],
    { days: 8, now: NOW },
  );
  assert.equal(s.total.calls, 1);
  assert.deepEqual(s.topUsers.map((u) => u.user_id), [A]);
  assert.equal(s.since, "2026-10-02T12:00:00.000Z");
});

test("only the ten dearest accounts are named", () => {
  const rows = Array.from({ length: 14 }, (_, i) =>
    calls(`user-${String(i).padStart(2, "0")}`, "chat", i + 1, DAY, 9)).flat();
  const s = summarise(rows, [], { days: 30, now: NOW });
  assert.equal(s.topUsers.length, TOP_USERS);
  assert.equal(s.topUsers[0].user_id, "user-13");
  assert.equal(s.topUsers[0].calls, 14);
  assert.equal(s.topUsers.at(-1)!.user_id, "user-04");
});

test("a burst of paid calls followed by silence is reported with its last hour", () => {
  // What an empty balance looks like in the ledger: once the provider refuses,
  // every call is refunded and leaves no row, so the rows simply stop.
  const rows = [
    ...calls(B, "chat", 2, "2026-10-06", 14),
    { user_id: A, route: "generate", created_at: at("2026-10-07", 20, 5) },
    ...[30, 31, 32].map((m) => ({ user_id: A, route: "generate", created_at: at("2026-10-07", 20, m) })),
    ...calls(A, "quiz-explain", 9, "2026-10-07", 21),
    // Unmetered routes keep writing rows on an empty balance. They are not a
    // sign the credit came back.
    ...calls(C, "doc", 3, "2026-10-07", 23),
    ...calls(B, "chat", 1, "2026-10-09", 9),
  ];
  const s = summarise(rows, [], { days: 30, now: NOW });

  assert.equal(s.abruptStops.length, 1);
  const stop = s.abruptStops[0];
  assert.equal(stop.day, "2026-10-07");
  assert.equal(stop.last, "2026-10-07T21:08:00.000Z");
  assert.equal(stop.next, "2026-10-09T09:00:00.000Z");
  // 20:08 to 21:08: the nine explanations and the three packs from 20:30 on.
  // The pack at 20:05 is more than an hour before the last call.
  assert.deepEqual(stop.lastHour.map((r) => [r.route, r.calls]), [["generate", 3], ["quiz-explain", 9]]);
  assert.ok(stop.quietHours > 35 && stop.quietHours < 36, String(stop.quietHours));

  const text = formatReport(s);
  assert.match(text, /2026-10-07 {2}last paid call 2026-10-07 21:08 UTC, next paid call 2026-10-09 09:00 UTC/);
});

test("an ordinary evening is not called a stop, and neither is a call a minute ago", () => {
  // Fewer than the threshold in the last hour: a student who went to bed.
  const quiet = summarise(calls(A, "chat", ABRUPT_MIN_CALLS - 1, "2026-10-07", 21), [], { days: 30, now: NOW });
  assert.deepEqual(quiet.abruptStops, []);

  // A burst that is still going: nothing has followed yet because it is now.
  const live = summarise(calls(A, "chat", 12, "2026-10-10", 11), [], { days: 30, now: NOW });
  assert.deepEqual(live.abruptStops, []);

  // The same burst with nothing after it for the rest of the window.
  const dead = summarise(calls(A, "chat", 12, "2026-10-08", 11), [], { days: 30, now: NOW });
  assert.equal(dead.abruptStops.length, 1);
  assert.equal(dead.abruptStops[0].next, null);
  assert.match(formatReport(dead), /no paid call since/);
});

test("the printed report names user ids and says what it cannot see", () => {
  const text = formatReport(summarise(FIXED, [{ created_at: at(DAY, 13) }], { days: 30, now: NOW }));
  assert.match(text, /^AI spend, last 30 days/);
  for (const id of [A, B, C]) assert.ok(text.includes(id), id);
  assert.ok(text.indexOf(A) < text.indexOf(B) && text.indexOf(B) < text.indexOf(C));
  assert.match(text, /generate:void\s+3 calls/);
  assert.match(text, /WHAT THIS CANNOT SEE/);
  assert.match(text, /write no row/);
  assert.match(text, /Anthropic console/);
  assert.ok(!text.includes("@"), "nothing that looks like an email address");

  const empty = formatReport(summarise([], [], { days: 7, now: NOW }));
  assert.match(empty, /0 calls, \$0\.00 to \$0\.00/);
  assert.match(empty, /no rows in this window/);
});

test("a drawn board is counted as a board, never as a call or a cost", () => {
  // w67 logs one `board` row per whiteboard drawn, beside the chat or solve
  // call that wrote it. Read as a call it doubled the board turns and showed
  // up as an unpriced route; read as paid traffic it hid a stop.
  const boards = (user: string, n: number, day: string, hour: number) => calls(user, "board", n, day, hour);
  const plain = summarise(FIXED, [], { days: 30, now: NOW });
  const s = summarise([...FIXED, ...boards(A, 4, DAY, 9), ...boards(B, 2, DAY, 11)], [], { days: 30, now: NOW });
  assert.equal(s.boards, 6);
  assert.equal(plain.boards, 0);
  assert.deepEqual(s.total, plain.total);
  assert.deepEqual(s.byRoute, plain.byRoute);
  assert.deepEqual(s.byDay, plain.byDay);
  assert.deepEqual(s.topUsers, plain.topUsers);
  assert.deepEqual(s.unpriced, []);
  assert.match(formatReport(s), /^Boards drawn: 6 /m);
  assert.doesNotMatch(formatReport(s), /^ +board +\d/m);

  // Boards drawn after the last paid call are not paid calls: the stop stands.
  const burst = [...calls(A, "quiz-explain", 9, "2026-10-07", 21), ...calls(B, "chat", 1, "2026-10-09", 9)];
  const withBoards = summarise([...burst, ...boards(A, 3, "2026-10-08", 2)], [], { days: 30, now: NOW });
  assert.deepEqual(withBoards.abruptStops, summarise(burst, [], { days: 30, now: NOW }).abruptStops);
  assert.equal(withBoards.abruptStops.length, 1);
});

test("--days is read, defaulted and refused when it is not a day count", () => {
  assert.equal(daysFrom([]), DEFAULT_DAYS);
  assert.equal(DEFAULT_DAYS, 30);
  assert.equal(daysFrom(["--days", "7"]), 7);
  assert.equal(daysFrom(["--days=90"]), 90);
  for (const bad of [["--days"], ["--days", "0"], ["--days", "1.5"], ["--days=abc"], ["--days", "5000"]]) {
    assert.throws(() => daysFrom(bad), /whole number/, bad.join(" "));
  }
});

/**
 * A stand-in for the Supabase client that holds rows in memory and records
 * every method called on it. No server and no network: the point is which
 * methods the command calls, and that it keeps asking past the first page.
 */
function fakeDb(tables: Record<string, Record<string, unknown>[]>, failOnPage?: number) {
  const called: string[] = [];
  let pages = 0;
  const db = {
    from(table: string) {
      called.push(`from:${table}`);
      let since = "";
      const q = {
        select(cols: string) { called.push(`select:${cols}`); return q; },
        gte(col: string, value: string) { called.push(`gte:${col}`); since = value; return q; },
        order(col: string) { called.push(`order:${col}`); return q; },
        async range(from: number, to: number) {
          called.push("range");
          pages += 1;
          if (pages === failOnPage) return { data: null, error: { message: "the read timed out" } };
          const rows = (tables[table] ?? []).filter((r) => String(r.created_at) >= since);
          return { data: rows.slice(from, to + 1), error: null };
        },
      };
      return q;
    },
  };
  return { db: db as unknown as SupabaseClient, called };
}

test("the command reads the whole ledger, a page at a time, and only reads", async () => {
  const many = PAGE_SIZE * 2 + 345;
  const usage = Array.from({ length: many }, (_, i) => ({
    id: i, user_id: i % 3 === 0 ? A : B, route: "grade", created_at: "2026-10-05T00:00:00.000Z",
  }));
  usage.push({ id: many, user_id: C, route: "chat", created_at: "2026-01-01T00:00:00.000Z" });
  const { db, called } = fakeDb({ api_usage: usage, anon_try_usage: [{ id: 1, created_at: "2026-10-05T00:00:00.000Z" }] });

  const ledger = await readLedger(db, "2026-09-10T12:00:00.000Z");
  assert.equal(ledger.complete, true);
  assert.equal(ledger.rows.length, many, "a thousand rows is where PostgREST stops, not where the ledger does");
  assert.equal(ledger.anonRows.length, 1);

  assert.deepEqual([...new Set(called)].sort(), [
    "from:anon_try_usage",
    "from:api_usage",
    "gte:created_at",
    "order:id",
    "range",
    "select:created_at",
    "select:user_id, route, created_at",
  ]);
  assert.equal(called.filter((c) => c === "range").length, 4);

  const s = summarise(ledger.rows, ledger.anonRows, { days: 30, now: NOW });
  assert.equal(s.total.calls, many + 1);
});

test("a page that fails is reported as incomplete, not printed as the whole", async () => {
  const usage = Array.from({ length: PAGE_SIZE + 10 }, (_, i) => ({
    id: i, user_id: A, route: "grade", created_at: "2026-10-05T00:00:00.000Z",
  }));
  const { db } = fakeDb({ api_usage: usage, anon_try_usage: [] }, 2);
  const logged: unknown[][] = [];
  const real = console.error;
  console.error = (...args: unknown[]) => { logged.push(args); };
  try {
    const ledger = await readLedger(db, "2026-09-10T12:00:00.000Z");
    assert.equal(ledger.complete, false);
    assert.equal(ledger.rows.length, PAGE_SIZE);
  } finally {
    console.error = real;
  }
  assert.deepEqual(logged, [["[ai-spend] reading api_usage failed:", "the read timed out"]]);
  assert.match(src("scripts/ai-spend.ts"), /if \(!ledger\.complete\)[\s\S]*INCOMPLETE/);
});

test("neither file can write to the database, and nothing prints a setting", () => {
  const WRITES = [".insert(", ".update(", ".delete(", ".upsert(", ".rpc("];
  for (const file of ["lib/ai-spend.ts", "scripts/ai-spend.ts"]) {
    const code = withoutComments(src(file));
    for (const op of WRITES) assert.ok(!code.includes(op), `${file} calls ${op}`);
    assert.ok(!/\bfetch\(/.test(code), `${file} makes a request of its own`);
  }

  // The summariser is rows in, text out: no client, no clock but the one handed
  // in, no file, no console.
  const lib = withoutComments(src("lib/ai-spend.ts"));
  for (const io of ["supabase", "process.", "console.", "node:fs", ".from("]) {
    assert.ok(!lib.includes(io), `lib/ai-spend.ts reaches for ${io}`);
  }

  // The script never touches the environment itself, so it has nothing of it
  // to print. `adminClient` reads the two settings and names a missing one.
  const script = withoutComments(src("scripts/ai-spend.ts"));
  assert.ok(!script.includes("process.env"), "scripts/ai-spend.ts reads process.env");
  assert.match(script, /adminClient\("ai-spend"\)/);
  assert.deepEqual(
    [...script.matchAll(/\.from\("(\w+)"\)/g)].map((m) => m[1]).sort(),
    ["anon_try_usage", "api_usage"],
  );
  assert.ok(!/email/i.test(script) && !/email/i.test(lib.replace(/no email/g, "")), "no email is read or printed");
});

/**
 * The command itself, in a folder of its own, with exactly the environment
 * given: nothing of this machine's or the suite's leaks in but PATH and HOME
 * (and the NODE_ENV the types insist on).
 * `dotEnv` is the `.env.local` it finds beside it, as the owner's run does.
 */
function runCommand(dotEnv: string, env: Record<string, string>) {
  const root = join(import.meta.dirname, "..");
  const cwd = mkdtempSync(join(tmpdir(), "ai-spend-"));
  writeFileSync(join(cwd, ".env.local"), dotEnv);
  return new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
    execFile(
      join(root, "node_modules/.bin/tsx"),
      // tsx looks for the `@/` paths from the folder it is run in.
      ["--tsconfig", join(root, "tsconfig.json"), join(root, "scripts/ai-spend.ts")],
      { cwd, env: { NODE_ENV: "test", PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env }, timeout: 60_000 },
      (err, stdout, stderr) => {
        rmSync(cwd, { recursive: true, force: true });
        done({ code: err ? (typeof err.code === "number" ? err.code : -1) : 0, stdout, stderr });
      },
    );
  });
}

test("on the owner's laptop, where .env.local has no service key, the command says how to hand it one", async () => {
  // The owner's file as it is: an address and no service key. The address is
  // one nothing listens on, and the run must not get as far as using it.
  const run = await runCommand("NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:9\n", {});
  assert.equal(run.code, 1);
  assert.equal(run.stdout, "", "no report is printed without the ledger");
  assert.match(run.stderr, /\[ai-spend\] no service credentials: SUPABASE_SERVICE_ROLE_KEY is not set/);
  assert.ok(run.stderr.includes(NO_CREDENTIALS), "the remedy is what the run prints");

  // The remedy: which variable, where it is, how to pass it for this run, that
  // it stays out of the file, and the way round that needs no key.
  assert.match(NO_CREDENTIALS, /SUPABASE_SERVICE_ROLE_KEY is not in \.env\.local, and should stay out of it/);
  assert.match(NO_CREDENTIALS, /Project Settings > API keys > service_role/);
  assert.match(
    NO_CREDENTIALS,
    /read -s SUPABASE_SERVICE_ROLE_KEY[^\n]*\n\s*export SUPABASE_SERVICE_ROLE_KEY\n\s*npm run ai-spend/,
  );
  assert.match(NO_CREDENTIALS, /OWNER-DO-THIS\.md section 9b[\s\S]*SQL editor/);
  // It is sent to the project folder only for the setting that lives there.
  assert.match(NO_CREDENTIALS, /NEXT_PUBLIC_SUPABASE_URL is read from \.env\.local[\s\S]*project folder/);
  assert.ok(!/No Supabase service credentials\. Run this from the project folder/.test(run.stderr));
  // And it is advice, not a setting: no value of anything.
  assert.ok(!run.stderr.includes("127.0.0.1"), "the address is not printed");
});

test("a key handed over from the shell is the one used, over whatever .env.local holds", async () => {
  // A stand-in for the database: every read answers no rows, and keeps what it
  // was asked and with which key.
  const seen: { method: string; path: string; key: string }[] = [];
  const server = createServer((req, res) => {
    seen.push({
      method: req.method ?? "",
      path: (req.url ?? "").split("?")[0],
      key: String(req.headers.apikey ?? ""),
    });
    res.writeHead(200, { "content-type": "application/json" }).end("[]");
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const run = await runCommand(
      `NEXT_PUBLIC_SUPABASE_URL=${url}\nSUPABASE_SERVICE_ROLE_KEY=stale-key-in-the-file\n`,
      { SUPABASE_SERVICE_ROLE_KEY: "key-from-the-shell" },
    );
    assert.equal(run.code, 0, run.stderr);
    assert.ok(run.stdout.length > 0, "the report is printed");
    assert.ok(!run.stderr.includes(NO_CREDENTIALS));
    assert.deepEqual([...new Set(seen.map((r) => r.path))].sort(), [
      "/rest/v1/anon_try_usage",
      "/rest/v1/api_usage",
    ]);
    assert.ok(seen.every((r) => r.method === "GET"), "it only reads");
    assert.ok(seen.every((r) => r.key === "key-from-the-shell"), "the shell's key wins");
    assert.ok(!(run.stdout + run.stderr).includes("key-from-the-shell"), "and is never printed");
  } finally {
    await new Promise((closed) => server.close(closed));
  }
});

test("the command is in package.json and the owner's page says how to run it", () => {
  const pkg = JSON.parse(src("package.json")) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts["ai-spend"], "tsx scripts/ai-spend.ts");

  const owner = src(".claude/million/OWNER-DO-THIS.md");
  assert.ok(owner.includes("npm run ai-spend"));
  // This laptop has no service key, so the page has to say where one comes
  // from and how to pass it, before the command it is needed by.
  const section = owner.slice(owner.indexOf("## 9b."), owner.indexOf("## 10."));
  assert.match(section, /Project Settings, API keys, `service_role`/);
  assert.match(
    section,
    /read -s SUPABASE_SERVICE_ROLE_KEY\nexport SUPABASE_SERVICE_ROLE_KEY\nnpm run ai-spend\n/,
  );
  assert.match(section, /`\.env\.local` holds the address and the publishable key only\. Keep it that way/);
  assert.match(owner, /select date_trunc\('day', ?created_at\)[^;]*from api_usage[^;]*interval '30 days'[^;]*;/);
  for (const step of [/auto-reload/i, /low[- ]balance/i, /workspace/i, /spend limit/i, /Confirm email/i,
    /anonymous sign-ins/i, /rate limit/i, /CAPTCHA/i]) {
    assert.match(owner, step);
  }
});
