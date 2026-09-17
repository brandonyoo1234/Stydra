import { DISCOUNT_PERCENT } from "./checkout";

/**
 * The first payment, written in the translator's own notation.
 *
 * The public pricing cards and the in-app upgrade page both print what the
 * launch code takes off the first month. The amount is not a dictionary's to
 * state — it is PRICE_USD times DISCOUNT_PERCENT, and "5.59" typed into ten
 * languages is wrong on the morning either table moves. So this keeps the label
 * the translator wrote ("$7.99", "7,99 $", "US$ 7,99") and swaps only the
 * numeral inside it for the discounted amount, in the decimal mark that label
 * already uses.
 *
 * Null when there is nothing honest to print: no discount switched on, a free
 * plan, or a label with no numeral this can find — in which case the card says
 * nothing rather than repeating the undiscounted price under a sentence that
 * promises a discount. The same rule as `firstPayment` in
 * app/upgrade/page.tsx, and tests/price-truth.test.ts holds both to one spec.
 */
export function launchPriceLabel(usd: number, label: string, percent: number = DISCOUNT_PERCENT): string | null {
  if (percent <= 0 || usd <= 0) return null;
  const written = label.match(/\d+(?:[.,]\d+)?/);
  if (!written) return null;
  const mark = written[0].includes(",") ? "," : ".";
  const discounted = Math.round(usd * (100 - percent)) / 100;
  return label.replace(written[0], discounted.toFixed(2).replace(".", mark));
}
