/**
 * The contract states the trial the checkout sells — today, none.
 *
 * Both paid tiers used to be sold on a free week. The pricing table carried a
 * "7-day free trial" badge under Pro and Max, the button beneath each one said
 * "Start free trial", and the FAQ promised "you can run a full study week
 * before you pay anything" — in all ten languages. The trial was real in the
 * code too: lib/subscription.ts counted `on_trial` among the statuses entitled
 * to the paid tier, so a student inside one was holding a plan they had not
 * been charged for. Since 2026-08-24 `TRIAL_DAYS` is all zeros, and every
 * check in this file is written over the table rather than the week, so it
 * holds the no-trial state now and the trial state again if one returns.
 *
 * The Terms did not contain the word. Section 5 said "Subscriptions are billed
 * monthly on a recurring basis starting from the date of purchase" — which is
 * the one sentence in the document about when money is taken, and it described
 * a product we do not sell. A student comparing the button with the contract
 * it sends them to found the contract saying the charge lands on the day they
 * click. That is the most consequential claim the app makes, stated on the
 * screen that governs it, and wrong in the direction that reads as a bait.
 *
 * Nothing related the two. The badge was a translated sentence in ten
 * dictionaries, the entitlement was a status string in the webhook, and the
 * contract was prose — three homes for one promise and no way for any of them
 * to notice the others had changed.
 *
 * So `TRIAL_DAYS` is the home, and the rule is checked over generated
 * trial tables rather than over the two tiers we happen to sell today: a plan's
 * row states a trial exactly when the table sells it one and quotes exactly
 * that many days; the billing clause names every plan sold a trial, every
 * distinct length, and falls back to "from the date of purchase" only when
 * nothing is sold one. Then the three homes are held to each other — every
 * locale's badge quotes the table's number, and a plan sold a trial requires
 * the webhook to treat `on_trial` as entitled, because a trial we sell and do
 * not honour is worse than one we never offered.
 */
import { strict as assert } from "node:assert";
import test from "node:test";
import { readdirSync } from "node:fs";
import {
  BILLING_TERMS,
  PLANS,
  PLAN_CONTRACT,
  TRIAL_DAYS,
  type Plan,
  stateBilling,
  stateTrial,
  trialDays,
} from "../lib/plan";
import { LOCALES, loadDictionary, translate, type Locale } from "../lib/i18n";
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

/** Display names, re-derived so the test does not read them from the code it checks. */
const NAME: Record<Plan, string> = { free: "Free", pro: "Pro", max: "Max" };

/** Every shape a trial length can take, including the ones that are not one. */
const DAYS = [0, 1, 3, 7, 14, 30, 90, -7, Infinity, Number.NaN];

/** Figures a sentence quotes, ignoring any inside a word. */
const numbersIn = (text: string): number[] =>
  [...text.matchAll(/(?<!\d)(\d+)(?!\d)/g)].map((m) => Number(m[1]));

/** Whether a table sells a plan a trial, worked out independently of `trialDays`. */
function sold(trials: Record<string, number>, plan: Plan): boolean {
  const d = trials[plan];
  return typeof d === "number" && d > 0 && d !== Infinity && !Number.isNaN(d);
}

type Case = { trials: Record<string, number>; sold: Plan[] };

function corpus(): Case[] {
  const rand = rng(20260818);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const out: Case[] = [];
  for (let i = 0; i < 600; i++) {
    const trials: Record<string, number> = {};
    for (const plan of PLANS) {
      // Leave a plan out entirely sometimes: a table that has never heard of a
      // tier must not have the contract invent a free week for it.
      if (rand() < 0.15) continue;
      trials[plan] = pick(DAYS);
    }
    out.push({ trials, sold: PLANS.filter((p) => sold(trials, p)) });
  }
  return out;
}

const CASES = corpus();

// ── the corpus exercises the shapes ─────────────────────────────────────────

test("the corpus covers every size of trial offer", () => {
  const by = (n: (c: Case) => boolean) => CASES.filter(n).length;
  const all = by((c) => c.sold.length === PLANS.length);
  const none = by((c) => c.sold.length === 0);
  const one = by((c) => c.sold.length === 1);
  const mixed = by((c) => new Set(c.sold.map((p) => c.trials[p])).size > 1);
  assert.ok(all >= 20, `every plan on a trial: ${all}`);
  assert.ok(none >= 30, `no plan on a trial: ${none}`);
  assert.ok(one >= 100, `exactly one plan on a trial: ${one}`);
  assert.ok(mixed >= 100, `two different trial lengths: ${mixed}`);
});

test("the corpus offers each plan a trial, and each way of not offering one", () => {
  for (const plan of PLANS) {
    const yes = CASES.filter((c) => sold(c.trials, plan)).length;
    const zero = CASES.filter((c) => c.trials[plan] === 0).length;
    const absent = CASES.filter((c) => !(plan in c.trials)).length;
    const silly = CASES.filter(
      (c) => c.trials[plan] === Infinity || Number.isNaN(c.trials[plan]) || c.trials[plan] === -7
    ).length;
    assert.ok(yes >= 200, `${plan} sold a trial: ${yes}`);
    assert.ok(zero >= 30, `${plan} at zero days: ${zero}`);
    assert.ok(absent >= 50, `${plan} absent from the table: ${absent}`);
    assert.ok(silly >= 80, `${plan} at an unusable length: ${silly}`);
  }
});

// ── the rule ────────────────────────────────────────────────────────────────

test("a row states a trial exactly when the table sells the plan one", () => {
  for (const { trials, sold: on } of CASES) {
    for (const plan of PLANS) {
      const said = stateTrial(trials, plan);
      assert.equal(
        said !== "",
        on.includes(plan),
        `"${said}" for ${plan} at ${String(trials[plan])}`
      );
    }
  }
});

test("a row quotes the trial it was sold and no other figure", () => {
  for (const { trials, sold: on } of CASES) {
    for (const plan of on) {
      const said = stateTrial(trials, plan);
      assert.deepEqual(numbersIn(said), [trials[plan]], `"${said}" for ${plan}`);
      assert.ok(/free trial/.test(said), `"${said}" does not call it a free trial`);
    }
  }
});

test("a plan not sold a trial is promised nothing", () => {
  for (const { trials } of CASES) {
    for (const plan of PLANS) {
      if (sold(trials, plan)) continue;
      assert.equal(
        stateTrial(trials, plan),
        "",
        `${plan} at ${String(trials[plan])} was promised a trial`
      );
    }
  }
});

test("an unusable length is not a trial", () => {
  for (const plan of PLANS) {
    for (const d of [0, -7, Infinity, Number.NaN]) {
      assert.equal(trialDays({ [plan]: d }, plan), 0, `${plan} at ${String(d)}`);
      assert.equal(stateTrial({ [plan]: d }, plan), "", `${plan} at ${String(d)}`);
    }
    assert.equal(trialDays({}, plan), 0, `${plan} absent`);
  }
});

test("the billing clause names every plan on a trial and no other", () => {
  for (const { trials, sold: on } of CASES) {
    const said = stateBilling(trials);
    for (const plan of PLANS) {
      assert.equal(
        new RegExp(`\\b${NAME[plan]}\\b`).test(said),
        on.includes(plan),
        `${NAME[plan]} in "${said}"`
      );
    }
  }
});

test("the billing clause quotes every distinct trial length and invents none", () => {
  for (const { trials, sold: on } of CASES) {
    const said = stateBilling(trials);
    const want = [...new Set(on.map((p) => trials[p]))].sort((a, b) => a - b);
    assert.deepEqual([...new Set(numbersIn(said))].sort((a, b) => a - b), want, `"${said}"`);
  }
});

test("with nothing on a trial the clause says the charge lands on purchase", () => {
  for (const { trials, sold: on } of CASES) {
    const said = stateBilling(trials);
    if (on.length > 0) {
      assert.ok(/not charged during a trial/.test(said), `"${said}" never says the trial is free`);
      assert.ok(/end of the trial/.test(said), `"${said}" never says when the charge lands`);
      continue;
    }
    assert.ok(/from the date of purchase/.test(said), `"${said}"`);
    assert.ok(!/trial/.test(said), `"${said}" promises a trial nothing sells`);
    assert.deepEqual(numbersIn(said), [], `"${said}" quotes a figure`);
  }
});

test("the clause agrees with its plans on number", () => {
  for (const { trials, sold: on } of CASES) {
    const said = stateBilling(trials);
    if (on.length === 0) continue;
    for (const days of new Set(on.map((p) => trials[p]))) {
      const many = on.filter((p) => trials[p] === days).length > 1;
      assert.ok(
        new RegExp(`\\b${many ? "start" : "starts"} with a ${days}-day free trial`).test(said),
        `"${said}" disagrees with itself on ${days} days`
      );
    }
  }
});

// ── the three homes are held to each other ──────────────────────────────────

test("every row of the shipped contract states its own trial", () => {
  assert.deepEqual(
    PLAN_CONTRACT.map((row) => row.plan),
    [...PLANS],
    "the contract lost a plan"
  );
  for (const row of PLAN_CONTRACT) {
    assert.equal(
      row.trial,
      stateTrial(TRIAL_DAYS, row.plan),
      `${row.plan}'s row does not state the table's trial`
    );
  }
  assert.equal(BILLING_TERMS, stateBilling(TRIAL_DAYS), "the billing clause is frozen");
  assert.equal(TRIAL_DAYS.free, 0, "the free plan is not a trial — it does not expire");
});

test("the contract derives each row's trial rather than typing one", () => {
  const code = withoutComments(src("lib/plan.ts"));
  const at = code.indexOf("export const PLAN_CONTRACT");
  assert.ok(at > 0, "no PLAN_CONTRACT in lib/plan.ts");
  const rows = code.slice(code.indexOf("PLANS.map", at), code.indexOf("}));", at));
  assert.ok(
    /trial:\s*stateTrial\(TRIAL_DAYS,\s*plan\)/.test(rows),
    "a row's trial is not read from the trial table"
  );
  // A row that happens to agree with the table today and cannot follow it
  // tomorrow is the defect this unit exists to remove, and it is invisible to
  // any check that only compares the two values.
  assert.deepEqual(numbersIn(rows), [], `a row of the contract types a figure: "${rows}"`);
  for (const plan of PLANS) {
    assert.ok(
      !new RegExp(`"[^"]*\\b${NAME[plan]}\\b[^"]*"`).test(rows),
      `a row of the contract decides on "${NAME[plan]}" by name`
    );
  }
});

test("every locale's trial badge quotes the table's number", async () => {
  // Checked in the rendering, not in the file. The badge used to be twenty
  // translated literals with the number written into each — sentences that
  // could not follow this table, only be held to it from here — and it is now
  // a counted sentence with a hole, filled where the pricing card is built.
  // So what this reads is what a reader of each language sees under the price
  // at the length the table actually sells, which is the claim that was ever
  // worth making.
  const locales = readdirSync("lib/i18n/dictionaries").filter((f) => f.endsWith(".ts"));
  assert.equal(locales.length, 10, `dictionaries found: ${locales.length}`);
  await Promise.all(LOCALES.map((locale) => loadDictionary(locale)));
  let checked = 0;
  for (const file of locales) {
    const dict = withoutComments(src(`lib/i18n/dictionaries/${file}`));
    for (const plan of PLANS) {
      const key = `${plan}Trial`;
      const declared = new RegExp(`\\b${key}:`).test(dict);
      const days = trialDays(TRIAL_DAYS, plan);
      if (days === 0) {
        assert.ok(!declared, `${file} sells ${plan} a trial the table does not`);
        continue;
      }
      assert.ok(declared, `${file} has no ${key} for a plan sold a ${days}-day trial`);
      const said = translate(file.slice(0, -3) as Locale, `landing.pricing.${key}`, { count: days });
      assert.deepEqual(
        numbersIn(said),
        [days],
        `${file} ${key} reads "${said}" for a ${days}-day trial`
      );
      checked++;
    }
  }
  // One badge per locale per plan sold a trial — zero today, since no plan is
  // sold one, in which case the loop's work was proving no file declares a
  // badge the table does not back.
  const sold = PLANS.filter((plan) => trialDays(TRIAL_DAYS, plan) > 0).length;
  assert.equal(checked, sold * LOCALES.length, `badges checked: ${checked}`);
});

test("a trial we sell is a trial the webhook honours", () => {
  const hook = withoutComments(src("lib/subscription.ts"));
  const anySold = PLANS.some((plan) => trialDays(TRIAL_DAYS, plan) > 0);
  const live = hook.match(/const LIVE = \[([^\]]*)\]/);
  assert.ok(live, "lib/subscription.ts no longer lists the entitled statuses");
  const entitled = [...live[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(
    entitled.includes("on_trial"),
    anySold,
    anySold
      ? "a plan is sold on a free trial that the webhook does not grant the plan for"
      : "the webhook grants a trial no plan is sold on"
  );
});

test("the Terms render the trial and the billing clause rather than typing them", () => {
  const page = withoutComments(src("app/terms/page.tsx"));
  assert.ok(page.includes("trial={row.trial}"), "the plan rows do not state their trial");
  assert.ok(page.includes("{BILLING_TERMS}"), "the billing clause is not rendered from the table");

  const at = page.indexOf("Billing:");
  assert.ok(at > 0, "no billing clause in the Terms");
  const clause = page.slice(at, page.indexOf("</p>", at));
  assert.deepEqual(numbersIn(clause), [], `the billing clause types a figure: "${clause}"`);
  assert.ok(
    !/date of purchase/.test(clause),
    "the billing clause still writes down when the charge lands"
  );
});
