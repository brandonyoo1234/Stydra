/**
 * A monthly cap is told to the student before they spend, not after.
 *
 * Three routes count against a monthly allowance — packs, audio recaps, photo
 * solves — and each of them refuses with a 403 and a price. That refusal is the
 * right answer to the request and the wrong first mention of the limit: by the
 * time it arrives the student has already done the work. /upload learned this in
 * #214 and grew a meter. /solve and /podcast copied it. /notes, which is the one
 * screen where the material is a lecture that happened once and cannot be
 * pasted again, was still finding out from the 403.
 *
 * So the rule, and it is a rule about every screen rather than about those four:
 * a screen that presses a metered route reads that route's allowance and draws
 * it, before the press.
 *
 * Nothing here is a hand-written list of screens. The routes come out of
 * lib/rate-limit.ts by finding the exported `enforce…Quota` helpers and reading
 * the route name and quota table out of the `enforcePlanQuota` call inside each
 * one; the API paths come from which handler calls which helper; the screens
 * come from which sources name those paths in a call. A new metered route, or a
 * second screen pressing an existing one, arrives here on its own — which is the
 * only version of this guard that would have caught /notes, since a list written
 * the day /upload got its meter would have listed /upload.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, sources, apiRoutes, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** A route whose spend is counted against a monthly quota, as the server sees it. */
type Metered = {
  /** The `enforce…Quota` export in lib/rate-limit.ts. */
  helper: string;
  /** The `api_usage.route` value it counts, e.g. "generate". */
  route: string;
  /** The quota table it measures against, e.g. "PLAN_PACK_QUOTA". */
  table: string;
};

/**
 * Every monthly quota the server enforces, read out of the helper that enforces
 * it.
 *
 * `enforcePlanQuota` is the one that counts a month; `enforceRateLimit` is the
 * fair-use window and `enforcePlanFeature` is a yes/no on the plan, and neither
 * is a number a meter could draw. So the helpers are found by the call they
 * make rather than by their names.
 */
function meteredRoutes(): Metered[] {
  const s = withoutComments(src("lib/rate-limit.ts"));
  const out: Metered[] = [];
  for (const m of s.matchAll(/export async function (enforce\w+Quota)\s*\(/g)) {
    const inner = s.indexOf("enforcePlanQuota(", m.index);
    if (inner === -1) continue;
    const open = inner + "enforcePlanQuota".length;
    const args = s.slice(open, closeParen(s, open));
    // req, userId, "<route>", <QUOTA_TABLE>, describe… — the two middle
    // arguments are the whole contract between the server and a meter.
    const parts = args.match(/"([a-z]+)"\s*,\s*(PLAN_[A-Z_]+)\s*,/);
    if (parts) out.push({ helper: m[1], route: parts[1], table: parts[2] });
  }
  return out;
}

/** `app/api/generate/route.ts` → `/api/generate`. */
const pathOf = (rel: string) => `/${rel.slice("app/".length, -"/route.ts".length)}`;

/** Which handler file answers each metered route, by the helper it calls. */
function handlersFor(quota: Metered): string[] {
  return apiRoutes()
    .filter(([, s]) => new RegExp(`\\b${quota.helper}\\(`).test(withoutComments(s)))
    .map(([rel]) => rel);
}

/**
 * Which of our own files press `path` — a call whose first argument is that
 * path, whatever the call is named. `fetchWithDeadline` today, `readApi` and a
 * bare `fetch` in other corners of the tree, and none of those names is the
 * thing worth pinning.
 */
function callersOf(path: string): string[] {
  // Comments first, or every docblock in lib/ that mentions /api/generate in
  // prose reads as a screen that presses it and has no meter.
  const call = new RegExp(`\\(\\s*"${path}"`);
  return sources()
    .filter(([rel]) => !rel.startsWith("app/api/"))
    .filter(([, s]) => call.test(withoutComments(s)))
    .map(([rel]) => rel);
}

test("the monthly quotas are the ones this file thinks they are", () => {
  const quotas = meteredRoutes();
  // A walker that finds nothing passes every loop below it in silence. The
  // count is the canary: a fourth metered route is meant to fail here once,
  // loudly, rather than be skipped forever.
  assert.deepEqual(
    quotas.map((q) => `${q.helper}:${q.route}:${q.table}`).sort(),
    [
      "enforceGenerateQuota:generate:PLAN_PACK_QUOTA",
      "enforcePodcastQuota:podcast:PLAN_PODCAST_QUOTA",
      "enforceSolveQuota:solve:PLAN_SOLVE_QUOTA",
    ],
    "a monthly quota was added, removed or renamed — check the screens that spend it draw it",
  );
});

test("every metered route has a handler that enforces it", () => {
  for (const quota of meteredRoutes()) {
    const handlers = handlersFor(quota);
    assert.ok(
      handlers.length > 0,
      `${quota.helper} is exported and nothing calls it — the ${quota.route} quota isn't enforced anywhere`,
    );
  }
});

/** Every screen that presses a metered route, as `screen → the routes it presses`. */
function spendingScreens(): Map<string, Metered[]> {
  const out = new Map<string, Metered[]>();
  for (const quota of meteredRoutes()) {
    for (const handler of handlersFor(quota)) {
      for (const rel of callersOf(pathOf(handler))) {
        out.set(rel, [...(out.get(rel) ?? []), quota]);
      }
    }
  }
  return out;
}

test("every metered route is pressed by a screen this guard can find", () => {
  for (const quota of meteredRoutes()) {
    for (const handler of handlersFor(quota)) {
      const path = pathOf(handler);
      assert.ok(
        callersOf(path).length > 0,
        `nothing in the app presses ${path} — this guard has stopped looking`,
      );
    }
  }
});

test("every screen that spends a metered route counts that route, and only that route", () => {
  for (const [rel, quotas] of spendingScreens()) {
    const s = withoutComments(src(rel));
    // The route name as the server counts it. readAllowance on three screens,
    // countThisMonth directly on /podcast, which needs the same read's error
    // for its own load-failed banner — either way the string has to be the
    // server's, because a meter counting a different bucket is a wrong number
    // wearing a right one's face.
    const counted = [...s.matchAll(/(?:readAllowance|countThisMonth)\([^)]*"([a-z]+)"/g)].map((m) => m[1]);
    // Set equality in both directions, and the second one is not pedantry: a
    // screen with two of these reads can name the right bucket in one of them
    // and something else in the other, and the meter a student sees is then a
    // real number about a quota they aren't spending.
    assert.deepEqual(
      [...new Set(counted)].sort(),
      quotas.map((q) => q.route).sort(),
      `${rel} spends ${quotas.map((q) => q.route).join(", ")} and counts ${counted.join(", ") || "nothing"}`,
    );
    for (const quota of quotas) {
      // And against the server's own ceiling, not a literal beside it. Imports
      // don't count as naming it: a screen can keep the import, measure against
      // a copy of the numbers, and read as compliant.
      const body = s.replace(/^import[\s\S]*?;$/gm, "");
      assert.ok(
        body.includes(quota.table),
        `${rel} draws a ${quota.route} meter against something other than ${quota.table}`,
      );
    }
  }
});

test("every screen that spends a metered route draws it before the press", () => {
  for (const [rel, quotas] of spendingScreens()) {
    assert.match(
      withoutComments(src(rel)),
      /<UsageMeter\b/,
      `${rel} knows what's left of the ${quotas.map((q) => q.route).join("/")} quota and doesn't say so until the 403`,
    );
  }
});

/**
 * The state each `<UsageMeter used={…}>` on a screen reads, and the setter that
 * moves it, taken from the `useState` line that declares the pair.
 *
 * `used={usage.used}` on three screens and `used={podcastsUsed}` on the fourth,
 * so the state is the head of the expression and the setter is whatever its
 * declaration named — not `set` + the capitalised state, which is a convention
 * rather than a rule.
 */
function meterState(rel: string): { state: string; setter: string; declared: string }[] {
  const s = withoutComments(src(rel));
  return [...s.matchAll(/<UsageMeter\b[^>]*\bused=\{([A-Za-z][\w.]*)\}/g)].map((m) => {
    const state = m[1].split(".")[0];
    const decl = s.match(new RegExp(`\\[${state}, (set[A-Z]\\w*)\\] = useState(<[^>]*>)?\\([^)]*\\)`));
    assert.ok(decl, `${rel}: ${state} is drawn as a meter and isn't state — this walk has drifted`);
    return { state, setter: decl[1], declared: decl[0] };
  });
}

test("the meter is drawn from a read that may have failed, never from a guess", () => {
  // The number is optional state on every one of these screens, because all
  // three ways of not having it — unknown plan, unlimited plan, count that
  // didn't come back — mean draw nothing. A meter initialised to 0 is the
  // reassuring reading of a failed read, and the one that costs a student the
  // work they were about to do. See lib/usage-month.ts.
  for (const rel of spendingScreens().keys()) {
    const meters = meterState(rel);
    assert.ok(meters.length > 0, `${rel}: no meter found to check — the attribute walk has drifted`);
    for (const { state, declared } of meters) {
      assert.match(
        declared,
        /useState<[^>]*(?:\| null|null \|)[^>]*>\(null\)/,
        `${rel}: ${state} starts at a number, so a failed count draws as a real one`,
      );
    }
  }
});

test("a spend moves the meter it was drawn beside", () => {
  // The route counts the request the moment it accepts it, so from that instant
  // the number on screen is one behind — and it stays behind until the screen
  // is loaded again, which on /notes is a lecture later. /upload, /solve and
  // /podcast each learned this; /notes was given the meter without it, and read
  // "1 of 3" through a second pack and a third.
  //
  // Functional updater, not `set({ used: usage.used + 1 })`: this fires after
  // an await, and the `usage` captured in that closure is the render's, not the
  // one the press-time re-read just wrote. Either shape of one counts —
  // `spendOne` from lib/usage-month.ts handed straight to the setter, which is
  // a functional updater by reference and is what the three Allowance screens
  // do, or the inline arrow /podcast still needs because its meter is a bare
  // number rather than an allowance. That `spendOne` moves the meter up by
  // exactly one is held over the function itself in
  // tests/meter-refunded.test.ts, rather than over three copies of its body.
  for (const [rel, quotas] of spendingScreens()) {
    const s = withoutComments(src(rel));
    for (const { state, setter } of meterState(rel)) {
      const bump = new RegExp(`${setter}\\(\\s*(?:spendOne\\s*\\)|\\(\\w+\\)\\s*=>[^;]*\\+ 1)`);
      assert.match(s, bump, `${rel}: nothing moves ${state} when a ${quotas.map((q) => q.route).join("/")} is spent`);
      // And after the request, not at mount: a screen that incremented on load
      // would draw a number the server disagrees with from the first paint.
      const press = s.search(new RegExp(`\\(\\s*"${pathOf(handlersFor(quotas[0])[0])}"`));
      const moved = s.search(bump);
      // Both found, or the comparison below is two -1s agreeing about nothing.
      assert.ok(press >= 0 && moved >= 0, `${rel}: the press or the bump moved out of this walk's sight`);
      assert.ok(press < moved, `${rel}: ${state} moves before the request that would justify it`);
    }
  }
});
