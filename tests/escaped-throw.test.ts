/**
 * The failure exit nobody wrote: an exception, after the attempt was counted.
 *
 * tests/metering-order.test.ts holds every *written* refusal past the counter
 * to a refund — each `return`, per exit, with a refund that has to dominate it.
 * It cannot see the exit that isn't written down. An `await` that rejects in a
 * route handler is a return too: the platform answers 500 on the route's
 * behalf, nothing between the throw and the wire runs, and the `api_usage` row
 * `enforceRateLimit` wrote a few lines earlier stays written.
 *
 * Four routes had that gap — /api/chat, /api/quiz, /api/quiz-explain and
 * /api/deepdive — and the same line in each: `await response.json()` on a 200,
 * outside any `try`. lib/ai-error.ts already treats "a provider that returns a
 * truncated body during an incident" as a thing that happens; `aiUpstreamFailure`
 * says so in its own docblock and reads its body with `.catch()` because of it.
 * The failure path was defended and the success path was not. A content type
 * that says JSON over bytes that aren't is a SyntaxError out of `.json()`, and
 * what the student got was a bare 500 for a tutor turn, a quiz, an explanation
 * or a deep-dive article that never existed — with the turn deducted from a
 * monthly allowance they can run out of, and no way to tell it had been.
 *
 * The eight other metered routes already wrap everything past the counter and
 * refund from the `catch`. So the rule is not new; it was just unenforced on
 * the half of the routes that happened to be written the other way.
 *
 * Read structurally, over every route on disk, for the reason the metering file
 * gives for doing the same: the way this comes back is somebody adding a route
 * by copying the shape of one that's already here, and the shape is what this
 * reads.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { apiRoutes, block, closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

function routes(): { name: string; src: string }[] {
  return apiRoutes().map(([rel, source]) => ({
    name: rel.slice("app/api/".length, -"/route.ts".length),
    src: withoutComments(source),
  }));
}

const metered = () => routes().filter((r) => r.src.includes("enforceRateLimit("));

/**
 * The point past which an attempt has been counted.
 *
 * The same reading tests/metering-order.test.ts uses, and for the same reason:
 * the limiter's own 429 is the one refusal in the app that provably costs
 * nothing — `enforceRateLimit` refunds the row it counted a refusal with —
 * so the charge begins after that response has been handed back, not at the
 * call site.
 */
function chargedFrom(source: string): number {
  const call = source.indexOf("enforceRateLimit(");
  if (call < 0) return -1;
  const bind = /const\s+(\w+)\s*=\s*await\s+enforceRateLimit\s*\(/.exec(source);
  if (!bind) return call;
  const handed = new RegExp(String.raw`if\s*\(\s*${bind[1]}\s*\)\s*return\s+${bind[1]}\s*;`).exec(source);
  return handed ? handed.index + handed[0].length : call;
}

type Span = [number, number];

/**
 * Where a throw is caught, and where a throw is no longer anybody's to catch.
 *
 * `guarded` is the `{…}` of every `try` that has a `catch`. A `try/finally` is
 * deliberately not one: `finally` runs on the way past and then the exception
 * carries on to the platform, which is the whole failure this file is about.
 *
 * `handlers` is the body of every `catch` and every `finally`, and those are
 * excluded from the population rather than required to be guarded. Two reasons,
 * and the first is that there is no fixed point: a rule that says a handler must
 * sit inside a handler never terminates. The second is that a handler in these
 * routes is the response being built — `refundRateLimit`, `aiUpstreamFailure`,
 * `NextResponse.json` — and the first two are documented not to throw, which
 * the guards below check rather than take on trust.
 */
function spans(source: string): { guarded: Span[]; handlers: Span[] } {
  const guarded: Span[] = [];
  const handlers: Span[] = [];
  for (const m of source.matchAll(/\btry\s*\{/g)) {
    const open = source.indexOf("{", m.index);
    const end = open + block(source, open).length;
    let at = end;
    let caught = false;
    for (;;) {
      const rest = source.slice(at);
      const head = /^\s*(catch\s*(?:\([^)]*\))?|finally)\s*\{/.exec(rest);
      if (!head) break;
      if (head[1].startsWith("catch")) caught = true;
      const hOpen = at + rest.indexOf("{", head.index + head[1].length);
      const hEnd = hOpen + block(source, hOpen).length;
      handlers.push([hOpen, hEnd]);
      at = hEnd;
    }
    if (caught) guarded.push([open, end]);
  }
  return { guarded, handlers };
}

const inside = (list: Span[], at: number) => list.some(([s, e]) => at > s && at < e);

/**
 * Everything after `from` that can throw, as its position and how it reads.
 *
 * Every `await`, because in an async handler a rejected promise is the throw:
 * each one here is a network read, a database write or a body parse. Plus
 * `JSON.parse`, which is the one synchronous call in these routes that throws
 * as part of its contract rather than by accident — and `parseModelJson`,
 * which stands in for it on a model's text and throws where it would.
 *
 * `await refundRateLimit(` and `await voidRateLimit(` are the exclusion, and
 * they are the handback itself — requiring the handback to be guarded in order
 * to guard the handback is the circle this rule would otherwise close. It is
 * sound because both functions swallow their own failures, which is asserted
 * below rather than assumed.
 *
 * PREMISE WIDENED (w51): this used to excuse the refund alone, and the one
 * route that hands back outside every try, /api/extract-youtube, used to
 * refund there. It voids now — a failed import that reached a provider stays
 * on the burst meter (tests/youtube-failed-import-is-still-counted.test.ts) —
 * so the same exclusion has to cover the other handback, on the same terms.
 */
const HANDBACK = /^await\s+(?:refund|void)RateLimit\s*\(/;

function throwSites(source: string, from: number): { at: number; reads: string }[] {
  const { handlers } = spans(source);
  const out: { at: number; reads: string }[] = [];
  for (const m of source.matchAll(/\bawait\s+|\b(?:JSON\.parse|parseModelJson)\s*\(/g)) {
    const at = m.index;
    if (at < from) continue;
    if (inside(handlers, at)) continue;
    if (HANDBACK.test(source.slice(at))) continue;
    out.push({ at, reads: source.slice(at, source.indexOf("(", at) + 1).replace(/\s+/g, " ") });
  }
  return out;
}

/** The sites of `throwSites` that no `catch` stands between and the platform. */
function unguarded(source: string, from: number): { at: number; reads: string }[] {
  const { guarded } = spans(source);
  return throwSites(source, from).filter(({ at }) => !inside(guarded, at));
}

test("there are metered routes to check", () => {
  // Guards the whole file. A rename that made routes() return nothing, or made
  // none of them look metered, would otherwise turn every assertion below into
  // a vacuous pass — which is the shape a broken scanner takes here, since the
  // thing being asserted is that a list is empty.
  assert.ok(metered().length >= 10, `only found ${metered().length} metered routes`);
});

test("every metered route has something past the counter that could throw", () => {
  // The converse guard, and the one that matters more. This file reports a
  // clean bill of health by finding nothing, so a population that has quietly
  // become empty is indistinguishable from a tree that holds. Each of these
  // routes calls a model or reads a file after it counts the attempt; not one
  // of them should have an empty list here.
  const empty = metered()
    .filter((r) => throwSites(r.src, chargedFrom(r.src)).length === 0)
    .map((r) => r.name);
  assert.deepEqual(empty, [], "the scan found nothing that can throw in these — it has gone blind");

  const total = metered().reduce((n, r) => n + throwSites(r.src, chargedFrom(r.src)).length, 0);
  assert.ok(total >= 25, `only ${total} throwable sites across the metered routes`);
});

test("the charge is read from past the limiter's own refusal", () => {
  // Measuring from the `enforceRateLimit(` call site instead would put the
  // limiter's own 429 — the one refusal that provably costs nothing — inside
  // the charged region of all thirteen routes.
  const shape = `const limited = await enforceRateLimit(req, user.id, "x");\nif (limited) return limited;\nMARK`;
  assert.equal(chargedFrom(shape) <= shape.indexOf("MARK"), true);
  assert.equal(chargedFrom(shape) > shape.indexOf("enforceRateLimit("), true);
  assert.equal(chargedFrom("nothing here"), -1);
});

test("the scan knows a catch from a finally, and a body from a handler", () => {
  // This rule is one loop away from being a rule about nothing, and nothing in
  // the tree would show it: every route passes either way once they all hold.
  // So the detector is asked the questions whose answers differ.
  const ask = (source: string) => unguarded(source, 0).map((s) => s.reads);

  assert.deepEqual(ask("try { await f(); } catch { g(); }"), [], "inside a try that catches");
  assert.deepEqual(
    ask("try { await f(); } finally { g(); }"),
    ["await f("],
    "finally runs and then the throw carries on — that is not caught",
  );
  assert.deepEqual(ask("try { g(); } catch { h(); }\nawait f();"), ["await f("], "after the try closed");
  assert.deepEqual(ask("try { g(); } catch { await f(); }"), [], "a handler is not the guarded body");
  assert.deepEqual(ask("try { try { await f(); } catch { h(); } } catch { i(); }"), [], "nested");
  assert.deepEqual(ask("await f();"), ["await f("], "no try at all");
  assert.deepEqual(ask("JSON.parse(x);"), ["JSON.parse("], "a parse throws by contract");
  assert.deepEqual(ask("try { JSON.parse(x); } catch { h(); }"), []);
  assert.deepEqual(ask("await refundRateLimit(id, 'x');"), [], "the refund is the exclusion");
  assert.deepEqual(ask("await voidRateLimit(id, 'x');"), [], "and so is the other handback");
  assert.deepEqual(ask("await voidRateLimitLater(id);"), ["await voidRateLimitLater("], "by name, not by prefix");
  assert.deepEqual(
    ask("try { g(); } catch (e) { h(e); }\nawait f();"),
    ["await f("],
    "a catch with a binding is still a catch",
  );
});

test("the handbacks the scan excuses are ones that cannot throw", () => {
  // The exclusion above is only sound while this holds. If somebody takes the
  // try out of refundRateLimit, a failed refund starts throwing out of the very
  // catch block that was handing the attempt back — and this rule would be
  // waving it through. The same for voidRateLimit, whose rename used to sit
  // outside any try: supabase-js answers `{ error }` rather than throwing, and
  // "usually" is all that is worth on a line a route runs with nothing around
  // it.
  const limiter = withoutComments(src("lib/rate-limit.ts"));
  for (const name of ["refundRateLimit", "voidRateLimit"]) {
    const decl = new RegExp(String.raw`export\s+async\s+function\s+${name}\s*\(`).exec(limiter);
    assert.ok(decl, `${name} is not declared where this rule expects it`);
    const body = block(limiter, limiter.indexOf("{", closeParen(limiter, decl.index + decl[0].length - 1)));
    assert.ok(body.includes("api_usage"), `that is not ${name}'s body`);
    assert.deepEqual(
      unguarded(body, 0).map((s) => s.reads),
      [],
      `${name} can throw now, so excusing it from this rule is no longer sound`,
    );
  }
});

test("the exclusion is still load-bearing", () => {
  // Written down so it gets deleted rather than kept out of habit. Today
  // /api/extract-youtube hands the attempt back on its own fall-through — a
  // void when a provider was asked, a refund when none was — outside every try
  // it wrote; the day no route does that, this exclusion is dead weight hiding
  // a rule nobody is testing.
  const sites = metered().filter((r) =>
    [...r.src.matchAll(/await\s+(?:refund|void)RateLimit\s*\(/g)].some(
      (m) => m.index > chargedFrom(r.src) && !inside(spans(r.src).guarded, m.index) && !inside(spans(r.src).handlers, m.index),
    ),
  );
  assert.ok(sites.length >= 1, "no route hands back outside a try any more — drop the exclusion");
});

test("no exception leaves a route that has already counted the attempt", () => {
  // The whole point. A throw past this line is answered by the platform, not by
  // the route: no `code` for the browser to translate, and — the part the
  // student pays for — no `refundRateLimit`, so the attempt stays spent on a
  // request that produced nothing. Catching it is what turns the throw into an
  // exit tests/metering-order.test.ts can then hold to a refund.
  const escapes = metered().flatMap((r) =>
    unguarded(r.src, chargedFrom(r.src)).map((s) => `${r.name}: ${s.reads}`),
  );
  assert.deepEqual(escapes, [], "these can throw after counting the attempt, and nothing hands it back");
});
