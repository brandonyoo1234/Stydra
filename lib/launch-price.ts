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
  const discounted = Math.round(usd * (100 - percent)) / 100;
  return priceLabel(discounted, label);
}

/**
 * Any amount, written in the notation of a label that already states one.
 *
 * The swap above is not only the discount's. The yearly Pro price and what it
 * comes to per month are two more amounts no dictionary states — they are
 * lib/plan.ts's, and they have to reach a card in the reader's own notation,
 * which is the one thing only the translator's label knows. So the rule that
 * was written for the first payment is the rule for all of them, in one place:
 * keep the symbol, its side, the spacing and the decimal mark, change the
 * digits.
 *
 * Null on a label with no numeral to swap, for the same reason as above: the
 * caller draws nothing rather than a price it cannot write correctly.
 */
export function priceLabel(usd: number, label: string): string | null {
  if (!(usd > 0)) return null;
  const written = label.match(/\d+(?:[.,]\d+)?/);
  if (!written) return null;
  const mark = written[0].includes(",") ? "," : ".";
  return label.replace(written[0], usd.toFixed(2).replace(".", mark));
}
