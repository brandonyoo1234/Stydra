/**
 * The price, and the seventy-three places it was written down.
 *
 * Every other number a student is held to had been given a home: the quotas in
 * PLAN_PACK_QUOTA and friends, the cards in PLAN_CARDS, the free week in
 * TRIAL_DAYS. The one number they are *charged* had none. It was two English
 * literals in the pricing table on app/landing-page.tsx, one derived line in
 * the Terms, and seventy strings across the ten dictionaries — the conversion
 * nudge, and the upgrade buttons on /settings, /profile and every UpgradeWall.
 *
 * Nothing related them, and one guard that should have was unable to: the
 * shape-based check in tests/plan-quota.test.ts, whose whole job is to find a
 * second table of per-plan numbers, matched `^\d+$` on the values. A price is
 * the only per-plan number in the app that is not a whole one, so it was the
 * only per-plan table that check could not see. It reads a decimal now.
 *
 * What that left on screen: the pricing card said "$7.99" in all ten
 * languages, because a literal in a component is not something a translation
 * can reach. A German reader read "$7.99" on the card and "7,99 $" on the
 * upgrade button one click later; a Portuguese reader read "$7.99" and then
 * "US$ 7,99". Both are the same amount and neither page could say so.
 *
 * The rule below is the one that makes the fix hold. Notation is the
 * translator's — "$7.99", "7,99 $", "US$ 7,99" are all correct in the language
 * that wrote them, and Intl's own currency format matches none of the three in
 * half these locales, so it is not the authority here. The *amount* is not the
 * translator's. So: every price any string states must be PRICE_USD's, for the
 * plan that string names, written with the decimal mark that locale writes
 * numbers with. Change 7.99 in lib/plan.ts and ten dictionaries fail by name.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PLANS, PRICE_USD, PRICE_YEARLY_USD, PLAN_CONTRACT, listPriceUsd, statePrice,
  yearlyPerMonthUsd, yearlySavingsPercent, type Plan,
} from "../lib/plan";
import { DISCOUNT_CODE, DISCOUNT_PERCENT } from "../lib/checkout";
import { launchPriceLabel, priceLabel } from "../lib/launch-price";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { formatNumber } from "../lib/i18n/format";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import de from "../lib/i18n/dictionaries/de";
import en from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

type Node = { [key: string]: unknown };

const DICTS: Record<Locale, Node> = {
  de: de as Node, en: en as Node, es: es as Node, fr: fr as Node, hi: hi as Node,
  ja: ja as Node, ko: ko as Node, pt: pt as Node, si: si as Node, zh: zh as Node,
};

/**
 * The plan's own word, taken from the contract rather than typed again here.
 *
 * PLAN_NAME is deliberately unexported — `PLAN_`-prefixed exports are read by
 * tests/contract-limits.test.ts as the list of allowances §5 must state a row
 * for, and a table of words is not an allowance. PLAN_CONTRACT carries the same
 * names out, one per plan, which is the door that already exists.
 */
const nameOf = (plan: Plan): string => {
  const row = PLAN_CONTRACT.find((r) => r.plan === plan);
  assert.ok(row, `no contract row for ${plan}`);
  return row.name;
};

/**
 * How this locale writes the fractional part. Asked of Intl rather than listed,
 * because a list of which languages use a comma is the same kind of hand-typed
 * table this file exists to delete.
 */
function decimalMark(locale: Locale): string {
  const mark = formatNumber(locale, 1.5).replace(/[\d٠-٩०-९]/gu, "");
  assert.ok(mark === "." || mark === ",", `${locale} writes 1.5 as ${formatNumber(locale, 1.5)}`);
  return mark;
}

/** A dollar amount anywhere in a sentence, in any of the notations we ship. */
const PRICE_TOKEN = /(?:US\$|\$)\s?(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s?(?:US\$|\$)/g;

/** Every (path, string) leaf in a dictionary. */
function leaves(node: Node, path = ""): [string, string][] {
  const out: [string, string][] = [];
  for (const [key, value] of Object.entries(node)) {
    const here = path ? `${path}.${key}` : key;
    if (typeof value === "string") out.push([here, value]);
    else if (value && typeof value === "object") out.push(...leaves(value as Node, here));
  }
  return out;
}

/**
 * Which plan a price is a price *for*.
 *
 * Named in the sentence in every locale — plan names aren't translated — except
 * on the pricing card, whose value is the bare amount and whose key says which
 * column it sits in. Matched on the key's own camel-case word so `profile`
 * cannot be read as `pro`: that substring is why this asks for `Pro` with a
 * capital and no lowercase letter after it, rather than lowercasing everything.
 */
function plansMeant(key: string, text: string): Plan[] {
  const leaf = key.slice(key.lastIndexOf(".") + 1);
  return PLANS.filter((plan) => {
    const word = nameOf(plan);
    const inText = new RegExp(`(?<![A-Za-z])${word}(?![a-z])`).test(text);
    // No lookbehind on the key: `upgradePro` runs the word straight on from a
    // lowercase letter, which is exactly what a camel-case word does. The
    // capital carries the boundary — `profile` holds "pro" and never "Pro".
    const inKey = new RegExp(`${word}(?![a-z])`).test(leaf);
    return inText || inKey;
  });
}

/**
 * What is wrong with the prices in one string, if anything.
 *
 * Returned rather than asserted so the seeded corpus below can feed it strings
 * that are meant to fail, and check that they do.
 */
function priceProblems(locale: Locale, key: string, text: string): string[] {
  const mark = decimalMark(locale);
  const wrong: string[] = [];
  for (const hit of text.matchAll(PRICE_TOKEN)) {
    const written = hit[1] ?? hit[2];
    const foreign = written.includes(mark === "." ? "," : ".");
    if (foreign) {
      wrong.push(`${locale} ${key} writes ${written} — this locale writes 1.5 as ${formatNumber(locale, 1.5)}`);
      continue;
    }
    const amount = Number(written.replace(mark, "."));
    const meant = plansMeant(key, text);
    const expected = meant.length === 1 ? [PRICE_USD[meant[0]]] : PLANS.map((p) => PRICE_USD[p]);
    if (!expected.includes(amount)) {
      wrong.push(
        `${locale} ${key} charges ${amount} for ${meant.length === 1 ? meant[0] : "some plan"} — lib/plan.ts says ${expected.join(" or ")}: ${text}`,
      );
    }
  }
  return wrong;
}

/** Every price-bearing string in every dictionary, with where it came from. */
function stated(): { locale: Locale; key: string; text: string; amounts: number[] }[] {
  const out: { locale: Locale; key: string; text: string; amounts: number[] }[] = [];
  for (const locale of LOCALES) {
    const mark = decimalMark(locale);
    for (const [key, text] of leaves(DICTS[locale])) {
      const amounts = [...text.matchAll(PRICE_TOKEN)]
        .map((m) => Number((m[1] ?? m[2]).replace(mark, ".")))
        .filter((n) => Number.isFinite(n));
      if (amounts.length) out.push({ locale, key, text, amounts });
    }
  }
  return out;
}

// ── the corpus is the one being checked ─────────────────────────────────────

test("the price table, the languages and the strings are all present", () => {
  assert.deepEqual(Object.keys(DICTS).sort(), [...LOCALES].sort(), "a language ships unchecked");
  assert.deepEqual(Object.keys(PRICE_USD).sort(), [...PLANS].sort(), "a plan has no price");
  const paid = PLANS.filter((p) => PRICE_USD[p] > 0);
  assert.ok(paid.length >= 2, `only ${paid.length} plans cost anything`);
  assert.equal(new Set(paid.map((p) => PRICE_USD[p])).size, paid.length, "two paid plans cost the same");
  assert.ok(paid.every((p) => !Number.isInteger(PRICE_USD[p])), "a price with no cents proves nothing here");

  // Both notations have to be in play, or the decimal-mark half of the rule is
  // checked against nothing: nine locales writing a dot would pass a test that
  // simply ignored the mark.
  const marks = new Set(LOCALES.map(decimalMark));
  assert.deepEqual([...marks].sort(), [",", "."], "every language now writes numbers the same way");

  const found = stated();
  assert.ok(found.length >= 60, `only ${found.length} price sentences found across ten languages`);
  assert.ok(
    new Set(found.map((f) => f.locale)).size === LOCALES.length,
    "a language states no price at all",
  );
});

test("every price a screen states is the price in lib/plan.ts", () => {
  const wrong = stated().flatMap(({ locale, key, text }) => priceProblems(locale, key, text));
  assert.deepEqual(wrong, [], "a price drifted from the one home it has");
});

test("every plan a student can buy is priced in every language", () => {
  // The other direction: a locale that quietly stops naming a price is a button
  // that asks for money without saying how much, and the scan above would pass
  // it by never looking.
  const found = stated();
  for (const locale of LOCALES) {
    for (const plan of PLANS.filter((p) => PRICE_USD[p] > 0)) {
      const said = found.filter(
        (f) => f.locale === locale && f.amounts.includes(PRICE_USD[plan]),
      );
      assert.ok(said.length > 0, `${locale} never states ${plan}'s price`);
    }
  }
});

test("the pricing card takes the price from the dictionary, not from English", () => {
  // The defect itself: `price: "$7.99"` sat in the component, so the screen
  // that takes the money was the one screen no translation could reach.
  const page = withoutComments(src("app/landing-page.tsx"));
  const literals = [...page.matchAll(/"[^"]*(?:US\$|\$)\s?\d[^"]*"/g)].map((m) => m[0]);
  assert.deepEqual(literals, [], "a price is typed into the pricing table again");
  for (const key of ["priceFree", "pricePro", "priceMax"]) {
    assert.match(page, new RegExp(`landing\\.pricing\\.${key}`), `the ${key} column stopped asking`);
  }
});

test("the Terms state the amount they are derived from", () => {
  for (const row of PLAN_CONTRACT) {
    assert.equal(row.price, statePrice(PRICE_USD[row.plan]), `${row.plan}'s contract price`);
    assert.deepEqual(priceProblems("en", `contract.${row.name}`, row.price), []);
  }
  // Cents are shown when there are cents and dropped when there are none — the
  // shape the row already had, and the reason statePrice exists rather than a
  // bare `$${n}`.
  assert.equal(statePrice(7.99), "$7.99 / month");
  assert.equal(statePrice(0), "$0 / month");
  assert.equal(statePrice(10), "$10 / month");
});

// ── a corpus of sentences that should and shouldn't pass ────────────────────

/** Deterministic, so a failure is the same failure tomorrow. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Case = { locale: Locale; key: string; text: string; shouldPass: boolean; shape: string };

/**
 * Sentences built from the rule rather than copied off the screen: an amount,
 * a notation, a plan, and one of four ways of being wrong about it.
 */
function corpus(): Case[] {
  const next = rng(20260818);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length) % xs.length];
  const paid = PLANS.filter((p) => PRICE_USD[p] > 0);
  const cases: Case[] = [];
  for (let i = 0; i < 600; i++) {
    const locale = pick(LOCALES);
    const mark = decimalMark(locale);
    const plan = pick(paid);
    const other = paid.find((p) => p !== plan) ?? plan;
    const shape = pick(["right", "amount", "swapped", "notation", "cents"] as const);
    const write = (n: number, m = mark) => n.toFixed(2).replace(".", m);
    const body =
      shape === "amount" ? write(PRICE_USD[plan] + 1)
      : shape === "swapped" ? write(PRICE_USD[other])
      : shape === "notation" ? write(PRICE_USD[plan], mark === "." ? "," : ".")
      : shape === "cents" ? String(Math.round(PRICE_USD[plan]))
      : write(PRICE_USD[plan]);
    const money = pick([`$${body}`, `${body} $`, `US$ ${body}`]);
    const named = next() < 0.5;
    cases.push({
      locale,
      key: named ? `settings.upgrade${nameOf(plan)}` : `settings.cta`,
      text: named ? money : `Upgrade to ${nameOf(plan)} — ${money}/mo`,
      // `swapped` is only wrong because the sentence says which plan it means,
      // and it always does: one half through the key, the other through the
      // words. That is the whole reason both halves are read.
      shouldPass: shape === "right",
      shape,
    });
  }
  return cases;
}

test("the corpus contains the shapes it claims to", () => {
  const all = corpus();
  assert.equal(all.length, 600);
  for (const shape of ["right", "amount", "swapped", "notation", "cents"]) {
    const n = all.filter((c) => c.shape === shape).length;
    assert.ok(n >= 60, `only ${n} ${shape} cases`);
  }
  for (const locale of LOCALES) {
    assert.ok(all.some((c) => c.locale === locale), `no ${locale} cases`);
  }
  for (const mark of [".", ","]) {
    assert.ok(
      all.some((c) => c.shouldPass && decimalMark(c.locale) === mark),
      `no passing case writes its cents with "${mark}"`,
    );
  }
  // Both ways a sentence can say which plan it means, or the `swapped` shape
  // would be unfalsifiable for half the corpus.
  assert.ok(all.some((c) => c.key.endsWith("cta")), "no case names its plan in the words");
  assert.ok(all.some((c) => !c.key.endsWith("cta")), "no case names its plan in the key");
  assert.ok(all.some((c) => c.text.includes("US$")), "no case uses the Portuguese notation");
  assert.ok(all.some((c) => /^\d/.test(c.text.trim())), "no case puts the symbol after the amount");
});

test("the rule accepts every right price and refuses every wrong one", () => {
  for (const c of corpus()) {
    const wrong = priceProblems(c.locale, c.key, c.text);
    if (c.shouldPass) {
      assert.deepEqual(wrong, [], `${c.shape}: ${c.locale} ${c.key} ${c.text}`);
    } else {
      assert.ok(wrong.length > 0, `${c.shape} slipped through: ${c.locale} ${c.key} ${c.text}`);
    }
  }
});

// ── the launch discount: the first payment is computed, never typed ─────────

/**
 * The one price on this journey that is not in PRICE_USD.
 *
 * lib/checkout.ts puts LAUNCH30 on every checkout URL, so the form has always
 * opened at 30% less than the card that sold it. app/upgrade/page.tsx now says
 * that out loud with the amount rather than the percentage — "First month
 * $5.59" instead of arithmetic handed to a reader on the screen where they are
 * deciding, in a currency most of them do not think in.
 *
 * That number is the one kind of price the rule above cannot check, because it
 * is deliberately *not* PRICE_USD. So it gets its own rule, and the rule is
 * that it is never written down: the page derives it from PRICE_USD and
 * DISCOUNT_PERCENT and hands it to `upgrade.firstMonth` through a hole. A
 * literal "5.59" typed into a dictionary is correct today and wrong in ten
 * languages on the morning a price moves — which is the same failure this file
 * was written for, one step further down the funnel.
 *
 * Both halves are checked. The dictionary half: `firstMonth` carries the hole
 * and states no amount of its own, in every locale. The page half: no price is
 * typed into app/upgrade/page.tsx either, and it reads both tables. And the
 * substitution the page performs is specified here rather than imported —
 * the page is a client component that cannot be loaded in this runner — so
 * what is actually pinned is the thing that can rot underneath it: that every
 * locale's price label is still a numeral this can find, in that locale's own
 * notation, and that swapping the numeral yields the discounted amount and
 * nothing else.
 */

/**
 * The page's own rule, restated: keep the label the translator wrote, change
 * only the digits inside it. See the docblock on `firstPayment` in
 * app/upgrade/page.tsx — if these two ever disagree, that one is the product
 * and this one is the test that should have caught it.
 */
function firstPaymentSpec(usd: number, label: string, percent: number): string | null {
  if (percent <= 0 || usd <= 0) return null;
  const written = label.match(/\d+(?:[.,]\d+)?/);
  if (!written) return null;
  const mark = written[0].includes(",") ? "," : ".";
  const discounted = Math.round(usd * (100 - percent)) / 100;
  return label.replace(written[0], discounted.toFixed(2).replace(".", mark));
}

/** The dictionary key each paid plan's card takes its price label from. */
const PRICE_KEY: Record<string, string> = { pro: "landing.pricing.pricePro", max: "landing.pricing.priceMax" };

const labelOf = (locale: Locale, key: string): string => {
  const found = leaves(DICTS[locale]).find(([k]) => k === key);
  assert.ok(found, `${locale} has no ${key}`);
  return found[1];
};

test("the discount is a real reduction, stated as a whole percent", () => {
  assert.ok(Number.isInteger(DISCOUNT_PERCENT), `DISCOUNT_PERCENT is ${DISCOUNT_PERCENT}`);
  assert.ok(DISCOUNT_PERCENT >= 0 && DISCOUNT_PERCENT < 100, `DISCOUNT_PERCENT is ${DISCOUNT_PERCENT}`);
  // The sentence and the code switch off together: the percent is zero exactly
  // when there is no code on the URL, which is what lets one guard in the page
  // hide the whole line.
  assert.equal(DISCOUNT_PERCENT > 0, Boolean(DISCOUNT_CODE), "a discount is charged for or announced but not both");
});

test("every locale's price label is one this app can put a discount through", () => {
  // What the page needs from a translator, and the only thing it needs: one
  // numeral, in this locale's notation, for the right plan. "sete dólares"
  // would not fail any rule above — and would silently print the *undiscounted*
  // label under a sentence promising a discount.
  for (const locale of LOCALES) {
    const mark = decimalMark(locale);
    for (const plan of PLANS.filter((p) => PRICE_USD[p] > 0)) {
      const label = labelOf(locale, PRICE_KEY[plan]);
      const numerals = label.match(/\d+(?:[.,]\d+)?/g) ?? [];
      assert.equal(numerals.length, 1, `${locale} ${PRICE_KEY[plan]} = "${label}" has ${numerals.length} numerals`);
      assert.equal(
        Number(numerals[0].replace(mark, ".")), PRICE_USD[plan],
        `${locale} ${PRICE_KEY[plan]} = "${label}"`,
      );
      assert.deepEqual(priceProblems(locale, PRICE_KEY[plan], label), []);
    }
  }
});

test("the first payment printed on the card is the price minus the discount in lib/checkout.ts", () => {
  for (const locale of LOCALES) {
    const mark = decimalMark(locale);
    for (const plan of PLANS.filter((p) => PRICE_USD[p] > 0)) {
      const label = labelOf(locale, PRICE_KEY[plan]);
      const first = firstPaymentSpec(PRICE_USD[plan], label, DISCOUNT_PERCENT);
      if (DISCOUNT_PERCENT === 0) {
        assert.equal(first, null, "a discount of nothing must print nothing");
        continue;
      }
      assert.ok(first, `${locale} ${plan} prints no first payment`);

      // The amount is the two tables multiplied, to the cent — which is where
      // Lemon Squeezy rounds too, taking the percentage off the price in cents.
      const written = first.match(/\d+(?:[.,]\d+)?/g) ?? [];
      assert.equal(written.length, 1, `${locale} ${plan} first payment "${first}" has ${written.length} numerals`);
      const amount = Number(written[0].replace(mark, "."));
      assert.equal(amount, Math.round(PRICE_USD[plan] * (100 - DISCOUNT_PERCENT)) / 100,
        `${locale} ${plan}: ${DISCOUNT_PERCENT}% off ${PRICE_USD[plan]}`);
      assert.ok(amount < PRICE_USD[plan], `${locale} ${plan} first payment is not lower than the price`);

      // And the notation is untouched: the symbol, which side it sits on, the
      // spacing and the decimal mark are all still the translator's.
      assert.equal(first.replace(written[0], "#"), label.replace(/\d+(?:[.,]\d+)?/, "#"),
        `${locale} ${plan}: the discount rewrote more than the digits`);
      assert.ok(written[0].includes(mark), `${locale} writes 1.5 as ${formatNumber(locale, 1.5)} but the first payment as ${written[0]}`);
    }
  }
});

test("the discounted price is nowhere typed down — not in the page, not in a dictionary", () => {
  // The whole point. `firstMonth` states the percentage and a hole; the amount
  // arrives at render time from the two tables.
  for (const locale of LOCALES) {
    const text = labelOf(locale, "upgrade.firstMonth");
    assert.match(text, /\{first\}/, `${locale} upgrade.firstMonth lost the hole the amount arrives through`);
    assert.match(text, /\{percent\}/, `${locale} upgrade.firstMonth stopped saying how big the discount is`);
    assert.deepEqual(
      [...text.matchAll(PRICE_TOKEN)].map((m) => m[1] ?? m[2]), [],
      `${locale} upgrade.firstMonth types an amount instead of taking one`,
    );
  }

  // And the page it is rendered from states no price of its own either — the
  // same rule the landing table is already held to, one screen further in.
  const page = withoutComments(src("app/upgrade/page.tsx"));
  assert.deepEqual(
    [...page.matchAll(/"[^"]*(?:US\$|\$)\s?\d[^"]*"/g)].map((m) => m[0]), [],
    "a price is typed into the upgrade page",
  );
  for (const plan of PLANS.filter((p) => PRICE_USD[p] > 0)) {
    const discounted = (Math.round(PRICE_USD[plan] * (100 - DISCOUNT_PERCENT)) / 100).toFixed(2);
    assert.ok(!page.includes(discounted), `the upgrade page types ${discounted} instead of computing it`);
  }
  assert.match(page, /DISCOUNT_PERCENT/, "the upgrade page stopped reading the discount");
  assert.match(page, /PRICE_USD/, "the upgrade page stopped reading the price");
  assert.match(page, /upgrade\.firstMonth/, "the first-payment sentence left the card");
});

test("the homepages print the same first payment the upgrade page does", () => {
  // live#14: the launch discount is stated on the homepage's Pro card too, a
  // screen before anyone has signed up. lib/launch-price.ts is that line's rule
  // and has to be this file's rule — at the discount configured now, at none,
  // and at a few it could be switched to.
  for (const percent of [0, 15, DISCOUNT_PERCENT, 50]) {
    for (const locale of LOCALES) {
      for (const plan of PLANS.filter((p) => PRICE_USD[p] > 0)) {
        const label = labelOf(locale, PRICE_KEY[plan]);
        assert.equal(
          launchPriceLabel(PRICE_USD[plan], label, percent), firstPaymentSpec(PRICE_USD[plan], label, percent),
          `${locale} ${plan} at ${percent}%`,
        );
      }
    }
  }
  assert.equal(launchPriceLabel(PRICE_USD.pro, labelOf("en", PRICE_KEY.pro), 0), null, "no discount, no line");

  for (const file of ["app/landing-page.tsx", "components/LocalizedLanding.tsx", "components/OnboardingPlans.tsx"]) {
    const code = withoutComments(src(file));
    for (const plan of PLANS.filter((p) => PRICE_USD[p] > 0)) {
      const discounted = (Math.round(PRICE_USD[plan] * (100 - DISCOUNT_PERCENT)) / 100).toFixed(2);
      assert.ok(!code.includes(discounted), `${file} types ${discounted} instead of computing it`);
    }
    assert.match(code, /launchPriceLabel\(/, `${file} stopped computing the Pro card's first payment`);
    assert.match(code, /PRICE_USD\.pro/, `${file} stopped reading the Pro price`);
    assert.match(code, /DISCOUNT_PERCENT/, `${file} stopped reading the discount`);
    assert.match(code, /upgrade\.firstMonth/, `${file} stopped saying what the discount is`);
  }
});

// ── The year, the second thing Pro can cost ─────────────────────────────────

/**
 * A yearly price is three derived numbers, not one: what the year costs, what
 * that works out to a month, and how much it saves. Every one of them is a
 * claim a reader can check with a calculator, and every one of them was the
 * kind of number this file exists because somebody typed by hand. So they are
 * computed from the two prices, and the only rules that matter are the ones
 * that keep the arithmetic honest in our disfavour: the per-month equivalent
 * may never read lower than the year actually divides to, and the saving may
 * never read higher than it is.
 */
test("the yearly price is a real saving, stated no better than it is", () => {
  assert.ok(PRICE_YEARLY_USD > 0, "the yearly price is not a price");
  assert.ok(PRICE_YEARLY_USD < PRICE_USD.pro * 12, "a year up front costs more than paying by the month");

  // One function decides which of the two amounts a screen is quoting, so a
  // card and the checkout it opens cannot end up on different prices.
  assert.equal(listPriceUsd("pro"), PRICE_USD.pro, "the default stopped being the month");
  assert.equal(listPriceUsd("pro", "monthly"), PRICE_USD.pro);
  assert.equal(listPriceUsd("pro", "yearly"), PRICE_YEARLY_USD);
  assert.equal(listPriceUsd("max", "yearly"), PRICE_USD.max, "Max was quoted a yearly price it cannot be sold at");
  assert.equal(listPriceUsd("free", "yearly"), PRICE_USD.free);

  // "$5/mo billed yearly" is an advertised amount: rounded down it is a price
  // nobody is charged, so it rounds to the cent and never below the twelfth.
  const perMonth = yearlyPerMonthUsd();
  assert.equal(perMonth, Math.round((PRICE_YEARLY_USD / 12) * 100) / 100);
  assert.ok(perMonth * 12 >= PRICE_YEARLY_USD - 0.12, `12 × ${perMonth} is not the ${PRICE_YEARLY_USD} it claims to be`);
  assert.ok(perMonth < PRICE_USD.pro, "the yearly plan is quoted above the monthly one");

  // The percent is floored, so the card can only ever under-claim.
  const saved = yearlySavingsPercent();
  const real = ((PRICE_USD.pro * 12 - PRICE_YEARLY_USD) / (PRICE_USD.pro * 12)) * 100;
  assert.ok(Number.isInteger(saved), `the saving is stated as ${saved}%`);
  assert.ok(saved <= real, `the card claims ${saved}% off and the arithmetic is ${real.toFixed(2)}%`);
  assert.ok(real - saved < 1, `the card claims ${saved}% off and could honestly claim ${real.toFixed(2)}%`);
  assert.equal(yearlySavingsPercent(7.99, 7.99 * 12), 0, "a year that saves nothing announces a saving");
  assert.equal(yearlySavingsPercent(7.99, 0), 0, "a free year is a bug, not a 100% discount");
});

test("statePrice states which period it is a price for", () => {
  // The Terms row and llms.txt both read this, and both said "/ month" for
  // every amount they were handed — including, from the day a yearly plan
  // exists, one that is charged once a year.
  assert.equal(statePrice(59.99, "year"), "$59.99 / year");
  assert.equal(statePrice(60, "year"), "$60 / year");
  assert.equal(statePrice(7.99), "$7.99 / month", "the period stopped defaulting to the month");
});

test("the yearly amounts reach every locale in that locale's own notation", () => {
  // Same rule as the discount, for the same reason: the amount is lib/plan.ts's
  // and the notation is the translator's, and neither one can write the other's
  // half. `priceProblems` is deliberately not used here — it holds every amount
  // in a sentence to PRICE_USD, and these two are the amounts that aren't.
  for (const locale of LOCALES) {
    const mark = decimalMark(locale);
    const label = labelOf(locale, PRICE_KEY.pro);
    for (const usd of [PRICE_YEARLY_USD, yearlyPerMonthUsd()]) {
      const written = priceLabel(usd, label);
      assert.ok(written, `${locale} cannot write ${usd} from "${label}"`);
      const numerals = written.match(/\d+(?:[.,]\d+)?/g) ?? [];
      assert.equal(numerals.length, 1, `${locale} "${written}" has ${numerals.length} numerals`);
      assert.equal(Number(numerals[0].replace(mark, ".")), usd, `${locale} wrote ${usd} as "${written}"`);
      assert.ok(numerals[0].includes(mark), `${locale} writes 1.5 as ${formatNumber(locale, 1.5)} but ${usd} as ${numerals[0]}`);
      assert.equal(written.replace(numerals[0], "#"), label.replace(/\d+(?:[.,]\d+)?/, "#"),
        `${locale}: the yearly amount rewrote more than the digits`);
    }
  }
  assert.equal(priceLabel(PRICE_YEARLY_USD, "seven dollars"), null, "a label with no numeral was rewritten anyway");
  assert.equal(priceLabel(0, "$7.99"), null, "nothing is not an amount to print");
});

test("the yearly sentences state no amount of their own", () => {
  for (const locale of LOCALES) {
    const sentences: [string, string][] = [
      ["upgrade.yearlyNote", labelOf(locale, "upgrade.yearlyNote")],
      ["upgrade.firstYear", labelOf(locale, "upgrade.firstYear")],
    ];
    assert.match(sentences[0][1], /\{total\}/, `${locale} upgrade.yearlyNote lost the hole the year's price arrives through`);
    assert.match(sentences[1][1], /\{first\}/, `${locale} upgrade.firstYear lost the hole the first payment arrives through`);
    for (const [key, text] of sentences) {
      assert.match(text, /\{percent\}/, `${locale} ${key} stopped saying how big the saving is`);
      assert.deepEqual(
        [...text.matchAll(PRICE_TOKEN)].map((m) => m[1] ?? m[2]), [],
        `${locale} ${key} types an amount instead of taking one`,
      );
    }
  }
  // And the page that renders them types neither the year's price nor what it
  // divides to — the same rule the first payment is already held to above.
  const page = withoutComments(src("app/upgrade/page.tsx"));
  for (const usd of [PRICE_YEARLY_USD, yearlyPerMonthUsd()]) {
    assert.ok(!page.includes(usd.toFixed(2)), `the upgrade page types ${usd.toFixed(2)} instead of computing it`);
  }
});
