/**
 * Where the usage counter moves, relative to everything a route can refuse.
 *
 * Every metered route used to meter first and validate second: an oversize
 * paste, an unsupported image format, a malformed body, a missing API key —
 * all of them spent an attempt and returned an error. On the free plan that is
 * one of three packs a month.
 *
 * This is a structural property, not a behavioural one, so it's checked
 * structurally. That has an obvious weakness — it reads source text, so it can
 * be fooled — but the failure it guards against is someone adding a route by
 * copying the shape of an existing one, and the shape is exactly what it reads.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { apiRoutes, block, closeParen, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * Every route file under app/api, as { name, source }, where `name` is the
 * path below app/api with the `/route.ts` dropped: "generate", "pack/[id]".
 *
 * This used to be a one-level `readdirSync`, which saw `generate` and missed
 * every nested route — so a rule stated here stopped applying to a route the
 * moment somebody put it in a subdirectory, silently, with all of these tests
 * still green.
 */
function routes(): { name: string; src: string }[] {
  return apiRoutes().map(([rel, src]) => ({
    name: rel.slice("app/api/".length, -"/route.ts".length),
    src,
  }));
}

const metered = () => routes().filter((r) => r.src.includes("enforceRateLimit("));

/** Position of the first match, or -1. Comments are stripped so prose about
 *  the limiter doesn't read as a call to it. */
function at(src: string, needle: string | RegExp): number {
  const code = src.replace(/^\s*(\/\/.*|\*.*|\/\*.*)$/gm, "");
  return typeof needle === "string" ? code.indexOf(needle) : (code.search(needle) ?? -1);
}

/**
 * Every function name that reaches the model, directly or through another.
 *
 * The obvious detector — grep the route for `api.anthropic.com` — matches
 * nothing at all. Not one route names the provider: they call `anthropicFetch`
 * from lib/ai-error.ts, and `extract-image`, `extract-pdf` and `cron/reminders`
 * don't even do that, they call `transcribeImage`, `transcribeScannedPdf` and
 * `buildSubject`. A rule written against the hostname is a rule over an empty
 * list, and an empty list passes.
 *
 * So this walks the call graph instead: seed with `anthropicFetch`, then keep
 * adding any function in lib/ whose body calls something already in the set,
 * until it stops growing. A helper added tomorrow that wraps one of these is
 * picked up without anyone editing this file.
 *
 * lib/ai-error.ts is excluded from the walk because it *defines* anthropicFetch
 * alongside the error helpers nearly every route imports — counting its own
 * functions would put `aiNotConfigured` in the set and make every route in the
 * app read as spending.
 */
function spendingNames(): Set<string> {
  const libs = sources()
    .filter(([rel]) => rel.startsWith("lib/") && rel !== "lib/ai-error.ts")
    .map(([, raw]) => withoutComments(raw));
  const names = new Set(["anthropicFetch"]);
  const calls = (body: string) => [...names].some((n) => new RegExp(`\\b${n}\\s*\\(`).test(body));

  for (let grew = true; grew; ) {
    grew = false;
    for (const s of libs) {
      for (const m of s.matchAll(/(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/g)) {
        if (names.has(m[1])) continue;
        const brace = s.indexOf("{", closeParen(s, m.index! + m[0].length - 1));
        if (brace < 0) continue;
        if (calls(block(s, brace))) {
          names.add(m[1]);
          grew = true;
        }
      }
    }
  }
  return names;
}

const SPENDS = spendingNames();

/**
 * Routes that call a model, whether or not anyone remembered to meter them.
 *
 * Deliberately not derived from `metered()`. Every other test in this file
 * starts from "routes that call enforceRateLimit" and checks what they do
 * around it — which means an unmetered one isn't failing them, it is absent
 * from them. The bill it runs up is the same either way.
 *
 * Reading the imported name rather than the module is the difference between
 * `cron/reminders`, which calls `buildSubject`, and `reminders/unsubscribe`,
 * which imports `verifyUnsubToken` out of the same file and spends nothing.
 */
const spending = () =>
  routes().filter((r) => {
    const code = withoutComments(r.src);
    return [...SPENDS].some((n) => new RegExp(`\\b${n}\\s*\\(`).test(code));
  });

test("there are metered routes to check", () => {
  // Guards the whole file: a rename that made routes() return nothing would
  // otherwise turn every assertion below into a vacuous pass.
  assert.ok(metered().length >= 10, `only found ${metered().length} metered routes`);
});

test("the call graph still reaches the routes that spend", () => {
  // The same guard for the converse test below, and it is the one that has
  // already failed once: the first version of `spending()` looked for the
  // provider hostname, matched zero routes, and passed. A detector for
  // unmetered spending that finds no spending at all is indistinguishable from
  // a clean bill of health.
  for (const n of ["transcribeImage", "transcribeScannedPdf", "buildSubject"]) {
    assert.ok(SPENDS.has(n), `${n} calls the model and the walk didn't find it`);
  }
  assert.ok(spending().length >= 12, `only ${spending().length} routes look like they spend`);
});

test("every route that calls a model counts the call", () => {
  // The converse of every other test here, and the expensive one. An
  // authenticated free account on an unmetered AI route is unlimited Anthropic
  // spend on our card, with nothing in the product looking wrong: it answers
  // 200, it is fast, and the student gets exactly what they asked for.
  const exempt = new Set([
    // Metered per browser instead of per account — it is the one route with no
    // account behind it. tests/route-auth.test.ts holds it to that.
    "try",
    // Nobody's request and nobody's quota: the nightly job, whose bound is one
    // subject line per user per day, enforced by the last_reminder_sent marker
    // it writes. A per-caller limiter here would be counting against Vercel.
    "cron/reminders",
  ]);
  const free = spending()
    .filter((r) => !exempt.has(r.name))
    .filter((r) => !r.src.includes("enforceRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(free, [], "these spend money upstream with no counter in front of them");
});

test("the scan can see the nested routes too", () => {
  // The bug this replaced: a flat readdir saw eleven routes and reported no
  // violations across the other six, which included both of the ones that
  // handle money.
  const names = routes().map((r) => r.name);
  for (const nested of ["pack/[id]", "webhooks/lemonsqueezy", "cron/reminders"]) {
    assert.ok(names.includes(nested), `${nested} is invisible to this file`);
  }
});

test("the body is parsed before the attempt is counted", () => {
  const wrong = metered()
    .filter((r) => /await re(q|quest)\.json\(\)/.test(r.src))
    .filter((r) => at(r.src, /await re(q|quest)\.json\(\)/) > at(r.src, "enforceRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these count an attempt before they can read the request");
});

test("the API key is checked before the attempt is counted", () => {
  const wrong = metered()
    .filter((r) => r.src.includes("ANTHROPIC_API_KEY"))
    .filter((r) => at(r.src, "ANTHROPIC_API_KEY") > at(r.src, "enforceRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these charge a student for our own missing key");
});

test("no route asserts the API key is present with `!`", () => {
  // `process.env.ANTHROPIC_API_KEY!` sends the header as the string "undefined"
  // and comes back a 401, which reads to the student as "retry" — into a wall.
  const wrong = routes()
    .filter((r) => r.src.includes("ANTHROPIC_API_KEY!"))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "use aiNotConfigured() instead");
});

test("every route that spends money upstream can hand the attempt back", () => {
  // The counter has to move before the expensive call — concurrent requests
  // would otherwise both read a count that hasn't caught up — so a route that
  // can fail after that point needs a way to undo it.
  const exempt = new Set([
    // No model call at all: local ZIP+XML parsing, so its cap is a burst guard
    // on function time. Nothing downstream of the counter can fail expensively.
    "extract-doc",
  ]);
  const wrong = metered()
    .filter((r) => !exempt.has(r.name))
    .filter((r) => !r.src.includes("refundRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these can fail after charging, with no refund");
});

test("no route trusts the model's reply to be text", () => {
  // `data.content?.[0]?.text` is a field out of JSON.parse. Annotating it
  // `: string` convinced TypeScript and nothing else; a non-string reaching
  // React is a thrown error, not a bad render. displayText() is the check.
  const wrong = routes()
    .filter((r) => /content\?\.\[0\]\?\.text/.test(r.src))
    .filter((r) => !r.src.includes("displayText("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these hand the model's reply straight to the client");
});

test("a refund never runs before the charge it undoes", () => {
  const wrong = metered()
    .filter((r) => r.src.includes("refundRateLimit("))
    .filter((r) => at(r.src, "refundRateLimit(") < at(r.src, "enforceRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these refund on a path that was never charged");
});
