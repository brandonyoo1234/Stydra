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
 * Reading the imported name rather than the module is the difference between a
 * route that calls a spending helper and one that imports a cheap function out
 * of the same file — lib/reminders.ts exports both kinds, and did so back when
 * the subject line was a model call and the unsubscribe check next to it was
 * arithmetic.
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
  // Two, not three: `buildSubject` was the third until the reminder cron
  // stopped paying for its subject lines, and both of these are the photo path
  // — the one place a lib still reaches the model on a route's behalf.
  for (const n of ["transcribeImage", "transcribeScannedPdf"]) {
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
    // Metered per browser instead of per account — the two routes with no
    // account behind them. tests/route-auth.test.ts holds them to that, and
    // names the credential each one uses instead.
    "try",
    // The demo's photo path (added 2026-09-07). `claimDemoRead` charges the
    // day's global ceiling and the hour on the address, and deliberately not
    // the lifetime pack — reading the photo must not spend the demo the photo
    // is for.
    "try/photo",
    // The AI health check (added 2026-09-25). There's no account to count
    // against, and the caller can't choose anything. A probe is two one-token
    // calls with a fixed input, shared for 60 seconds on each instance and
    // cached by the CDN, so a stranger can't push it past about one probe a
    // minute. tests/route-auth.test.ts holds the route to reading nothing from
    // the request.
    "health/ai",
    // `cron/reminders` was the third, back when it paid for a subject line per
    // student per night. It buys nothing now — the subjects come out of the
    // dictionaries — so the exemption went with the spend rather than sitting
    // here excusing whatever lands in that file next.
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
 * Is a handback guaranteed to have run by the time control reaches `at`?
 *
 * Not "is there a handback earlier in the file" — that is the question the older
 * test asks, and a route can answer yes to it with a single refund in its
 * `catch` while an `if` twenty lines up returns 400 having charged for nothing.
 * The question is whether some handback *dominates* this return: written earlier,
 * and in a block that is still open at the return. If the depth never drops
 * below the handback's own between the two, its block never closed, so the only
 * way to be standing here is to have gone through it.
 *
 * PREMISE WIDENED: this used to look for `refundRateLimit(` alone. There are two
 * ways to stop charging a student for a failure now, and the one this test is
 * about — the count comes off their plan's quota — is done by both. A refund
 * deletes the api_usage row, which also gives back the per-minute burst cap and
 * the monthly fair-use ceiling, and is therefore only honest where nothing was
 * spent. `voidRateLimit` renames the row instead: off the student's quota,
 * still on the ceilings, which is what a failure that burned 8000 tokens of
 * Sonnet on caller-supplied source material actually costs. Reading only the
 * first of those would report the second as charging for nothing.
 */
function refundDominates(src: string, depths: number[], at: number): boolean {
  for (const m of src.matchAll(/(?:refund|void)RateLimit\(/g)) {
    const from = m.index;
    if (from >= at) continue;
    let lowest = depths[from];
    for (let i = from; i <= at; i++) if (depths[i] < lowest) lowest = depths[i];
    if (lowest >= depths[from]) return true;
  }
  return false;
}

/**
 * Every helper that answers "here is the refusal, or null if it's fine".
 *
 * Derived from the return type rather than listed, because the list is the
 * thing that goes stale: `checkText`, `checkCards`, `checkExtracted` and five
 * `enforce…` gates all have this shape today, they live in two different lib
 * modules, and the next one will be written by copying one of them.
 *
 * This matters to the scan below for a reason that isn't obvious. A route that
 * refuses through one of these writes `if (bad) return bad;` — no `status:`, no
 * `code:`, nothing the text scan for a literal `NextResponse.json` can see. The
 * refusal is real and it is 4xx; it was just built one file away.
 */
function refusalHelpers(): Set<string> {
  const names = new Set<string>();
  for (const [rel, raw] of sources()) {
    if (!rel.startsWith("lib/")) continue;
    const src = withoutComments(raw);
    for (const m of src.matchAll(/function\s+(\w+)\s*\(/g)) {
      // closeParen lands just past the `)`, so what follows is the annotation.
      const after = src.slice(closeParen(src, m.index + m[0].length - 1));
      if (/^\s*:\s*(?:Promise\s*<\s*)?(?:Next)?Response\s*\|\s*null/.test(after)) names.add(m[1]);
    }
  }
  return names;
}

const REFUSERS = refusalHelpers();

/**
 * Where a refusal one of those helpers built is handed back, and which helper
 * built it — found by the name the route bound it to, so the label is the gate's
 * own name rather than a variable called `bad` or `oversize`.
 *
 * Every spelling, because the tree already has two of them —
 * `if (tooMuch) return tooMuch;` in extract-doc and
 * `return tooMuch ?? NextResponse.json({ text });` in extract-pdf, which is the
 * same `checkExtracted` refusal written as a fallback — and the third is one
 * keystroke from either. A gate that grows a second statement becomes
 * `if (bad) { log(); return bad; }`, and a scan that only knows the one-line
 * form stops seeing it at exactly the moment somebody adds a refund to it.
 */
function helperExits(src: string): { at: number; label: string }[] {
  const out: { at: number; label: string }[] = [];
  const boundBefore = (name: string, before: number): string | null => {
    const bind = [...src.matchAll(new RegExp(String.raw`const\s+${name}\s*=\s*(?:await\s+)?(\w+)\s*\(`, "g"))]
      .filter((b) => b.index < before)
      .pop();
    return bind && REFUSERS.has(bind[1]) ? bind[1] : null;
  };
  for (const m of src.matchAll(/if\s*\(\s*(\w+)\s*\)\s*return\s+(\w+)\s*;/g)) {
    if (m[1] !== m[2]) continue;
    const fn = boundBefore(m[1], m.index);
    if (fn) out.push({ at: m.index, label: fn });
  }
  for (const m of src.matchAll(/if\s*\(\s*(\w+)\s*\)\s*\{/g)) {
    const brace = src.indexOf("{", m.index);
    const body = block(src, brace);
    const handed = new RegExp(String.raw`return\s+${m[1]}\s*;`).exec(body);
    if (!handed) continue;
    const fn = boundBefore(m[1], m.index);
    // The `return`, not the `if`. The reason a gate grows a block in the first
    // place is usually a `refundRateLimit` on the line above the return, and
    // anchoring the exit at the `if` puts that refund *after* it — so a route
    // that does exactly the right thing would be reported as doing nothing.
    if (fn) out.push({ at: brace + handed.index, label: fn });
  }
  for (const m of src.matchAll(/return\s+(\w+)\s*\?\?/g)) {
    const fn = boundBefore(m[1], m.index);
    if (fn) out.push({ at: m.index, label: fn });
  }
  return out;
}

/**
 * The point past which an attempt has been counted.
 *
 * Not the `enforceRateLimit(` call site, which is what every other rule in this
 * file means by "the charge" and is right for them: they ask what has to happen
 * *before* the limiter is consulted. This asks the opposite question, and the
 * limiter's own 429 is the one refusal in the app that provably costs nothing —
 * enforceRateLimit gives back the row it counted the refused request with
 * before it answers. Measuring from the call site would file
 * that 429 as a counted attempt nobody handed back, which is backwards, and
 * would put an unearned entry in every one of the thirteen metered routes.
 */
function chargedFrom(src: string): number {
  const call = src.indexOf("enforceRateLimit(");
  if (call < 0) return -1;
  const bind = /const\s+(\w+)\s*=\s*await\s+enforceRateLimit\s*\(/.exec(src);
  if (!bind) return call;
  const handed = new RegExp(String.raw`if\s*\(\s*${bind[1]}\s*\)\s*return\s+${bind[1]}\s*;`).exec(src);
  return handed ? handed.index + handed[0].length : call;
}

/**
 * Every way a route hands back a failure, as its position and the name a reader
 * would know it by — the `code` the screen translates, the helper's name for the
 * three that get their code from lib/api-response.ts, and the gate's name for a
 * refusal that was built in lib/ and returned through a variable.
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
  exits.push(...helperExits(src));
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
  // The second handback, asked the same questions — a scan that reads only the
  // word "refund" answers false to the first of these and the rule goes quiet
  // about every exit that voids.
  assert.equal(ask("if (bad) { voidRateLimit(); RETURN }"), true, "a void is a handback too");
  assert.equal(ask("if (a) { voidRateLimit(); } RETURN"), false, "the void's block closed first");
  assert.equal(ask("if (bad) { voidTheThing(); RETURN }"), false, "not just any word starting with void");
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
    ["extract-doc:checkExtracted", "you can't measure extracted text before extracting it, and extracting is the cost"],
  ]);

  const uncovered: string[] = [];
  for (const r of metered()) {
    const charge = chargedFrom(r.src);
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

test("the scan sees a refusal that was built one file away", () => {
  // The floor for the two rules above and below, and the reason both were blind:
  // eight of the refusals in the metered routes are spelled `if (bad) return
  // bad;`, and not one of them contains a status, a code, or the word
  // NextResponse. A scan that reads route text for a literal misses every gate
  // in the app.
  for (const n of ["enforceRateLimit", "enforcePlanFeature", "checkText", "checkCards", "checkExtracted"]) {
    assert.ok(REFUSERS.has(n), `${n} answers a refusal or null and the walk didn't find it`);
  }
  const gates = metered().flatMap((r) => helperExits(r.src));
  assert.ok(gates.length >= 25, `only ${gates.length} helper-built refusals across the metered routes`);

  // And the shapes, including the ones that must not match. A binding whose
  // right-hand side isn't one of these helpers is an ordinary early return —
  // `if (!user) return unauthorized;` is not a gate being consulted.
  const ask = (src: string) => helperExits(src).map((e) => e.label);
  assert.deepEqual(ask("const bad = checkText(x); if (bad) return bad;"), ["checkText"]);
  assert.deepEqual(ask("const g = await enforcePlanFeature(r, u, 'tutor'); if (g) return g;"), ["enforcePlanFeature"]);
  assert.deepEqual(ask("const t = checkExtracted(x); return t ?? NextResponse.json({ x });"), ["checkExtracted"]);
  assert.deepEqual(ask("const bad = checkText(x); if (bad) { log(x); return bad; }"), ["checkText"]);
  assert.deepEqual(ask("const bad = checkText(x); if (bad) { log(x); }"), [], "a block that doesn't return it");
  assert.deepEqual(ask("const bad = somethingElse(x); if (bad) return bad;"), []);
  assert.deepEqual(ask("if (bad) return bad;"), [], "no binding at all");
  assert.deepEqual(ask("const bad = checkText(x); if (bad) return other;"), [], "returns something else");
  assert.deepEqual(ask("if (bad) return bad;\nconst bad = checkText(x);"), [], "bound after the return");
});

test("no gate is consulted after the counter has moved", () => {
  // Distinct from the rule above, which would accept a plan gate moved below the
  // limiter as long as somebody remembered to refund on the way out. The refund
  // makes the arithmetic right and the request wrong: a free account asking for
  // a Pro feature should be told no before we spend a database round-trip
  // counting it, and the 403 it gets should never have been an attempt at all.
  //
  // Everything here is derived — the gates from their return type, the position
  // from the route — so a gate written tomorrow is in this population without
  // anyone adding it, and the rule is about all of them rather than the three
  // that happen to be plan gates today.
  const LATE = new Map<string, string>([
    ["extract-doc:checkExtracted", "the text it measures doesn't exist until the parse it's guarding has run"],
  ]);

  const late: string[] = [];
  for (const r of metered()) {
    const call = at(r.src, "enforceRateLimit(");
    for (const gate of helperExits(r.src)) {
      // The limiter is the counter, not a gate in front of it.
      if (gate.label === "enforceRateLimit") continue;
      if (gate.at < call) continue;
      late.push(`${r.name}:${gate.label}`);
    }
  }

  assert.deepEqual(
    late.filter((key) => !LATE.has(key)),
    [],
    "these refuse the request after counting it, when they could have refused it first",
  );
  assert.deepEqual(
    [...LATE.keys()].filter((key) => !late.includes(key)),
    [],
    "an exemption names a gate that no longer runs late — delete it",
  );
});

test("a refund never runs before the charge it undoes", () => {
  const wrong = metered()
    .filter((r) => r.src.includes("refundRateLimit("))
    .filter((r) => at(r.src, "refundRateLimit(") < at(r.src, "enforceRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these refund on a path that was never charged");
});

test("a void never runs before the charge it undoes either", () => {
  // The same rule for the other handback. `voidRateLimit` looks for the newest
  // api_usage row on this route and renames it; run before `enforceRateLimit`
  // it finds the *previous* request's row and takes that student's earlier,
  // delivered pack off their quota instead of this one.
  const wrong = metered()
    .filter((r) => r.src.includes("voidRateLimit("))
    .filter((r) => at(r.src, "voidRateLimit(") < at(r.src, "enforceRateLimit("))
    .map((r) => r.name);
  assert.deepEqual(wrong, [], "these void a row that this request never wrote");
});
