"use client";

import Link from "next/link";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { managePlanUrl } from "@/lib/checkout";
import { planRank } from "@/lib/plan";
import { CheckoutLink } from "@/components/CheckoutLink";
import { CheckoutTrust } from "@/components/CheckoutTrust";
import { YearlyAlt } from "@/components/YearlyAlt";
import { NewTabLink } from "@/components/NewTabLink";
import { BillingHint } from "@/components/BillingHint";
import { Icon } from "@/components/Icon";
import { firstPaymentOf, PRICE_KEY } from "@/lib/launch-price";
import { useFunnelOnce } from "@/lib/use-funnel";

/**
 * Which offer these rows are about, on both halves of shown→checkout.
 *
 * A wall is drawn on whatever screen the locked feature lives on, so `path`
 * spreads its impressions across every one of them and never names the wall
 * itself. See the `surface` prop in components/CheckoutLink.tsx.
 */
const SURFACE = "wall";

type Props = {
  feature: string;
  requiredPlan: "pro" | "max";
  description: string;
  /**
   * The viewer's current plan — lets somebody already paying switch (prorated)
   * instead of double-buying. Whatever the profile row holds, which is not
   * necessarily a name this build knows; see `planRank` for why that matters
   * here rather than being narrowed away at the door.
   */
  currentPlan?: string;
  /**
   * The viewer's own `profiles.customer_portal_url`, when the screen has read
   * it. Only the switch-plans button uses it, so a wall shown to a free user
   * needs nothing here. See managePlanUrl for what its absence costs.
   */
  portalUrl?: string | null;
  /**
   * Who is being shown the wall, when the screen already knows — every one of
   * these renders behind an auth check, so it usually does.
   *
   * This wall fired `upgrade_shown` with nothing on it, and an impression with
   * no id cannot be joined to the checkout it caused: the rate the ad budget
   * is spent against is wall→checkout per person, and half of that join had no
   * key. The other surfaces (the nudge, the prompt, the meter line) already
   * pass theirs. The email rides along for the same reason it does on
   * `complete_registration` — it is what Meta matches an account by.
   *
   * They reach the checkout buttons too. `CheckoutLink` resolves the session
   * on the click when it is handed nothing, which is a round trip between the
   * tap and the form; a screen that already holds the id spares the buyer
   * that.
   */
  userId?: string | null;
  email?: string | null;
  /**
   * Something this buyer should know before paying that the description, which
   * is the same for everyone, cannot say — today, that this device has no
   * voice to read a Podcast Recap aloud in their language. The screen decides
   * whether there is one; absent, nothing is drawn and the wall is what it was.
   */
  note?: string | null;
};

export default function UpgradeWall({ feature, requiredPlan, description, currentPlan = "free", portalUrl, userId, email, note }: Props) {
  const { t } = useI18n();

  // This wall used to read the session itself and patch two hrefs when it came
  // back. Between first paint and that answer the buttons were live links with
  // no buyer attached, and this is a screen people arrive at already meaning to
  // click. CheckoutLink resolves the session on the click instead, so the
  // window doesn't exist.
  // Anybody who is already paying us, not just Pro. `currentPlan === "pro"`
  // sent a subscriber on a tier this build hasn't heard of to a fresh Max
  // checkout, which charges for overlapping months instead of prorating.
  //
  // And not just on a Max wall. `requiredPlan === "max" &&` in front of this
  // made the whole guard unreachable on a Pro wall — a subscriber who somehow
  // met one, which today means a tier this build doesn't recognise, was offered
  // a fresh Pro checkout and would have been charged for a second overlapping
  // subscription. Nothing renders that case yet, which is exactly why it went
  // unnoticed; the guard costs nothing and the double charge is unrefundable
  // goodwill.
  const alreadyPaying = planRank(currentPlan) > planRank("free");

  // The number the form under this button opens at. Both tiers, because
  // lib/checkout.ts puts the launch code on every checkout URL it builds and
  // /upgrade's Max card has been quoting Max's first payment since Wave 1 —
  // a wall that offers Max at the list price contradicts the page it links to.
  const first = firstPaymentOf(requiredPlan, t(PRICE_KEY[requiredPlan]));

  // The denominator for wall→checkout. Fired from the branch that actually
  // draws an offer: an existing subscriber sent to their billing portal is not
  // an upgrade nobody took.
  //
  // First-party only. `upgrade_shown` has no Meta name, because seeing a price
  // is not an interest signal an ad account should be optimising towards.
  useFunnelOnce("upgrade_shown", !alreadyPaying, { userId: userId ?? undefined, email: email ?? undefined, refusalCode: SURFACE });

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-6">
      <div className="max-w-md w-full">
        <Icon name="lock" size={24} weight={1.75} className="mb-4" style={{ color: S.primary }} />
        <h2 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: S.text }}>
          {t("upgradeWall.isFeature", { feature, plan: requiredPlan === "max" ? "Max" : "Pro" })}
        </h2>
        <p className="mt-3 text-base leading-relaxed max-w-[var(--measure)]" style={{ color: S.prose }}>{description}</p>
        {note && (
          <p role="status" data-wall-note className="mt-3 max-w-[var(--measure)] text-sm font-medium leading-relaxed" style={{ color: S.text }}>
            {note}
          </p>
        )}
        <div className="mt-6 pt-6" style={{ borderTop: `1px solid ${S.border}` }}>
          {alreadyPaying ? (
            <div className="space-y-3">
              <NewTabLink href={managePlanUrl(portalUrl)}
                className="btn-glow block w-full text-center px-5 py-2.5 text-sm"
                >
                {/* The Max copy only on a Max wall. It names the tier and the
                    proration, and a subscriber who reached a Pro wall is not
                    being offered Max — they are being told not to buy a second
                    subscription, which is all the neutral pair says. */}
                {requiredPlan === "max" ? t("upgradeWall.switchMax") : t("upgradeWall.paidPortal")}
              </NewTabLink>
              <p className="text-xs leading-relaxed" style={{ color: S.prose }}>
                {requiredPlan === "max" ? t("upgradeWall.proPortalBlurb") : t("upgradeWall.paidPortalBlurb")}
              </p>
              {/* That blurb tells them to pick "Change plan" on the page this
                  button opens. Most days it opens the order-lookup form
                  instead, which has no such control and no explanation — the
                  worst version of this screen, because the reader was told
                  exactly what to look for and it isn't there. */}
              <BillingHint portalUrl={portalUrl} className="text-xs leading-relaxed" />
            </div>
          ) : (
            // The refund, the processor and the discount, under the two
            // buttons that spend money — and only under them. The branch
            // above opens a billing portal for somebody who has already paid,
            // where a first-payment refund promise would be answering a
            // question nobody on that screen is asking.
            <div className="space-y-3">
              {requiredPlan === "pro" && (
                <CheckoutLink plan="pro" userId={userId ?? null} email={email} surface={SURFACE}
                  className="btn-glow block w-full text-center px-5 py-2.5 text-sm"
                  >
                  {/* The first payment. The recurring price moves to the
                      trust block below, which is already under this button. */}
                  {first ? t("upgradeWall.upgradeProFirst", { first }) : t("upgradeWall.upgradePro")}
                </CheckoutLink>
              )}
              {/* The year, under the Pro button and only there: there is no
                  yearly Max. Drawn only with a yearly variant configured, so
                  the wall is otherwise what it was. A 44px box of its own;
                  the stack's `space-y-3` sets the gap, which is why this
                  passes no margin. */}
              {requiredPlan === "pro" && (
                <YearlyAlt surface={SURFACE} userId={userId ?? null} email={email}
                  className="mx-auto flex min-h-11 w-fit items-center text-sm underline underline-offset-4" />
              )}
              {/* Max appears only on a wall that asks for Max — the podcast
                  one. A Pro wall used to offer it underneath as a ghost
                  button, which put a $39.99 tier in front of somebody who had
                  been stopped by a $19.99 feature and asked them to choose
                  before they could carry on. /upgrade is where the three plans
                  are compared; a wall asks for the one plan that opens the
                  door in front of it. */}
              {requiredPlan === "max" && (
                <CheckoutLink plan="max" userId={userId ?? null} email={email} surface={SURFACE}
                  className="btn-glow block w-full text-center px-5 py-2.5 text-sm">
                  {first ? t("upgradeWall.upgradeMaxFirst", { first }) : t("upgradeWall.upgradeMax")}
                </CheckoutLink>
              )}
              {/* `pt-1` and not a margin: the stack's own `space-y-3` already
                  sets a top margin on every child but the first, and would win
                  the specificity fight with anything this passed. */}
              <CheckoutTrust className="pt-1" plan={requiredPlan} />
            </div>
          )}
        </div>
        <Link href="/" className="relative tap mt-4 inline-block text-sm underline underline-offset-4" style={{ color: S.accent }}>{t("upgradeWall.backToHome")}</Link>
      </div>
    </div>
  );
}
