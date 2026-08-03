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
 *
 * The source arrives with its comments gone, once, so every rule below reads the
 * same text. It used to arrive raw and each rule stripped it or didn't: the
 * position checks ran a line-anchored stripper of their own, and the `includes`
 * filters ran none at all — which meant a `refundRateLimit(` or a
 * `displayText(` commented out during an afternoon's debugging still satisfied
 * the rule that asks for it. Nothing in the tree does that today; the point is
 * that nothing would have said so.
 */
function routes(): { name: string; src: string }[] {
  return apiRoutes().map(([rel, src]) => ({
    name: rel.slice("app/api/".length, -"/route.ts".length),
    src: withoutComments(src),
  }));
}

const metered = () => routes().filter((r) => r.src.includes("enforceRateLimit("));

/** Position of the first occurrence, or -1. */
const at = (src: string, needle: string) => src.indexOf(needle);

/**
 * Every point at which a route reads its request body.
 *
 * This used to be `await re(q|quest).json()` — the shape twenty of the
 * twenty-three routes happen to use. The three it missed are the file uploads:
 * `extract-doc`, `extract-image` and `extract-pdf` all call
 * `await req.formData()`, all three are metered, and none of them was in this
 * test's population at all. Not passing it — absent from it. A malformed
 * multipart body is the likeliest thing on the whole route to fail after the
 * attempt has been counted, and it was the one case the rule couldn't see.
 *
 * So the shape is `await <the request>.<anything>()`, with the request's name
 * read out of the handler's own signature rather than assumed. Every
 * promise-returning method on a Request is a body reader — json, text, formData,
 * arrayBuffer, blob, bytes — so awaiting anything off it is reading the body,
 * and a method the standard adds tomorrow needs no list updating here.
 */
function bodyReads(src: string): number[] {
  const params = new Set(
    [...src.matchAll(/export\s+async\s+function\s+(?:GET|POST|PUT|PATCH|DELETE)\(\s*(\w+)\s*:\s*(?:Next)?Request/g)]
      .map((m) => m[1]),
  );
  if (!params.size) return [];
  const reads = new RegExp(String.raw`await\s+(?:${[...params].join("|")})\.\w+\s*\(\s*\)`, "g");
  return [...src.matchAll(reads)].map((m) => m.index);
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
  routes().filter((r) => [...SPENDS].some((n) => new RegExp(`\\b${n}\\s*\\(`).test(r.src)));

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
  const spends = spending();
  assert.deepEqual(
    [...exempt].filter((name) => !spends.some((r) => r.name === name)),
    [],
    "an exemption names a route that no longer spends — the reason it was written down is gone",
  );
  const free = spends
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

test("the scan finds every way a route reads its body", () => {
  // The floor, and the three that were missing. `formData` is not a variant
  // spelling of `json` — it is how every upload route in the app works, and the
  // rule below had never once been applied to one.
  const withBody = metered().filter((r) => bodyReads(r.src).length);
  assert.ok(withBody.length >= 13, `only ${withBody.length} metered routes look like they read a body`);
  for (const upload of ["extract-doc", "extract-image", "extract-pdf"]) {
    const r = withBody.find((x) => x.name === upload);
    assert.ok(r, `${upload} reads a multipart body and the scan didn't find it`);
  }

  // And each shape, including one the app doesn't use yet.
  const sig = "export async function POST(req: Request) {\n";
  assert.equal(bodyReads(`${sig}  const b = await req.json();\n}`).length, 1);
  assert.equal(bodyReads(`${sig}  const f = await req.formData();\n}`).length, 1);
  assert.equal(bodyReads(`${sig}  const b = await req.bytes();\n}`).length, 1);
  // Two handlers, two names, both counted.
  assert.equal(
    bodyReads(`${sig}  await req.text();\n}\nexport async function PUT(request: Request) {\n  await request.json();\n}`).length,
    2,
  );
  // Awaiting something that isn't the request is not a body read.
  assert.equal(bodyReads(`${sig}  const s = await supabase.auth.getUser();\n}`).length, 0);
  // Nor is reading a body off a handler that never declared one.
  assert.equal(bodyReads("const f = async () => await req.json();").length, 0);
});

test("the body is parsed before the attempt is counted", () => {
  // Every read, not the first: a route that reads twice has to be clear of the
  // counter on both, and the one that isn't is the one that spends.
  const wrong = metered()
    .filter((r) => bodyReads(r.src).length)
    .filter((r) => Math.max(...bodyReads(r.src)) > at(r.src, "enforceRateLimit("))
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
  const all = metered();
  assert.deepEqual(
    [...exempt].filter((name) => !all.some((r) => r.name === name)),
    [],
    "an exemption names a route that is no longer metered",
  );
  const wrong = all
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

/**
 * Brace depth at every character of a route.
 *
 * Naive counting, and sound here for a reason the test below checks rather than
 * assumes: comments are already gone, and no route carries an unbalanced brace
 * inside a string. The prompts are where that could break — several of them ask
 * the model for JSON and show it the shape — and every one of those braces comes
 * in a pair. A file whose depth doesn't return to zero is a file this can't read,
 * and the check says so instead of quietly answering wrong.
 *
 * A pair's `{` and its `}` both read as the depth *outside* the block, so two
 * statements written side by side in one block have the same depth and nothing
 * between them dips below it.
 */
function braceDepths(src: string): number[] {
  const depths: number[] = [];
  let depth = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "{") { depths[i] = depth; depth++; continue; }
    if (c === "}") { depth--; depths[i] = depth; continue; }
    depths[i] = depth;
  }
  return depths;
}

/**
 * Is a refund guaranteed to have run by the time control reaches `at`?
 *
 * Not "is there a refund earlier in the file" — that is the question the older
 * test asks, and a route can answer yes to it with a single refund in its
 * `catch` while an `if` twenty lines up returns 400 having charged for nothing.
 * The question is whether some refund *dominates* this return: written earlier,
 * and in a block that is still open at the return. If the depth never drops
 * below the refund's own between the two, its block never closed, so the only
 * way to be standing here is to have gone through it.
 */
function refundDominates(src: string, depths: number[], at: number): boolean {
  for (const m of src.matchAll(/refundRateLimit\(/g)) {
    const from = m.index;
    if (from >= at) continue;
    let lowest = depths[from];
    for (let i = from; i <= at; i++) if (depths[i] < lowest) lowest = depths[i];
    if (lowest >= depths[from]) return true;
  }
  return false;
}

/**
 * Every way a route hands back a failure, as its position and the name a reader
 * would know it by — the `code` the screen translates, or the helper's name for
 * the three that get their code from lib/api-response.ts.
 *
 * A `NextResponse.json` is only one of these if the call itself carries a 4xx or
 * 5xx. Reading for `status:` anywhere after the `return` matches the success
 * response of every route that has a `catch` below it, which is every route: the
 * whole population becomes "all of them" and the rule stops meaning anything.
 */
function failureExits(src: string): { at: number; label: string }[] {
  const exits: { at: number; label: string }[] = [];
  for (const m of src.matchAll(/return\s+(aiEmptyResponse|aiUpstreamFailure|aiNotConfigured)\s*\(/g)) {
    exits.push({ at: m.index, label: m[1] });
  }
  for (const m of src.matchAll(/return\s+NextResponse\.json\s*\(/g)) {
    const open = src.indexOf("(", m.index + "return".length);
    const call = src.slice(open, closeParen(src, open));
    if (!/\bstatus:\s*[45]\d\d/.test(call)) continue;
    const code = /\bcode:\s*"([^"]+)"/.exec(call);
    exits.push({ at: m.index, label: code ? code[1] : "(uncoded)" });
  }
  return exits.sort((a, b) => a.at - b.at);
}

test("every route this reads is one it can read", () => {
  // See braceDepths. The algorithm is only sound while this holds.
  for (const r of routes()) {
    const depths = braceDepths(r.src);
    assert.equal(depths[depths.length - 1], 0, `${r.name}: braces don't balance, so depth means nothing`);
    assert.equal(depths.reduce((a, b) => Math.min(a, b), 0), 0, `${r.name}: a closing brace with nothing open`);
  }
});

test("the dominance check knows a shared block from a sibling one", () => {
  // The rule below is one regex and one loop away from being a rule about
  // nothing, and neither would show: every route in the tree passes either way,
  // because they all happen to hold. So the check is asked the questions whose
  // answers differ — with a `d` in place of `depths` nothing here changes.
  const ask = (src: string) => {
    const at = src.indexOf("RETURN");
    return refundDominates(src, braceDepths(src), at);
  };
  assert.equal(ask("if (bad) { refundRateLimit(); RETURN }"), true, "same block");
  assert.equal(ask("if (bad) { refundRateLimit(); if (x) { y() } RETURN }"), true, "nested block between");
  assert.equal(ask("if (a) { refundRateLimit(); } RETURN"), false, "the refund's block closed first");
  assert.equal(ask("RETURN refundRateLimit();"), false, "the refund comes after");
  assert.equal(ask("try { x() } catch { refundRateLimit(); } RETURN"), false, "only the catch refunds");
  assert.equal(ask("f() { RETURN }"), false, "no refund at all");
});

test("every failure after the charge hands the attempt back, or says why not", () => {
  // The older rule above asks whether the file contains the word. A route can
  // satisfy that with one refund in its `catch` and still have four `return`s
  // above it that charged a student for a request that produced nothing — which
  // is the shape of the bug in the first place, not a hypothetical one. This
  // asks the question per exit instead.
  //
  // The exemptions are the exits where the charge is honest: the work the
  // counter counts had already happened by the time the answer turned out to be
  // a refusal. Each one is a sentence rather than a name, because "the tokens
  // were spent reading it" and "we haven't spent anything yet" look identical in
  // a list of route names.
  const CHARGED_ANYWAY = new Map<string, string>([
    ["extract-doc:doc_too_complex", "the zip was already being unpacked — function time is what this cap guards"],
    ["extract-doc:doc_unreadable", "same: the parse ran, and running it is the cost"],
    ["extract-doc:doc_no_text", "the file was unpacked and read; it just had nothing in it"],
    ["extract-doc:server_error", "past the parse, so the time was spent whatever went wrong"],
    ["extract-image:photo_unreadable", "the model read the photo — that is the tokens — and couldn't make it out"],
    ["extract-pdf:pdf_no_text", "the vision call ran over the scan; the pages were transcribed to nothing"],
  ]);

  const uncovered: string[] = [];
  for (const r of metered()) {
    const charge = at(r.src, "enforceRateLimit(");
    const depths = braceDepths(r.src);
    for (const exit of failureExits(r.src)) {
      // Before the counter moves there is nothing to hand back, and Unit
      // "charge after you parse" is the rule that keeps those there.
      if (exit.at < charge) continue;
      if (refundDominates(r.src, depths, exit.at)) continue;
      uncovered.push(`${r.name}:${exit.label}`);
    }
  }

  assert.deepEqual(
    uncovered.filter((key) => !CHARGED_ANYWAY.has(key)),
    [],
    "these refuse the request after counting it, and never hand the count back",
  );
  assert.deepEqual(
    [...CHARGED_ANYWAY.keys()].filter((key) => !uncovered.includes(key)),
    [],
    "an exemption names an exit that no longer exists or now refunds — delete it",
  );
});

test("a refund never runs before the charge it undoes", () => {
  const wrong = metered()
    .filter((r) => r.src.includes("refundRateLimit("))
    .filter((r) => at(r.src, "refundRateLimit(") < at(r.src, "enforceRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these refund on a path that was never charged");
});
