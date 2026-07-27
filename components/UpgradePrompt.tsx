"use client";

import { CHECKOUT_PRO, CHECKOUT_MAX, MANAGE_SUBSCRIPTION, checkoutWithUser } from "@/lib/checkout";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";

/**
 * The buttons that go under a "you've used all your free X" message.
 *
 * Shown only when a server quota is what refused the request — never for a rate
 * limit, which upgrading wouldn't lift. Offering an upgrade that doesn't fix the
 * thing in front of the student is worse than offering nothing.
 *
 * `userId` is threaded into the checkout URL because the Lemon Squeezy webhook
 * matches the purchase back to an account by that custom field. Without it the
 * payment succeeds and the plan never changes, so the fallback to a bare
 * checkout link is genuinely a last resort rather than an equivalent path.
 */
export function UpgradePrompt({
  kind,
  userId,
}: {
  /** "free" — out of a free allowance. "plan" — a paid plan's own cap. */
  kind: "free" | "plan";
  userId: string | null;
}) {
  const { t } = useI18n();

  // A paid subscriber switching tiers goes through the customer portal, which
  // prorates. Sending them to a second checkout would charge them twice.
  if (kind === "plan") {
    return (
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <a
          href={MANAGE_SUBSCRIPTION}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-full px-4 py-2 text-xs"
          style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}
        >
          {t("upload.switchToMax")}
        </a>
        <span className="text-xs" style={{ color: S.muted }}>
          {t("upload.switchToMaxHint")}
        </span>
      </div>
    );
  }

  return (
    <div className="mt-3 flex gap-2 flex-wrap">
      <a
        href={userId ? checkoutWithUser(CHECKOUT_PRO, userId) : CHECKOUT_PRO}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded-full px-4 py-2 text-xs"
        style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}
      >
        {t("common.upgradePro")}
      </a>
      <a
        href={userId ? checkoutWithUser(CHECKOUT_MAX, userId) : CHECKOUT_MAX}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded-full px-4 py-2 text-xs font-medium"
        style={{ border: `1px solid ${S.border}`, color: S.accent }}
      >
        {t("common.upgradeMax")}
      </a>
    </div>
  );
}
