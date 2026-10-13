"use client";

import type { CSSProperties } from "react";
import { useI18n } from "@/app/language-provider";
import { CheckoutLink } from "@/components/CheckoutLink";
import { YEARLY_AVAILABLE } from "@/lib/checkout";
import { PRICE_KEY, priceLabel } from "@/lib/launch-price";
import { PRICE_YEARLY_USD, yearlySavingsPercent } from "@/lib/plan";
import { S } from "@/lib/theme-tokens";

/**
 * The year, as the numbers under it, or null when there is nothing true to say.
 *
 * Both numbers are lib/plan.ts's — the yearly price and what it saves against
 * twelve months — and the price reaches the reader in the notation their own
 * translator wrote Pro's monthly label in, through the same swap /upgrade uses
 * (`priceLabel`). Nothing here is typed as a number.
 *
 * Null in three cases, and every one of them draws nothing:
 *
 *  - no yearly variant configured (`YEARLY_AVAILABLE`), which is the default
 *    and the state every deploy is in until the owner sets the variable — the
 *    host screens must then be exactly what they were;
 *  - a monthly label with no numeral in it, so the yearly price cannot be
 *    written in the reader's notation;
 *  - a year that saves nothing, where "save 0%" would be a boast about nothing.
 *
 * `available` is a parameter so the rule can be read without a build; the
 * component always passes the module's own answer.
 */
export function yearlyOffer(
  proLabel: string,
  available: boolean = YEARLY_AVAILABLE,
): { price: string; percent: number } | null {
  if (!available) return null;
  const price = priceLabel(PRICE_YEARLY_USD, proLabel);
  const percent = yearlySavingsPercent();
  if (!price || percent <= 0) return null;
  return { price, percent };
}

/**
 * "or $149.99/year — save 37%", one line under an in-app upgrade button.
 *
 * The owner's pricing call was to lead with the year, and until this the year
 * was sold only on /upgrade: a student stopped by the free wall, told they are
 * on their last free pack, or nudged on the home screen was offered the month
 * and nothing else, and had to go looking for the cheaper-per-month plan. This
 * is the year at the place the decision is made — secondary, under the button
 * the host already draws, so the one-price moment those screens are built
 * around keeps its one button.
 *
 * Returns the checkout itself and nothing around it. With no yearly variant
 * configured it returns null, so a host that renders it is byte-identical to
 * the host that did not (tests/yearly-alt.test.ts). The spacing is the host's,
 * through `className`, because the room above and below is the host's
 * geometry: each host measures the gap its own tap regions need.
 *
 * `surface` is the host's own label with `_yearly` on the end. The impression
 * is the host's — it fires `upgrade_shown` for the render that draws this line
 * too — and a yearly press is then countable against the same denominator as
 * the monthly one beside it, and told apart from it.
 */
export function YearlyAlt({
  surface,
  userId,
  email,
  className,
  style,
}: {
  /** The host's own surface label; this adds `_yearly`. */
  surface: string;
  userId: string | null | undefined;
  email?: string | null;
  className?: string;
  style?: CSSProperties;
}) {
  const { t } = useI18n();
  const offer = yearlyOffer(t(PRICE_KEY.pro));
  if (!offer) return null;

  return (
    <CheckoutLink plan="pro" billing="yearly" userId={userId} email={email} surface={`${surface}_yearly`} alt
      className={className} style={{ color: S.primary, ...style }}>
      {t("common.orYearly", { price: offer.price, percent: offer.percent })}
    </CheckoutLink>
  );
}
