/**
 * One checkout, one price, on the free home.
 *
 * lib/checkout.ts puts the launch discount code on every checkout URL the app
 * builds, whichever plan it sells and whichever button opens it. Until w23 the
 * free home had three such buttons:
 *
 *  - the plan banner's, which said "Upgrade to Pro — $13.99 first month";
 *  - the locked-feature rows' Pro button, which said "Upgrade to Pro — $19.99/mo";
 *  - the Max button beside it, which said "$39.99/mo".
 *
 * All three opened a form charging the discounted amount. So one screen quoted
 * the same Pro checkout at two prices, and the Max button quoted a number its
 * own checkout was about to undercut. The rows had kept the recurring price on
 * purpose, on the grounds that the "then $19.99/mo" sentence would not fit.
 * But the label says "first month" in words, and the sentence is still on the
 * same screen under the banner.
 *
 * So: every checkout the home draws quotes the first payment when a discount is
 * running, from the same computation (`firstPaymentOf`) and for the plan it
 * sells. The recurring label comes back only as the fallback for no discount.
 * And the Max first-month label, new with this change, reads in every locale
 * like the Pro one with the plan swapped, and quotes what its checkout charges.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { LOCALES, type Locale } from "../lib/i18n/config";
import { firstPaymentOf, PRICE_KEY } from "../lib/launch-price";
import { DISCOUNT_PERCENT, type PaidPlan } from "../lib/checkout";
import { src, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";
import de from "../lib/i18n/dictionaries/de";
import en, { type Dictionary } from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICTS: Record<Locale, Dictionary> = { de, en, es, fr, hi, ja, ko, pt, si, zh };
const NAME: Record<PaidPlan, string> = { pro: "Pro", max: "Max" };

const listPrice = (locale: Locale, plan: PaidPlan) =>
  PRICE_KEY[plan].split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], DICTS[locale]) as string;

/** Every `<CheckoutLink …>…</CheckoutLink>` in a file: its opening tag and its children. */
function checkouts(code: string): { open: string; body: string; line: number }[] {
  const out: { open: string; body: string; line: number }[] = [];
  for (let at = code.indexOf("<CheckoutLink"); at >= 0; at = code.indexOf("<CheckoutLink", at + 1)) {
    const end = tagEnd(code, at);
    const close = code.indexOf("</CheckoutLink>", end);
    assert.ok(close > end, "a CheckoutLink with no closing tag — the scan cannot read its label");
    out.push({ open: code.slice(at, end), body: code.slice(end, close), line: code.slice(0, at).split("\n").length });
  }
  return out;
}

test("the free home has checkouts to read, and a discount is running", () => {
  // Without a discount every button falls back to the recurring price, which
  // is the right label then, and the rest of this file has nothing to check.
  assert.ok(DISCOUNT_PERCENT > 0, "no launch discount is configured — the first-month labels are all fallbacks");
  const found = checkouts(withoutComments(src("app/signed-in-home.tsx")));
  assert.ok(found.length >= 2, `found ${found.length} CheckoutLinks on the home — the scan has stopped reading it`);
});

test("every checkout on the home quotes the first payment of the plan it sells", () => {
  const code = withoutComments(src("app/signed-in-home.tsx"));
  // The variable each first-payment label is built from, and which plan's
  // price that variable was computed for.
  const firstOf = new Map<string, PaidPlan>();
  for (const m of code.matchAll(/const\s+(\w+)\s*=\s*firstPaymentOf\(\s*"(pro|max)"\s*,\s*t\(PRICE_KEY\.(pro|max)\)\s*\)/g)) {
    assert.equal(m[2], m[3], `${m[1]} computes ${m[2]}'s first payment from ${m[3]}'s price`);
    firstOf.set(m[1], m[2] as PaidPlan);
  }

  for (const { open, body, line } of checkouts(code)) {
    const recurring = [...body.matchAll(/"common\.upgrade(Pro|Max)"/g)].map((m) => m[1].toLowerCase() as PaidPlan);
    const first = [...body.matchAll(/(\w+)\s*\?\s*t\("common\.upgrade(Pro|Max)First",\s*\{\s*first:\s*(\w+)\s*\}\)\s*:\s*t\("common\.upgrade(Pro|Max)"\)/g)];
    assert.ok(first.length > 0 || recurring.length > 0, `app/signed-in-home.tsx:${line} draws a checkout with no price label this can read`);
    // A recurring label is allowed only as the no-discount branch of a
    // first-payment one, for the same plan and from that plan's computation.
    assert.equal(
      first.length, recurring.length,
      `app/signed-in-home.tsx:${line} quotes a recurring price on a checkout that carries the discount: ${body.trim()}`,
    );
    for (const m of first) {
      const [, guard, label, arg, fallback] = m;
      const plan = label.toLowerCase() as PaidPlan;
      assert.equal(guard, arg, `app/signed-in-home.tsx:${line} tests ${guard} and prints ${arg}`);
      assert.equal(fallback, label, `app/signed-in-home.tsx:${line} falls back from ${label}'s first month to ${fallback}'s price`);
      assert.equal(firstOf.get(guard), plan, `app/signed-in-home.tsx:${line} prints ${label}'s first month from ${guard}, which is not ${label}'s price`);
    }
    // The plan the label names is a plan this link can sell.
    const sells = /plan=(?:"(pro|max)"|\{([^}]*)\})/.exec(open);
    assert.ok(sells, `app/signed-in-home.tsx:${line} CheckoutLink has no plan this can read`);
    for (const m of first) {
      const plan = m[2].toLowerCase();
      assert.ok(
        sells[1] === plan || (sells[2] ?? "").includes(`"${plan}"`),
        `app/signed-in-home.tsx:${line} names ${m[2]} on a checkout for ${sells[1] ?? sells[2]}`,
      );
    }
  }
});

test("the Max first-month label reads as the Pro one does, and quotes what the checkout charges", () => {
  for (const locale of LOCALES) {
    const c = DICTS[locale].common;
    // One sentence shape for the pair, so two buttons in one list read as one
    // offer at two tiers rather than as two different kinds of claim.
    assert.equal(
      c.upgradeMaxFirst, c.upgradeProFirst.replace("Pro", "Max"),
      `${locale} common.upgradeMaxFirst is not common.upgradeProFirst with the plan swapped`,
    );
    for (const plan of ["pro", "max"] as const) {
      const template = plan === "pro" ? c.upgradeProFirst : c.upgradeMaxFirst;
      const first = firstPaymentOf(plan, listPrice(locale, plan));
      assert.ok(first, `${locale} ${plan}: no first payment could be read out of ${listPrice(locale, plan)}`);
      const shown = template.replace("{first}", first);
      assert.ok(shown.includes(NAME[plan]), `${locale} ${plan} first-month label does not name ${NAME[plan]}: ${shown}`);
      assert.ok(shown.includes(first), `${locale} ${plan} first-month label drops the amount: ${shown}`);
      assert.ok(
        !shown.includes(listPrice(locale, plan)),
        `${locale} ${plan} first-month label also quotes the recurring price: ${shown}`,
      );
    }
  }
});
