"use client";

import { managePlanUrl } from "@/lib/checkout";
import { CheckoutLink } from "@/components/CheckoutLink";
import { CheckoutTrust } from "@/components/CheckoutTrust";
import { NewTabLink } from "@/components/NewTabLink";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { useFunnelOnce } from "@/lib/use-funnel";

/**
 * The buttons that go under a "you've used all your free X" message.
 *
 * Shown only when a server quota is what refused the request — never for a rate
 * limit, which upgrading wouldn't lift. Offering an upgrade that doesn't fix the
 * thing in front of the student is worse than offering nothing.
 *
 * `userId` is threaded into the checkout URL because the Lemon Squeezy webhook
 * matches the purchase back to an account by that custom field. Without it the
 * payment succeeds and the plan never changes. It is allowed to be null here —
 * /upload reaches this branch before it has ever needed the id — and
 * CheckoutLink looks it up on the click rather than falling back to a link
 * that takes the money and drops it.
 */
export function UpgradePrompt({
  kind,
  userId,
  email,
  portalUrl,
}: {
  /** "free" — out of a free allowance. "plan" — a paid plan's own cap. */
  kind: "free" | "plan";
  userId: string | null;
  /**
   * The viewer's address, for the checkout form. Same rules as `userId`: the
   * screen passes it when it has it, null is not a broken state, and the URL
   * is built without it. It is worth threading because of where these buttons
   * are — under a refusal, at the one moment in the app where somebody has
   * work in front of them they cannot finish, and every field of a payment
   * form standing between them and finishing it is a chance to give up.
   */
  email?: string | null;
  /**
   * The viewer's own `profiles.customer_portal_url`. Only the "plan" branch
   * uses it — /upload only ever reaches the free one and passes nothing. See
   * managePlanUrl for what happens when it's missing.
   */
  portalUrl?: string | null;
}) {
  const { t } = useI18n();

  // The denominator for wall→checkout. Fired only for the branch that offers
  // a price: the "plan" branch sends an existing subscriber to their billing
  // portal, which is not an upgrade being shown to anybody.
  //
  // First-party only. `upgrade_shown` has no Meta name, because seeing a price
  // is not an interest signal an ad account should be optimising towards.
  useFunnelOnce("upgrade_shown", kind === "free", { userId: userId ?? undefined });

  // A paid subscriber switching tiers goes through the customer portal, which
  // prorates. Sending them to a second checkout would charge them twice.
  if (kind === "plan") {
    return (
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <NewTabLink
          href={managePlanUrl(portalUrl)}
          className="rounded-full px-4 py-2 text-xs"
          style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}
        >
          {t("upload.switchToMax")}
        </NewTabLink>
        <span className="text-xs" style={{ color: S.muted }}>
          {t("upload.switchToMaxHint")}
        </span>
      </div>
    );
  }

  return (
    <>
      <div className="mt-3 flex gap-2 flex-wrap">
        <CheckoutLink
          plan="pro"
          userId={userId}
          email={email}
          className="rounded-full px-4 py-2 text-xs"
          style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}
        >
          {t("common.upgradePro")}
        </CheckoutLink>
        <CheckoutLink
          plan="max"
          userId={userId}
          email={email}
          className="rounded-full px-4 py-2 text-xs font-medium"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}
        >
          {t("common.upgradeMax")}
        </CheckoutLink>
      </div>
      {/* Under the buttons rather than beside them. These two appear the
          instant a quota refuses the work somebody is in the middle of, which
          is the furthest they will ever be from having read /upgrade — and the
          three questions that page answers are the ones a refusal raises. */}
      <CheckoutTrust className="mt-3" />
    </>
  );
}
