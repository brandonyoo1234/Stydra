"use client";

import Link from "next/link";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { managePlanUrl } from "@/lib/checkout";
import { planRank } from "@/lib/plan";
import { CheckoutLink } from "@/components/CheckoutLink";
import { NewTabLink } from "@/components/NewTabLink";
import { Icon } from "@/components/Icon";
import { useFunnelOnce } from "@/lib/use-funnel";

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
};

export default function UpgradeWall({ feature, requiredPlan, description, currentPlan = "free", portalUrl }: Props) {
  const { t } = useI18n();

  // This wall used to read the session itself and patch two hrefs when it came
  // back. Between first paint and that answer the buttons were live links with
  // no buyer attached, and this is a screen people arrive at already meaning to
  // click. CheckoutLink resolves the session on the click instead, so the
  // window doesn't exist.
  // Anybody who is already paying us, not just Pro. `currentPlan === "pro"`
  // sent a subscriber on a tier this build hasn't heard of to a fresh Max
  // checkout, which charges for overlapping months instead of prorating.
  const alreadyPaying = requiredPlan === "max" && planRank(currentPlan) > planRank("free");

  // The denominator for wall→checkout. Fired from the branch that actually
  // draws an offer: an existing subscriber sent to their billing portal is not
  // an upgrade nobody took.
  //
  // First-party only. `upgrade_shown` has no Meta name, because seeing a price
  // is not an interest signal an ad account should be optimising towards.
  useFunnelOnce("upgrade_shown", !alreadyPaying);

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-6">
      <div className="max-w-md w-full text-center">
        <Icon name="lock" size={44} weight={1.35} className="mb-4 mx-auto" style={{ color: S.primary }} />
        <h2 className="text-2xl font-semibold tracking-tight" style={{ color: S.text }}>
          {t("upgradeWall.isFeature", { feature, plan: requiredPlan === "max" ? "Max" : "Pro" })}
        </h2>
        <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>{description}</p>
        <div className="mt-8 rounded-2xl p-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
          {alreadyPaying ? (
            <div className="space-y-3">
              <NewTabLink href={managePlanUrl(portalUrl)}
                className="block w-full rounded-full py-3 text-sm transition"
                style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                {t("upgradeWall.switchMax")}
              </NewTabLink>
              <p className="text-xs leading-relaxed" style={{ color: S.muted }}>
                {t("upgradeWall.proPortalBlurb")}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {requiredPlan === "pro" && (
                <CheckoutLink plan="pro" userId={null}
                  className="block w-full rounded-full py-3 text-sm transition"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  {t("upgradeWall.upgradePro")}
                </CheckoutLink>
              )}
              <CheckoutLink plan="max" userId={null}
                className="block w-full rounded-full py-3 text-sm transition"
                style={{
                  background: requiredPlan === "max" ? S.primary : "transparent",
                  color: requiredPlan === "max" ? S.primaryDark : S.accent,
                  border: requiredPlan === "max" ? "none" : `1px solid ${S.border}`,
                  fontWeight: requiredPlan === "max" ? 600 : 400,
                }}>
                {t("upgradeWall.upgradeMax")}
              </CheckoutLink>
            </div>
          )}
        </div>
        <Link href="/" className="relative tap mt-4 inline-block text-sm" style={{ color: S.muted }}>{t("upgradeWall.backToHome")}</Link>
      </div>
    </div>
  );
}
