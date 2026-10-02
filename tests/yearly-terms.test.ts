/**
 * The year, on the pages that had not heard of it.
 *
 * A yearly Pro plan was sold on six screens and stated on none of the pages
 * that are the contract: the Terms said every paid plan is billed monthly,
 * while /upgrade led with a plan charged once a year. And the two account
 * screens a free student reaches from the menu, /settings and /profile, still
 * sold the month only.
 *
 * Two rules from tests/price-truth.test.ts carry over. The amount is
 * lib/plan.ts's and no page types it; and whether a year is on sale at all is
 * lib/checkout.ts's, so a deploy with no yearly variant promises no yearly
 * plan and prints the Terms it always printed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BILLING_TERMS, PLAN_CONTRACT, PRICE_YEARLY_USD, statePrice, stateYearlyBilling, yearlyPerMonthUsd,
} from "../lib/plan";
import { src } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

test("the Terms state the yearly plan at the price it is charged, and only where it is sold", () => {
  const stated = stateYearlyBilling(true);
  assert.ok(stated.includes(statePrice(PRICE_YEARLY_USD, "year")),
    `the yearly terms do not state ${statePrice(PRICE_YEARLY_USD, "year")}: "${stated}"`);
  assert.ok(stated.startsWith(`${PLAN_CONTRACT.find((row) => row.plan === "pro")?.name} is also sold`), "the yearly terms do not say which plan is sold by the year");

  // The figure is the constant's. Hand the sentence another year's price and it
  // says that one, the real one is nowhere in it, and nothing else moved.
  const other = stateYearlyBilling(true, 123.45);
  assert.ok(other.includes("$123.45 / year"), `the yearly terms did not follow the price they were given: "${other}"`);
  assert.ok(!other.includes(PRICE_YEARLY_USD.toFixed(2)), "the yearly terms type the year's price instead of taking it");
  assert.equal(
    other.replace(statePrice(123.45, "year"), "#"),
    stated.replace(statePrice(PRICE_YEARLY_USD, "year"), "#"),
    "the price changed more of the sentence than the price",
  );

  // What a yearly customer is agreeing to: one charge a year, renewing, and
  // cancellable with the year they paid for left intact.
  assert.match(stated, /billed once a year/, "the yearly terms do not say how often the card is charged");
  assert.match(stated, /renews for another year/, "the yearly terms do not say the year renews");
  assert.match(stated, /cancel at any time/, "the yearly terms do not say the year can be cancelled");
  assert.match(stated, /until the end of the year you have paid for/, "the yearly terms do not say what cancelling leaves");

  // A deploy with no yearly variant promises no yearly plan.
  assert.equal(stateYearlyBilling(false), "", "the Terms describe a plan this deploy does not sell");
  assert.equal(stateYearlyBilling(false, 123.45), "");

  // And the function types no amount of its own.
  const plan = withoutComments(src("lib/plan.ts"));
  const at = plan.indexOf("export function stateYearlyBilling(");
  assert.ok(at > 0, "stateYearlyBilling moved");
  const body = plan.slice(at, plan.indexOf("\n}\n", at));
  assert.deepEqual(body.match(/\d+(?:\.\d+)?/g) ?? [], [], "the yearly terms type a number");
});

test("the Terms page prints the yearly statement beside the monthly one", () => {
  const page = withoutComments(src("app/terms/page.tsx"));
  assert.match(page, /import \{ YEARLY_AVAILABLE \} from "@\/lib\/checkout";/,
    "the Terms decide for themselves whether a year is on sale");
  assert.match(page, /const YEARLY_BILLING_TERMS: string = stateYearlyBilling\(YEARLY_AVAILABLE\);/,
    "the Terms do not ask lib/plan.ts for the yearly statement");
  // Inside the Billing paragraph, after the monthly statement it adds to.
  assert.match(page, /<strong[^>]*>Billing:<\/strong> \{BILLING_TERMS\} \{YEARLY_BILLING_TERMS\}<\/p>/,
    "the yearly statement is not in the Billing paragraph");
  // With nothing to add, the paragraph is the one it always was: no trailing
  // space, no empty child, the same bytes in the prerendered page.
  assert.match(page, /YEARLY_BILLING_TERMS\s*\?\s*<p>[^\n]*\n\s*:\s*<p><strong[^>]*>Billing:<\/strong> \{BILLING_TERMS\}<\/p>\}/,
    "a deploy with no yearly plan no longer prints the Billing paragraph it had");
  for (const usd of [PRICE_YEARLY_USD, yearlyPerMonthUsd()]) {
    assert.ok(!page.includes(usd.toFixed(2)), `the Terms page types ${usd.toFixed(2)} instead of taking it`);
  }
  // The monthly statement is untouched by any of this.
  assert.ok(!BILLING_TERMS.includes("year"), "the monthly billing statement started talking about the year");
});

test("Settings and Profile offer the year under their Pro button", () => {
  for (const [file, gated] of [["app/settings/page.tsx", false], ["app/profile/page.tsx", true]] as const) {
    const page = withoutComments(src(file));
    assert.match(page, /import \{ YearlyAlt \} from "@\/components\/YearlyAlt";/, `${file} does not import the yearly link`);

    const mounts = [...page.matchAll(/<YearlyAlt\b[^>]*\/>/g)];
    assert.equal(mounts.length, 1, `${file} mounts the yearly link ${mounts.length} times`);
    const mount = mounts[0];
    const pro = page.indexOf(`<CheckoutLink plan="pro"`);
    const max = page.indexOf(`<CheckoutLink plan="max"`);
    const trust = page.indexOf("<CheckoutTrust");
    assert.ok(pro > 0 && max > pro && trust > max, `${file}: the checkout row moved`);
    assert.ok(mount.index > max && mount.index < trust,
      `${file}: the yearly link is not between the checkout buttons and the trust block under them`);

    // The same buyer and the same surface as the button it sits under, so the
    // year's checkout is attributed and prefilled exactly as the month's is.
    const proLink = /<CheckoutLink plan="pro"[^>]*>/.exec(page)![0];
    for (const prop of ["userId={userId}", "email={email}", "surface={SURFACE}"]) {
      assert.ok(proLink.includes(prop), `${file}: the Pro button no longer passes ${prop}`);
      assert.ok(mount[0].includes(prop), `${file}: the yearly link does not pass ${prop}`);
    }

    // A line of text is 20px. `tap` + `tap-tall-under` is what makes it a 44px
    // target, `relative` is what that region is positioned against, `block
    // w-fit` keeps the region the width of the words, and `mt-4` is the 16px
    // the region's upper 8px grows into without reaching a button.
    const cls = /className="([^"]*)"/.exec(mount[0])?.[1].split(/\s+/) ?? [];
    for (const c of ["relative", "tap", "tap-tall-under", "block", "w-fit", "mt-4", "text-sm"]) {
      assert.ok(cls.includes(c), `${file}: the yearly link lost \`${c}\``);
    }

    // On /profile the row is the portal link for a paying reader; the year is
    // offered only beside the two checkout buttons.
    if (gated) {
      assert.match(page.slice(mount.index - 60, mount.index), /\{plan === "free" && \(\s*$/,
        `${file}: a paying reader is offered a second subscription`);
    }
  }
  assert.match(withoutCssComments(src("app/globals.css")), /\.tap-tall-under::after\s*\{\s*inset:\s*-8px -8px -16px;?\s*\}/,
    "the yearly link's tap region is no longer 8px above and 16px below its line");
});
