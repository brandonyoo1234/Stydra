/**
 * The year, on the landing page's Pro card: the two numbers for the line under
 * the monthly price, or null when there is nothing true to say.
 *
 * The owner's pricing call was to lead with the year, and the landing page was
 * the one place a price is shown that never mentioned it: a visitor comparing
 * the three columns saw Pro as its monthly price and met the cheaper-per-month
 * plan only after signing up and reaching /upgrade.
 *
 * The same rule as `yearlyOffer` in components/YearlyAlt.tsx, and
 * tests/landing-yearly.test.ts holds the two to the same answer in every
 * language. It is written again here, rather than imported from there, because
 * that file is the in-app checkout link: importing it would put the checkout,
 * its funnel events and its in-app-browser handling into the bundle a
 * signed-out visitor downloads, to draw one line of text. This line is not a
 * checkout; the card's own button, which goes to sign-up and then /upgrade,
 * is still the way to buy.
 *
 * Both numbers are lib/plan.ts's, and the price reaches the reader in the
 * notation their own translator wrote Pro's monthly label in (`priceLabel`).
 * Nothing here is typed as a number.
 *
 * Null with no yearly variant configured, which is the default and what every
 * deploy is until the owner sets the variable: the card is then exactly what
 * it was. Null too for a label with no numeral to swap, and for a year that
 * saves nothing.
 *
 * `available` is a parameter so the rule can be read without a build.
 */
import { YEARLY_AVAILABLE } from "@/lib/checkout";
import { priceLabel } from "@/lib/launch-price";
import { PRICE_YEARLY_USD, yearlySavingsPercent } from "@/lib/plan";

export function landingYearly(
  proLabel: string,
  available: boolean = YEARLY_AVAILABLE,
): { price: string; percent: number } | null {
  if (!available) return null;
  const price = priceLabel(PRICE_YEARLY_USD, proLabel);
  const percent = yearlySavingsPercent();
  if (!price || percent <= 0) return null;
  return { price, percent };
}
