/**
 * There is no free trial, and no screen says otherwise.
 *
 * Both paid tiers used to be sold on a free week. The pricing card carried a
 * "7-day free trial" badge in ten languages, the button said "Start free
 * trial", the FAQ promised a full study week before any charge, and
 * lib/subscription.ts counted `on_trial` among the statuses entitled to the
 * paid tier. On 2026-08-24 the owner removed the trial from both paid plans in
 * Lemon Squeezy, which made every one of those sentences a promise the
 * checkout no longer keeps — the worst kind of copy drift, because it reads as
 * a bait at the exact moment a student decides whether to pay.
 *
 * The number always lived in one place — `TRIAL_DAYS` in lib/plan.ts, which
 * the Terms derive their billing clause from and the pricing card used to
 * derive its badge from — so the removal is three zeros there. What this file
 * holds is the rest of the story: with the table all zeros, the badge
 * machinery (the `proTrial`/`maxTrial` counted sentences in ten dictionaries
 * and the `t()` calls that filled them) was taken out rather than left
 * dangling, and no sentence a user can read still names a trial.
 *
 * The first test pins the table itself. That is deliberate: if the trial ever
 * comes back, this file fails first, and its job then is to demand the badge
 * machinery be rebuilt — the counted sentence with a `{count}` hole in every
 * locale, the card reading `trialDays(TRIAL_DAYS, plan)`, and
 * tests/trial-contract.test.ts holding card, Terms and webhook to one number
 * (its per-plan checks are still generative and pick the work back up the
 * moment a plan is sold a trial). Raising the number without rebuilding the
 * badge would ship Terms that state a trial above a card that says nothing.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";

import { PLANS, TRIAL_DAYS, trialDays } from "../lib/plan";
import { LOCALES, loadDictionary, getDictionary, type Locale } from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Node = { [k: string]: string | Node };

/** Every leaf of a dictionary, as a dotted key and the sentence at it. */
function leaves(node: Node, prefix = "", out: [string, string][] = []): [string, string][] {
  for (const [k, v] of Object.entries(node)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.push([key, v]);
    else leaves(v, key, out);
  }
  return out;
}

const DICTS = new Map<Locale, [string, string][]>();

before(async () => {
  await Promise.all(LOCALES.map((locale) => loadDictionary(locale)));
  for (const locale of LOCALES) DICTS.set(locale, leaves(getDictionary(locale) as unknown as Node));
});

test("no plan is sold on a trial", () => {
  // The premise of everything below, pinned so that reintroducing a trial
  // fails here first — read the file comment before raising a number.
  for (const plan of PLANS) {
    assert.equal(trialDays(TRIAL_DAYS, plan), 0, `${plan} is sold a trial the app no longer renders`);
  }
});

test("no locale has a sentence under a key naming a trial", () => {
  // The key is English in all ten files even where the sentence is not, which
  // is what makes this checkable across scripts: a key naming a trial is a
  // sentence about the trial, whatever language it is written in. The /try
  // demo's keys say "try", not "trial", so the anonymous demo — which is real
  // and free — is not caught by this.
  const named: string[] = [];
  for (const locale of LOCALES) {
    for (const [key, sentence] of DICTS.get(locale)!) {
      if (/trial/i.test(key)) named.push(`${locale} ${key}: "${sentence}"`);
    }
  }
  assert.deepEqual(named, []);
});

test("the rule would have caught the keys that used to be there", () => {
  // The discrimination: the predicate above has to fire on the badge keys the
  // ten dictionaries actually held before the purge, or "no key names a
  // trial" is a statement about a regex that never matches anything.
  for (const key of ["landing.pricing.proTrial.one", "landing.pricing.proTrial.other",
    "landing.pricing.maxTrial.one", "landing.pricing.maxTrial.other"]) {
    assert.ok(/trial/i.test(key), `would have passed: "${key}"`);
  }
});

test("the pricing card makes no trial claim", () => {
  // The card used to build a badge from TRIAL_DAYS. With the table all zeros
  // that expression could only ever answer null, so it is gone rather than
  // dormant — a dangling `t("landing.pricing.proTrial")` would be a call to a
  // sentence no dictionary has, invisible until someone raises the table.
  const page = withoutComments(src("app/landing-page.tsx"));
  assert.ok(!/trial/i.test(page), "app/landing-page.tsx says something about a trial again");
});

test("nothing in this repo knows what the checkout will honour", () => {
  // The authoritative statement of the trial is the Lemon Squeezy variant,
  // and it is not readable from here. TRIAL_DAYS still has to be kept in step
  // with the dashboard by hand — which is three numbers, not twenty-one
  // sentences.
  const checkout = withoutComments(src("lib/checkout.ts"));
  assert.ok(!/trial/i.test(checkout), "the checkout URL now says something about a trial");
});
