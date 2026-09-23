"use client";

import { managePlanIsFallback } from "@/lib/checkout";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";

/**
 * The sentence that tells a paying reader what to do when "Manage subscription"
 * lands them on Lemon Squeezy's order-lookup form instead of their portal.
 *
 * Every manage-plan link on the site resolves through `managePlanUrl`, which
 * falls back to that form whenever the stored portal URL is missing or its
 * signature has aged out — and Lemon Squeezy signs those for about a day while
 * only a subscription event replaces one, so the fallback is what almost every
 * press gets. The form asks for an email and mails back a sign-in link; a
 * reader who arrived expecting the "Change plan" button our own copy names has
 * no way to know that. See `managePlanIsFallback`.
 *
 * It lived inline on /settings and /upgrade and nowhere else, so eight other
 * links — the switch-to-Max buttons, the cancel-before-you-delete line, the
 * footer on /profile — sent people to the same form with nothing to read. One
 * component so the condition and the sentence are decided once and each screen
 * only chooses where it sits.
 *
 * Renders nothing when the link goes somewhere that works.
 */
export function BillingHint({
  portalUrl,
  className = "mt-3 text-xs",
}: {
  portalUrl?: string | null;
  className?: string;
}) {
  const { t } = useI18n();
  if (!managePlanIsFallback(portalUrl)) return null;
  return (
    <p className={className} style={{ color: S.muted }}>
      {t("settings.billingHint")}
    </p>
  );
}
