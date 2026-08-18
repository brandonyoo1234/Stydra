/**
 * The fair-use clause covers the plans fair use is used on.
 *
 * Section 5 of the Terms scoped its fair-use paragraph to a class of plan:
 * "'Unlimited' plans are subject to reasonable fair-use limits". The limiter
 * does not agree. `fairUseCap` in lib/rate-limit.ts is
 * `perMonth × FAIR_USE_HEADROOM[plan]`, every route's `perMonth` is a finite
 * number, and free's headroom is 1 — so a free student's fair-use cap is the
 * free ceiling itself, and the very first monthly refusal they ever see is
 * worded "You've reached this month's fair-use limit for this feature."
 *
 * That is a limit the contract told them applies to somebody else. And section
 * 6, "Free Plan Limits", closes the loop the wrong way: it says free users are
 * subject to usage limits "as described in Section 5", pointing at a section
 * whose only account of a hidden monthly ceiling had just excluded them. Two
 * claims about one account, and the reader who goes looking finds the one that
 * says no such limit is theirs.
 *
 * It is not only free. The clause named a marketing word rather than a set of
 * plans, so it could not follow the table: raise pro's headroom, add a tier,
 * exempt one by giving it infinite headroom, and the paragraph says the same
 * thing it always said.
 *
 * So the rule, over the table rather than over the three plans we ship: a plan
 * is named by the clause exactly when a fair-use ceiling can refuse it — when
 * `FAIR_USE_HEADROOM` gives it a finite multiple. Checked over a generated
 * corpus of headroom tables so the wording is held for a set that is all
 * plans, some of them, one of them and none of them alike; plus the premise
 * that makes "finite headroom" mean "refusable" (every route ceiling is a
 * finite positive number), and the fact that the page renders the scope
 * instead of writing one down.
 */
import { strict as assert } from "node:assert";
import test from "node:test";
import {
  FAIR_USE_HEADROOM,
  FAIR_USE_SCOPE,
  PLANS,
  type Plan,
  fairUsePlans,
  namePlans,
  stateFairUse,
} from "../lib/plan";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Deterministic, so a failure is the same failure on the next run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

/** Every finite shape a headroom can take: none, and multiples either side of 1. */
const HEADROOMS = [0, 1, 2, 3, 5, 8, 20];

/** Display names, re-derived here so the test does not read them from the code it checks. */
const NAME: Record<Plan, string> = { free: "Free", pro: "Pro", max: "Max" };

/**
 * Who a headroom table leaves refusable, worked out independently of
 * `fairUsePlans`: a finite multiple of a finite ceiling is a finite ceiling.
 */
function refusable(headroom: Record<string, number>): Plan[] {
  return PLANS.filter((plan) => {
    const cap = 100 * headroom[plan];
    return Number.isFinite(cap);
  });
}

type Case = { headroom: Record<string, number>; covered: Plan[] };

function corpus(): Case[] {
  const rand = rng(20260818);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const out: Case[] = [];
  for (let i = 0; i < 600; i++) {
    const headroom: Record<string, number> = {};
    for (const plan of PLANS) {
      const r = rand();
      // Leave a plan out of the table entirely: an absent multiple makes the
      // cap NaN, and `month >= NaN` never refuses anyone. Or exempt it
      // outright. Both have to drop it from the clause, and both are made
      // common enough that scopes of every size turn up.
      if (r < 0.12) continue;
      headroom[plan] = r < 0.35 ? Infinity : pick(HEADROOMS);
    }
    out.push({ headroom, covered: refusable(headroom) });
  }
  return out;
}

const CASES = corpus();

// ── the corpus exercises the shapes ─────────────────────────────────────────

test("the corpus covers every size of scope", () => {
  const by = (n: (c: Case) => boolean) => CASES.filter(n).length;
  const all = by((c) => c.covered.length === PLANS.length);
  const none = by((c) => c.covered.length === 0);
  const one = by((c) => c.covered.length === 1);
  const some = by((c) => c.covered.length > 0 && c.covered.length < PLANS.length);
  assert.ok(all >= 90, `every plan covered: ${all}`);
  assert.ok(none >= 10, `no plan covered: ${none}`);
  assert.ok(one >= 60, `exactly one plan covered: ${one}`);
  assert.ok(some >= 250, `a proper subset covered: ${some}`);
});

test("the corpus exempts, absents and zeroes each plan", () => {
  for (const plan of PLANS) {
    const exempt = CASES.filter((c) => c.headroom[plan] === Infinity).length;
    const absent = CASES.filter((c) => !(plan in c.headroom)).length;
    const zero = CASES.filter((c) => c.headroom[plan] === 0).length;
    assert.ok(exempt >= 100, `${plan} exempted: ${exempt}`);
    assert.ok(absent >= 40, `${plan} absent from the table: ${absent}`);
    assert.ok(zero >= 30, `${plan} at zero headroom: ${zero}`);
  }
});

// ── the rule ────────────────────────────────────────────────────────────────

test("the clause names a plan exactly when a fair-use ceiling can refuse it", () => {
  for (const { headroom, covered } of CASES) {
    assert.deepEqual(
      [...fairUsePlans(headroom)],
      covered,
      `scope for ${JSON.stringify(headroom)}`
    );
  }
});

test("the sentence names every covered plan and no other", () => {
  for (const { headroom, covered } of CASES) {
    const said = stateFairUse(headroom);
    for (const plan of PLANS) {
      const named = new RegExp(`\\b${NAME[plan]}\\b`).test(said);
      assert.equal(
        named,
        covered.includes(plan),
        `${NAME[plan]} in "${said}" for ${JSON.stringify(headroom)}`
      );
    }
  }
});

test("a plan with no ceiling is never spoken for", () => {
  for (const { headroom } of CASES) {
    const said = stateFairUse(headroom);
    for (const plan of PLANS) {
      if (Number.isFinite(headroom[plan])) continue;
      assert.ok(
        !new RegExp(`\\b${NAME[plan]}\\b`).test(said),
        `${NAME[plan]} has no ceiling but "${said}" claims it does`
      );
    }
  }
});

test("the sentence reads as English after 'They apply to'", () => {
  for (const { headroom, covered } of CASES) {
    const said = stateFairUse(headroom);
    if (covered.length === 0) {
      assert.equal(said, "no plan", `empty scope: "${said}"`);
    } else if (covered.length === PLANS.length) {
      assert.ok(said.startsWith("every plan: "), `whole scope: "${said}"`);
    } else if (covered.length === 1) {
      assert.equal(said, `the ${NAME[covered[0]]} plan`, `single scope: "${said}"`);
    } else {
      assert.ok(said.startsWith("the ") && said.endsWith(" plans"), `partial scope: "${said}"`);
    }
    assert.ok(!/\band\b/.test(said) || covered.length > 1, `stray "and" in "${said}"`);
    assert.ok(!said.includes(",  ") && !/,$/.test(said), `punctuation in "${said}"`);
  }
});

test("a list of plans is joined, not concatenated", () => {
  assert.equal(namePlans([]), "");
  assert.equal(namePlans(["free"]), "Free");
  assert.equal(namePlans(["free", "pro"]), "Free and Pro");
  assert.equal(namePlans(["free", "pro", "max"]), "Free, Pro and Max");
  for (const { covered } of CASES) {
    const said = namePlans(covered);
    assert.equal(
      said.split(/,\s*|\s+and\s+/).filter(Boolean).length,
      covered.length,
      `"${said}" for ${covered.length} plans`
    );
  }
});

// ── the premise, and the page ───────────────────────────────────────────────

test("every route ceiling is finite, so finite headroom means refusable", () => {
  const code = withoutComments(src("lib/rate-limit.ts"));
  const at = code.indexOf("const LIMITS");
  assert.ok(at > 0, "no LIMITS table in lib/rate-limit.ts");
  const table = code.slice(at, code.indexOf("\n};", at));
  const caps = [...table.matchAll(/\b(?:perMonth|perMinute):\s*([A-Za-z0-9_.]+)/g)].map((m) => m[1]);
  assert.ok(caps.length >= 20, `route ceilings found: ${caps.length}`);
  for (const cap of caps) {
    const n = Number(cap);
    assert.ok(
      Number.isFinite(n) && n > 0,
      `a route ceiling of "${cap}" would put a plan out of fair use's reach`
    );
  }
  // The cap is that ceiling scaled by the plan's headroom, not a per-plan
  // exemption: if this stops being true, "finite headroom" stops meaning
  // "refusable" and the scope above is derived from the wrong table.
  assert.ok(
    /FAIR_USE_HEADROOM\[tier\]/.test(code),
    "fairUseCap no longer scales the route ceiling by the plan's headroom"
  );
});

test("the shipped clause covers free, because the free ceiling is the free cap", () => {
  assert.equal(FAIR_USE_HEADROOM.free, 1);
  assert.ok(
    [...fairUsePlans(FAIR_USE_HEADROOM)].includes("free"),
    "a free student is refused by a fair-use cap the clause does not name"
  );
  assert.equal(FAIR_USE_SCOPE, stateFairUse(FAIR_USE_HEADROOM));
  assert.ok(/\bFree\b/.test(FAIR_USE_SCOPE), `"${FAIR_USE_SCOPE}" does not name Free`);
});

test("the Terms render the scope rather than writing one down", () => {
  const page = withoutComments(src("app/terms/page.tsx"));
  const para = page.slice(page.indexOf("Fair use:"));
  const end = para.indexOf("</p>");
  assert.ok(end > 0, "no fair-use paragraph in the Terms");
  const clause = para.slice(0, end);

  assert.ok(clause.includes("{FAIR_USE_SCOPE}"), "the fair-use clause does not render the scope");
  for (const plan of PLANS) {
    assert.ok(
      !new RegExp(`\\b${NAME[plan]}\\b`).test(clause),
      `the fair-use clause types "${NAME[plan]}" instead of deriving it`
    );
  }
  // The word that used to do the scoping may still appear — the clause has to
  // say the unlimited plans are included — but never as the thing scoped to.
  assert.ok(
    !/(?:&ldquo;|")?[Uu]nlimited(?:&rdquo;|")?\s+plans\s+(?:are|is)\s+subject/.test(clause),
    "the fair-use clause still scopes itself to the plans sold as unlimited"
  );
});

test("section 6 defers to a section that describes free", () => {
  const page = withoutComments(src("app/terms/page.tsx"));
  const refs = [...page.matchAll(/as described in Section (\d+)/g)].map((m) => m[1]);
  assert.ok(refs.length > 0, "no cross-reference to check");
  for (const n of refs) {
    const at = page.indexOf(`title="${n}.`);
    assert.ok(at > 0, `Section ${n} is referenced but does not exist`);
    const next = page.indexOf('<Section title="', at + 1);
    const body = page.slice(at, next === -1 ? page.length : next);
    // The section a free student is sent to has to actually account for the
    // limits free is held to: the allowances, and the ceiling behind them.
    assert.ok(
      body.includes("PLAN_CONTRACT") && body.includes("{FAIR_USE_SCOPE}"),
      `Section ${n} is cited for a plan's limits but states neither the allowances nor the fair-use scope`
    );
  }
});
