"use client";

import Link from "next/link";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { DISCOUNT_PERCENT, type PaidPlan } from "@/lib/checkout";
import { firstPaymentOf, PRICE_KEY } from "@/lib/launch-price";

/**
 * The three things a buyer wants to know in the half-second before they tap a
 * checkout button, wherever that button happens to be.
 *
 * They already existed — the refund promise, the processor's name and the
 * launch discount are all on /upgrade, written out at length beside the plan
 * cards. The trouble is that /upgrade is one of ten places this app opens a
 * Lemon Squeezy checkout from, and the other nine are the interesting ones:
 * the wall a refused feature raises, the nudge on the home screen, the buttons
 * under a quota refusal, the line beside the packs meter. Somebody who taps
 * one of those has never seen the pricing page, and used to meet the name
 * "Lemon Squeezy" for the first time on a form asking for their card number,
 * with nothing anywhere saying the payment could be undone.
 *
 * So this is a relocation, not a new promise. Every sentence here is one the
 * pricing page already makes, in the same words, from the same keys — and the
 * discount line is guarded by the same `DISCOUNT_PERCENT` that puts the code
 * on the URL, so retiring the code retires the sentence with it. Nothing here
 * has a deadline, because there isn't one.
 */
export function CheckoutTrust({ className = "mt-4", plan }: {
  className?: string;
  /**
   * The plan whose button this sits under, when that button states the *first*
   * payment rather than the recurring one.
   *
   * Left off, the discount line says how big the discount is and the button
   * above it says what the plan costs, which is how every one of these
   * surfaces read until now. Passed, the two swap jobs: the button carries the
   * number the form will actually charge, and the recurring price — the one
   * that arrives in month two and every month after — moves down here, where
   * it is the answer to the question a lower first payment raises. Two numbers
   * on one button is a decision; a number on the button and a number in the
   * line under it is a sentence.
   *
   * The condition is computed here rather than passed as a flag, from the same
   * `firstPaymentOf` the button calls, so the two cannot disagree about which
   * shape they are in.
   */
  plan?: PaidPlan;
}) {
  const { t } = useI18n();

  // Non-null exactly when the button above took the first-payment label. A
  // locale whose price label has no numeral to rewrite gets `null` from both
  // ends, and both fall back together to the pair they have always drawn.
  const statesFirst = plan ? firstPaymentOf(plan, t(PRICE_KEY[plan])) !== null : false;

  // One translated sentence with two holes, split so each hole becomes a link
  // in the reader's own word order. Same shape as app/upgrade/page.tsx and
  // app/auth/page.tsx, deliberately: three copies of a split is worse than
  // three copies of a paragraph, and this is the file that removes two of them
  // from the surfaces below.
  const trustLine = t("upgrade.paymentTrust").split(/(\{terms\}|\{privacy\})/).map((part, i) =>
    part === "{terms}" ? (
      <Link key={i} href="/terms" className="underline underline-offset-4" style={{ color: S.accent }}>{t("auth.termsOfService")}</Link>
    ) : part === "{privacy}" ? (
      <Link key={i} href="/privacy" className="underline underline-offset-4" style={{ color: S.accent }}>{t("auth.privacyPolicy")}</Link>
    ) : (
      <span key={i}>{part}</span>
    ),
  );

  return (
    <div className={className}>
      <p className="text-xs leading-relaxed" style={{ color: S.prose }}>{t("upgrade.trustShort")}</p>
      <p className="mt-1.5 text-xs leading-relaxed" style={{ color: S.prose }}>{trustLine}</p>
      {DISCOUNT_PERCENT > 0 && (
        <p className="tnum mt-1.5 text-xs" style={{ color: S.primary }}>
          {statesFirst && plan
            ? t("upgrade.discountThen", { percent: DISCOUNT_PERCENT, price: t(PRICE_KEY[plan]) })
            : t("upgrade.discountLine", { percent: DISCOUNT_PERCENT })}
        </p>
      )}
    </div>
  );
}
