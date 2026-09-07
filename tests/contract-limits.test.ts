/**
 * The contract states what the tables allow — every plan, every allowance.
 *
 * Section 5 of the Terms lists the plans, and it listed them as prose typed
 * into the page: "3 packs/month, 10 cards per pack", "40 problem solves/month",
 * "podcast generation (7/month)". Four figures, correct on the day they were
 * written, unreachable from `lib/plan.ts` ever after. The two tests that
 * already hold plan numbers to those tables both look somewhere else —
 * tests/plan-quota.test.ts reads code that *compares* a count to a number, and
 * tests/pricing-truth.test.ts reads the *dictionaries* — so a number sitting in
 * a page's JSX as plain English was the one shape neither of them could see.
 *
 * One of the four had already drifted, in the direction that costs the person
 * who paid: Max's row said "all Pro features", Pro's row said 40 problem solves
 * a month, and `PLAN_SOLVE_QUOTA.max` is `Infinity`. The pricing table sells
 * Max on unlimited photo solves; the document that table's buyer is legally
 * held to capped them at Pro's forty. Two claims about one purchase, and the
 * one a lawyer would read was the wrong one.
 *
 * So the rule, and not the four sentences. `PLAN_LIMITS` pairs each per-plan
 * allowance table with the words for it, `PLAN_CONTRACT` renders a row per
 * plan, and this file checks three things that together make that a derivation
 * rather than a tidier copy:
 *
 *  1. What a row says about one allowance is what that table grants that plan,
 *     resolved the way `quotaFor` resolves it — including for a tier the table
 *     has never heard of. Checked over a generated corpus of tables, not over
 *     the four we happen to ship, so the words are held to a finite cap, a zero
 *     and an unlimited alike.
 *  2. Every per-plan allowance table `lib/plan.ts` exports is stated by some
 *     row. A metered limit added tomorrow and not added to `PLAN_LIMITS` is one
 *     the contract is silent about, and silence in a contract is not a small
 *     thing.
 *  3. The page states nothing of its own. A `features="…"` back in the JSX is
 *     the defect exactly as it was.
 *
 * `FAIR_USE_HEADROOM` is deliberately not in scope: it is a hidden ceiling, no
 * screen may read it, and section 5's fair-use paragraph is what covers it in
 * words rather than figures.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import * as plan from "../lib/plan";
import { PLANS, PLAN_CONTRACT, PLAN_LIMITS, stateLimit, type PlanLimit } from "../lib/plan";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TERMS = "app/terms/page.tsx";

/** The strongest plan listed — what `quotaFor` falls back to. `PLANS` is ordered. */
const STRONGEST = PLANS[PLANS.length - 1];

/**
 * What a table grants a plan, worked out here rather than asked of `quotaFor`.
 *
 * The point of the file is that two things agree; asking the same function both
 * times would only prove it agrees with itself.
 */
function granted(quotas: Record<string, number>, name: string): number {
  if (Object.hasOwn(quotas, name)) return quotas[name];
  if (Object.hasOwn(quotas, STRONGEST)) return quotas[STRONGEST];
  return Infinity;
}

/** `40` as a number in prose, not the `40` inside `140` or `400`. */
const numbersIn = (text: string) =>
  [...text.matchAll(/(?<!\d)(\d+)(?!\d)/g)].map((m) => Number(m[1]));

/**
 * The sentence an allowance has to produce, stated as three requirements on
 * the text rather than as "whichever branch the code took".
 */
function checkSentence(said: string, allowed: number, where: string) {
  const unlimited = /unlimited/i.test(said);
  const nothing = /^no\b/i.test(said);
  const figures = numbersIn(said);

  if (!isFinite(allowed)) {
    assert.ok(unlimited, `${where}: an uncapped allowance read as "${said}"`);
    assert.deepEqual(figures, [], `${where}: an uncapped allowance quoted a figure: ${said}`);
    return;
  }
  assert.equal(unlimited, false, `${where}: ${allowed} read as unlimited: ${said}`);
  if (allowed === 0) {
    // "0 audio recaps a month" reads as a spent allowance to somebody who has
    // never had one — the sentence lib/plan.ts's quotaFor docblock is about.
    assert.ok(nothing, `${where}: no allowance at all read as "${said}"`);
    assert.deepEqual(figures, [], `${where}: an absent allowance quoted a figure: ${said}`);
    return;
  }
  assert.equal(nothing, false, `${where}: ${allowed} read as nothing: ${said}`);
  assert.deepEqual(figures, [allowed], `${where}: ${allowed} was stated as "${said}"`);
}

// ── the corpus ──────────────────────────────────────────────────────────────

/** Deterministic, so a failure is the same failure on the next run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

/** Tiers the tables have never heard of, plus the plans they have. */
const NAMES = [...PLANS, "team", "ultra", "lifetime", "student", "plus"];

/** Every shape an allowance can take: a cap, none at all, and no ceiling. */
const VALUES = [0, 1, 2, 3, 5, 7, 10, 12, 25, 40, 99, 128, Infinity];

type Case = { limit: PlanLimit; name: string; allowed: number };

/**
 * Random tables, wearing the words the app actually ships.
 *
 * The quotas are generated — a table is a set of numbers and there is no reason
 * to only ever test today's four — but the sentences are the real ones, because
 * a template that drops its number or adds one to it is the failure this is
 * looking for, and a made-up template would not have it.
 */
function corpus(): Case[] {
  const next = rng(20260818);
  const out: Case[] = [];
  for (let i = 0; i < 600; i++) {
    const quotas: Record<string, number> = {};
    for (const p of PLANS) {
      if (next() < 0.75) quotas[p] = VALUES[Math.floor(next() * VALUES.length)];
    }
    const limit = { ...PLAN_LIMITS[i % PLAN_LIMITS.length], quotas };
    const name = NAMES[Math.floor(next() * NAMES.length)];
    out.push({ limit, name, allowed: granted(quotas, name) });
  }
  return out;
}

const CASES = corpus();

test("the corpus reaches every shape an allowance has", () => {
  // Without this the three branches below could all be the same branch, and the
  // whole file would pass by never asking the interesting question.
  const capped = CASES.filter((c) => isFinite(c.allowed) && c.allowed > 0);
  const absent = CASES.filter((c) => c.allowed === 0);
  const uncapped = CASES.filter((c) => !isFinite(c.allowed));
  assert.ok(capped.length >= 100, `only ${capped.length} finite allowances`);
  assert.ok(absent.length >= 20, `only ${absent.length} zero allowances`);
  assert.ok(uncapped.length >= 60, `only ${uncapped.length} unlimited allowances`);

  // The fallback is the half that is easy to leave untested: a tier sold before
  // this build knows about it is exactly the case `quotaFor` exists for.
  const unlisted = CASES.filter((c) => !Object.hasOwn(c.limit.quotas, c.name));
  assert.ok(unlisted.length >= 100, `only ${unlisted.length} tiers the table never listed`);
  const fellBack = unlisted.filter((c) => Object.hasOwn(c.limit.quotas, STRONGEST));
  assert.ok(fellBack.length >= 40, `only ${fellBack.length} fell back to the strongest plan`);
  const emptyHanded = unlisted.filter((c) => !Object.hasOwn(c.limit.quotas, STRONGEST));
  assert.ok(emptyHanded.length >= 20, `only ${emptyHanded.length} had nothing to fall back to`);

  // And every allowance the app meters is exercised, not just the first.
  for (const limit of PLAN_LIMITS) {
    const mine = CASES.filter((c) => c.limit.none === limit.none);
    assert.ok(mine.length >= 100, `${limit.none}: only ${mine.length} cases`);
  }
  const distinct = new Set(CASES.map((c) => c.limit.none));
  assert.equal(distinct.size, PLAN_LIMITS.length, "the corpus wore one set of words");
});

test("an allowance is stated as the table grants it, on any tier", () => {
  for (const { limit, name, allowed } of CASES) {
    checkSentence(stateLimit(limit, name), allowed, `${limit.none} on "${name}"`);
  }
});

test("what one plan is told does not depend on another plan's row", () => {
  // The mistake a loop makes: every row rendered from one plan's numbers. Two
  // plans with different allowances of the same thing must not read alike.
  for (const { limit } of CASES.slice(0, 200)) {
    for (const a of PLANS) {
      for (const b of PLANS) {
        if (granted(limit.quotas, a) === granted(limit.quotas, b)) continue;
        assert.notEqual(
          stateLimit(limit, a),
          stateLimit(limit, b),
          `${a} and ${b} are allowed different amounts and told the same thing`,
        );
      }
    }
  }
});

// ── the rows the Terms render ───────────────────────────────────────────────

test("the contract has a row for every plan, in order", () => {
  assert.deepEqual(
    PLAN_CONTRACT.map((row) => row.plan),
    [...PLANS],
    "a plan the app sells has no row in the Terms, or a row it does not sell",
  );
  for (const row of PLAN_CONTRACT) {
    assert.ok(row.name.trim().length > 0, `${row.plan} has no name`);
    assert.ok(/\d/.test(row.price), `${row.plan} has no price: ${row.price}`);
  }
});

test("every row states every allowance, as its own plan's table grants it", () => {
  for (const row of PLAN_CONTRACT) {
    const stated = row.features.split(", ");
    for (const limit of PLAN_LIMITS) {
      const allowed = granted(limit.quotas, row.plan);
      const sentence = stated.find((s) => s.includes(limit.none.replace(/^no /, "")));
      assert.ok(
        sentence,
        `the ${row.name} row says nothing about "${limit.none}": ${row.features}`,
      );
      checkSentence(sentence, allowed, `the ${row.name} row`);
    }
  }
});

test("no row quotes a figure that plan's tables do not grant", () => {
  // The converse, and the half the drift was: "all Pro features" put Pro's 40
  // solves on a plan whose table grants unlimited. A figure in the contract
  // that no table behind it grants is a term with nothing enforcing it.
  for (const row of PLAN_CONTRACT) {
    const allowed = new Set(
      PLAN_LIMITS.map((limit) => granted(limit.quotas, row.plan)).filter(
        (n) => isFinite(n) && n > 0,
      ),
    );
    assert.deepEqual(
      numbersIn(row.features).filter((n) => !allowed.has(n)),
      [],
      `the ${row.name} row quotes a figure no table grants it: ${row.features}`,
    );
  }
});

// ── nothing is stated twice ─────────────────────────────────────────────────

/**
 * Every per-plan allowance table `lib/plan.ts` exports, read out of its own
 * source so a new one counts the day it is written.
 *
 * Found by shape — a `PLAN_`-prefixed export holding one number per plan —
 * rather than by a list of four names, because the table added next year is
 * exactly the one nobody remembers to add to a list. `FAIR_USE_HEADROOM` is
 * outside the prefix on purpose: it is multiples, not allowances, and it is a
 * hidden ceiling that section 5 covers in words.
 */
function allowanceTables(): [string, Record<string, number>][] {
  const code = withoutComments(src("lib/plan.ts"));
  const names = [...code.matchAll(/export const (PLAN_[A-Z0-9_]*)\b/g)].map((m) => m[1]);
  const out: [string, Record<string, number>][] = [];
  for (const name of names) {
    const value = (plan as unknown as Record<string, unknown>)[name];
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    const entries = Object.entries(value);
    if (entries.length === 0) continue;
    const allowances = entries.every(
      ([k, v]) => typeof v === "number" && (PLANS as readonly string[]).includes(k),
    );
    if (!allowances) continue;
    out.push([name, value as Record<string, number>]);
  }
  return out;
}

test("the table scan finds the tables, and only tables", () => {
  const found = allowanceTables().map(([name]) => name).sort();
  assert.deepEqual(
    found,
    ["PLAN_CARDS", "PLAN_CHAT_QUOTA", "PLAN_PACK_QUOTA", "PLAN_PODCAST_QUOTA", "PLAN_SOLVE_QUOTA"],
    "a per-plan allowance table appeared or vanished in lib/plan.ts",
  );
});

test("every allowance the app meters is one the contract states", () => {
  const missing = allowanceTables()
    .filter(([, table]) => !PLAN_LIMITS.some((limit) => limit.quotas === table))
    .map(([name]) => name);
  assert.deepEqual(missing, [], "a metered limit the Terms say nothing about");

  const invented = PLAN_LIMITS.filter(
    (limit) => !allowanceTables().some(([, table]) => table === limit.quotas),
  ).map((limit) => limit.none);
  assert.deepEqual(invented, [], "the contract states an allowance no table grants");
});

// ── the page states nothing of its own ──────────────────────────────────────

test("the Terms render the rows instead of writing them down", () => {
  const page = withoutComments(src(TERMS));
  assert.ok(page.includes("Subscriptions and Payments"), "section 5 is gone");
  assert.match(page, /import \{[^}]*\bPLAN_CONTRACT\b[^}]*\} from "@\/lib\/plan"/);
  assert.ok(page.includes("PLAN_CONTRACT.map("), "the plan rows are not rendered from the table");
  assert.deepEqual(
    [...page.matchAll(/(?<![\w-])(?:features|price|name)=\s*"[^"]*"/g)].map((m) => m[0]),
    [],
    "a plan's terms typed into the page, where no table can correct them",
  );
});
