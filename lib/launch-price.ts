import { DISCOUNT_PERCENT, type PaidPlan } from "./checkout";
import { PRICE_USD } from "./plan";

/**
 * The first payment, written in the translator's own notation.
 *
 * The public pricing cards and the in-app upgrade page both print what the
 * launch code takes off the first month. The amount is not a dictionary's to
 * state — it is PRICE_USD times DISCOUNT_PERCENT, and "13.99" typed into ten
 * languages is wrong on the morning either table moves. So this keeps the label
 * the translator wrote ("$19.99", "19,99 $", "US$ 19,99") and swaps only the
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

/**
 * Which dictionary key holds a plan's price, in the notation the reader's own
 * language writes money in.
 *
 * The two labels are on the landing page's pricing table because that is where
 * they were first needed, and every screen that has wanted one since has typed
 * the string out again — /upgrade twice, the pack page once, /try once. A
 * button that has to state a *first* payment needs the same label to rewrite,
 * so the lookup stops being one screen's business and becomes a table beside
 * the arithmetic that consumes it.
 */
export const PRICE_KEY: Record<PaidPlan, string> = {
  pro: "landing.pricing.pricePro",
  max: "landing.pricing.priceMax",
};

/**
 * What this plan's first payment actually comes to, for a button to say.
 *
 * `lib/checkout.ts` puts DISCOUNT_CODE on every checkout URL the app builds,
 * so the form that opens has never charged the price the button quoted — the
 * reader watched it drop by 30% on the next screen, which is a bait-and-switch
 * run backwards and persuades nobody, because nobody was told. This is the
 * number that makes the button true, computed from the two tables that decide
 * it and written in the translator's own notation.
 *
 * Null when there is nothing honest to put on a button: the code switched off,
 * or a price label this cannot find a numeral in. The caller then draws the
 * label it always drew — the recurring price, which is correct for every month
 * but the first — rather than a sentence promising a discount with a hole in
 * it. That is the same rule `launchPriceLabel` follows and the same guard
 * `components/CheckoutTrust.tsx` draws its discount line behind, so retiring
 * the code retires every sentence that names it, in one move.
 *
 * It takes the resolved label rather than the translator that would resolve it,
 * which is not only tidier: this module is imported by the landing page, and so
 * by all ten locale pages, and tests/lang-link.test.ts decides whether a page
 * speaks the reader's language by looking for a `t(` call anywhere in its
 * import tree. A translator passed through here would have made ten fixed-
 * language pages read as translated ones and taken `<html lang>` with it.
 */
export function firstPaymentOf(plan: PaidPlan, listPrice: string): string | null {
  if (DISCOUNT_PERCENT <= 0) return null;
  return launchPriceLabel(PRICE_USD[plan], listPrice);
}
