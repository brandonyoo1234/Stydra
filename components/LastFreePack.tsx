"use client";

import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { CheckoutLink } from "@/components/CheckoutLink";
import { CheckoutTrust } from "@/components/CheckoutTrust";
import { YearlyAlt } from "@/components/YearlyAlt";
import { firstPaymentOf, PRICE_KEY } from "@/lib/launch-price";
import { useFunnelOnce } from "@/lib/use-funnel";
import { lastFreePackShows, nudgeTimingConfigured } from "@/lib/upgrade-nudge";

/**
 * Which offer these rows are about, on both halves of shown→checkout.
 *
 * This surface and components/UpgradePrompt both draw on /upload, so `path`
 * alone could never tell their impressions apart — which is the gap the label
 * closes. See the `surface` prop in components/CheckoutLink.tsx.
 */
const SURFACE = "last_free_pack";

type Props = {
  /**
   * Whatever the profile row says, which is not necessarily a plan this build
   * knows — the `=== "free"` inside `lastFreePackShows` is what makes that safe.
   * Null while the read that answers it is still out.
   */
  plan: string | null;
  /** This month's spend and this month's ceiling, as the meter above draws them. */
  used: number;
  quota: number;
  /** The buyer, when the screen already knows them. */
  userId: string | null;
  email?: string | null;
};

/**
 * One line under the packs meter, on the last pack the free month has.
 *
 * The wall is not the first mention of the price for the same reason the meter
 * is not the first mention of the limit (tests/quota-visible.test.ts): by the
 * time a 403 arrives the student has already done the work. This says the same
 * thing one pack earlier, in a sentence rather than a panel — the ask that
 * belongs beside a number is a line of text, and the panel version of it is
 * components/UpgradeNudge, which lives on a screen nobody is mid-task on.
 *
 * Off unless this deployment configured upgrade timing at all, which is the
 * whole of its default behaviour: no environment variable, no sentence, and
 * the screens below are byte-identical to what they were.
 */
export default function LastFreePack({ plan, used, quota, userId, email }: Props) {
  const { t } = useI18n();
  const shows = lastFreePackShows(plan, used, quota, nudgeTimingConfigured());

  // Before the early return, as every price-offering surface in this app fires
  // it — tests/funnel-wiring.test.ts is what keeps that true. `shows` is the
  // same condition the sentence is drawn on, so the denominator counts the
  // renders that showed a price and not the mounts that might have.
  useFunnelOnce("upgrade_shown", shows, { userId: userId ?? undefined, refusalCode: SURFACE });

  const first = firstPaymentOf("pro", t(PRICE_KEY.pro));

  if (!shows) return null;

  return (
    <>
      <p className="mt-2 text-sm leading-relaxed" style={{ color: S.prose }}>
        {t("nudge.lastFreePack")}{" "}
        {/* A link inside a sentence, so as a plain inline its box is the
            font's height and not the line's: 17px at `text-sm`. Worse, at 320
            it breaks across two lines, and the `::after` of a wrapped inline
            has no usable box — w23 measured 21px per line there. `inline-block`
            keeps it one box, which moves to the next line whole instead of
            breaking, and makes that box the line's height (22.75px under the
            sentence's `leading-relaxed`), so the lines stay where they were.
            `.tap-tall` grows it 12px each way: 46px. */}
        <CheckoutLink plan="pro" userId={userId} email={email} surface={SURFACE}
          className="relative tap tap-tall inline-block font-medium underline underline-offset-4"
          style={{ color: S.primary }}>
          {first ? t("nudge.ctaFirst", { first }) : t("nudge.cta")}
        </CheckoutLink>
      </p>
      {/* The year, on its own line under the sentence, and nothing at all
          unless a yearly variant is configured. `mt-5`: the link in the
          sentence grows 12px below the line it ends on and this grows 8px
          up, so the two regions meet. Its 16px down is the trust block's 8px
          margin and the top of its first sentence, which is plain text. */}
      <YearlyAlt surface={SURFACE} userId={userId} email={email}
        className="mt-5 relative tap tap-tall-under block w-fit text-sm underline underline-offset-4" />
      {/* A sibling of the sentence, not part of it: the trust block is three
          paragraphs of its own, and a `<div>` inside a `<p>` closes the `<p>`
          in every browser's parser. */}
      <CheckoutTrust plan="pro" className="mt-2" />
    </>
  );
}
