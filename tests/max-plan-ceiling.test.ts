/**
 * A finite allowance is not "zero limits".
 *
 * The Max card made that blanket promise in every language — "Zero limits,
 * every feature, first in line." — while the product stops audio recaps at
 * seven each month, and app/podcast/page.tsx disables the button on the eighth.
 * The recap bullet beside it only said the feature was exclusive, so a buyer
 * reading the strongest column had no ceiling to reconcile the summary with
 * until the product refused them. tests/pricing-truth.test.ts already holds
 * every numbered bullet to the plan tables; the summary sentence above them was
 * the one line in that column nothing read.
 *
 * The summary now names every finite allowance on the strongest plan, and names
 * nothing else. Both halves are the same rule: the sentence is derived from the
 * plan tables rather than written beside them. Derive the numbers, never the
 * examples — the rule follows a quota when it changes, follows a newly bounded
 * feature when one is added, and refuses a number the tables do not grant,
 * instead of preserving today's seven as a literal that can drift.
 *
 * It is pinned to `maxDesc` specifically, not to the column as a whole. A
 * ceiling buried in a bullet under a summary still claiming no limits is two
 * contradictory claims on one screen, which is the defect rather than a fix
 * for it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, type Locale } from "../lib/i18n/config";
import {
  PLAN_PACK_QUOTA,
  PLAN_PODCAST_QUOTA,
  PLAN_SOLVE_QUOTA,
} from "../lib/plan";
import en from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import si from "../lib/i18n/dictionaries/si";

/**
 * `Record<Locale, …>` on purpose: an eleventh locale added to `LOCALES` is a
 * compile error here rather than a summary nobody checks. The first test holds
 * the two lists to each other at runtime as well, because the shape asked for
 * is structural and a duplicated entry would satisfy the compiler with nine.
 */
const DICTIONARIES: Record<Locale, { landing: { pricing: { maxDesc: string } } }> = {
  en, es, fr, pt, de, hi, zh, ja, ko, si,
};

/** Everything the strongest plan is metered on, by the name it is sold under. */
const MAX_ALLOWANCES: Record<string, number> = {
  "study packs a month": PLAN_PACK_QUOTA.max,
  "photo problem solves a month": PLAN_SOLVE_QUOTA.max,
  "audio recaps a month": PLAN_PODCAST_QUOTA.max,
};

/**
 * The ones that stop. `Infinity` is what "unlimited" means in these tables, and
 * is the one case where the summary saying nothing about a quota is honest; a
 * positive integer is a number the buyer will meet.
 */
const bounded = Object.entries(MAX_ALLOWANCES).filter(
  ([, allowance]) => Number.isFinite(allowance) && allowance > 0,
);

/** `7` as a number in prose, not the `7` inside `17` or `70`. */
const says = (text: string, n: number) => new RegExp(`(?<!\\d)${n}(?!\\d)`).test(text);

const numbersIn = (text: string) =>
  [...text.matchAll(/(?<!\d)(\d+)(?!\d)/g)].map((m) => Number(m[1]));

const summaries = () =>
  Object.entries(DICTIONARIES).map(
    ([locale, dictionary]) => [locale, dictionary.landing.pricing.maxDesc] as const,
  );

test("this rule reads every locale, and has something bounded to say", () => {
  // Both halves of the vacuity check. A summary rule that quietly stops
  // covering Sinhala, or one whose list of finite allowances has emptied,
  // passes loudest at the moment it has stopped meaning anything.
  assert.deepEqual(
    Object.keys(DICTIONARIES).sort(),
    [...LOCALES].sort(),
    "a locale ships a pricing table this rule never opens",
  );
  assert.ok(
    bounded.length > 0,
    "no Max allowance is finite any more — if the plan genuinely became unlimited, " +
      "this file is the one to delete, along with the numbers in ten maxDesc strings",
  );
});

test("the strongest plan's summary states each finite allowance", () => {
  for (const [locale, summary] of summaries()) {
    for (const [feature, allowance] of bounded) {
      assert.ok(
        says(summary, allowance),
        `${locale} hides Max's ${allowance} ${feature} behind a blanket summary: ${summary}`,
      );
    }
  }
});

test("the strongest plan's summary states no number the tables do not grant", () => {
  // The converse, and the half that makes the first a derivation rather than a
  // spelling. A quota raised to eight leaves ten sentences still promising
  // seven, and a figure written into the copy that no table grants at all is a
  // claim with nothing behind it — the same defect pointing the other way.
  const granted = new Set(bounded.map(([, allowance]) => allowance));
  for (const [locale, summary] of summaries()) {
    assert.deepEqual(
      numbersIn(summary).filter((n) => !granted.has(n)),
      [],
      `${locale} quotes a figure no plan table grants: ${summary}`,
    );
  }
});
