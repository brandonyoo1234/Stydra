"use client";

import Link from "next/link";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { DISCOUNT_PERCENT } from "@/lib/checkout";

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
export function CheckoutTrust({ className = "mt-4" }: { className?: string }) {
  const { t } = useI18n();

  // One translated sentence with two holes, split so each hole becomes a link
  // in the reader's own word order. Same shape as app/upgrade/page.tsx and
  // app/auth/page.tsx, deliberately: three copies of a split is worse than
  // three copies of a paragraph, and this is the file that removes two of them
  // from the surfaces below.
  const trustLine = t("upgrade.paymentTrust").split(/(\{terms\}|\{privacy\})/).map((part, i) =>
    part === "{terms}" ? (
      <Link key={i} href="/terms" className="underline transition hover:opacity-70" style={{ color: S.muted }}>{t("auth.termsOfService")}</Link>
    ) : part === "{privacy}" ? (
      <Link key={i} href="/privacy" className="underline transition hover:opacity-70" style={{ color: S.muted }}>{t("auth.privacyPolicy")}</Link>
    ) : (
      <span key={i}>{part}</span>
    ),
  );

  return (
    <div className={className}>
      <p className="text-xs leading-relaxed" style={{ color: S.muted }}>{t("upgrade.trustShort")}</p>
      <p className="mt-1.5 text-xs leading-relaxed" style={{ color: S.muted }}>{trustLine}</p>
      {DISCOUNT_PERCENT > 0 && (
        <p className="mt-1.5 text-xs" style={{ color: S.primary }}>{t("upgrade.discountLine", { percent: DISCOUNT_PERCENT })}</p>
      )}
    </div>
  );
}
