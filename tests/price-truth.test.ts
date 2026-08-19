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
import { PLANS, PRICE_USD, PLAN_CONTRACT, statePrice, type Plan } from "../lib/plan";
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
