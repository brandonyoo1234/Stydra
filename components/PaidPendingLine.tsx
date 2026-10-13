"use client";

import { useI18n } from "@/app/language-provider";
import { CopyEmail } from "@/components/CopyEmail";
import { S } from "@/lib/theme-tokens";

/**
 * What stands where a buy button would have, for an account that has paid.
 *
 * The home's own two sentences (`home.upgradePending`, and `home.upgradeLate`
 * with the address once the long wait has run out), because this is the same
 * fact on another screen. A `span`, since some of these buttons are links in
 * the middle of a paragraph, where a `p` may not go. No anchor, and nothing
 * that takes a press but the address.
 *
 * Settings, the profile and the walls draw two buttons side by side, and two
 * copies of one sentence side by side read as a fault. The second of two
 * adjacent ones is not displayed, which also keeps it from being read out
 * twice: `[[data-paid-pending]+&]` is "this, straight after another of these".
 * Buttons in different cards (/upgrade's Pro and Max) each keep theirs, so no
 * price is left with nothing under it.
 *
 * Its own file because components/CheckoutLink.tsx is in the first scripts of
 * every screen that sells anything, /upgrade among them, and this is drawn for
 * one hour of one account's life. The button fetches it when it is owed
 * (`lazy`), so the pages that never draw it do not carry it.
 */
export function PaidPendingLine({ late }: { late: boolean }) {
  const { t } = useI18n();
  return (
    <span role="status" data-paid-pending={late ? "late" : "pending"}
      className="inline-block max-w-full break-words text-sm font-semibold leading-relaxed [[data-paid-pending]+&]:hidden"
      style={{ color: S.text }}>
      {late ? t("home.upgradeLate") : t("home.upgradePending")}
      {late && (
        <span className="block">
          <CopyEmail className="inline-flex min-h-[44px] items-center break-all" style={{ color: S.accent }}
            words={{ ok: t("pack.copied"), failed: t("pack.copyFailed") }} />
        </span>
      )}
    </span>
  );
}
