"use client";

import { useEffect, useRef, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { browserHintDismissed, rememberBrowserHintDismissed } from "@/lib/webview";
import { useInAppBrowser } from "@/lib/use-in-app-browser";

/**
 * "Open this in your browser", shown only inside Instagram's and Facebook's
 * in-app browsers.
 *
 * Why it exists is in `lib/webview.ts`: a webview is a throwaway session that
 * Google will not sign anyone in from, and this app's paid traffic arrives in
 * one. This is the honest half of the answer — there is no reliable way to
 * push an iOS visitor out of Meta's webview from inside it, so the offer is
 * the link itself, copied, with the address visible underneath in case the
 * clipboard is refused.
 *
 * Deliberately not a modal. Nobody arrived here to be told about browsers;
 * they arrived to see the demo, and everything below this line still works
 * exactly as it did. It is one dismissible strip above the page.
 */
export function BrowserHint() {
  const { t } = useI18n();
  const inApp = useInAppBrowser();
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState<CopyState>("idle");
  const [href, setHref] = useState("");
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- both reads need a browser; neither exists on the server
    setDismissed(browserHintDismissed());
    // The address bar is hidden in a webview, so this is the only place the
    // visitor can see what they would be opening. Without the query string:
    // what is in it here is a campaign tag, and a link somebody pastes to
    // themselves should not carry one.
    setHref(`${window.location.origin}${window.location.pathname}`);
  }, []);

  if (!inApp || dismissed) return null;

  async function copyLink() {
    reportCopy(copyTimer, setCopied, (await copyText(href)) ? "ok" : "failed");
  }

  function dismiss() {
    setDismissed(true);
    rememberBrowserHintDismissed();
  }

  return (
    <div
      role="region"
      aria-label={t("growth.webview.heading")}
      className="mx-auto mb-4 max-w-3xl rounded-2xl px-4 py-3"
      style={{ background: S.surface, border: `1px solid ${S.border}` }}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold" style={{ color: S.text }}>
            {t("growth.webview.heading")}
          </p>
          <p className="mt-1 text-xs leading-snug" style={{ color: S.muted }}>
            {t("growth.webview.body")}
          </p>
          {/* The fallback, and the reason the copy button is allowed to fail
              honestly: whatever the clipboard does, the address is on screen
              to be read or long-pressed. */}
          <p className="mt-2 break-all text-xs" style={{ color: S.accent }}>{href}</p>
        </div>
        <button
          onClick={dismiss}
          aria-label={t("common.dismiss")}
          className="h-7 w-7 shrink-0 rounded-full flex items-center justify-center"
          style={{ color: S.muted, border: `1px solid ${S.border}` }}
        >
          <Icon name="x" size={16} weight={2} />
        </button>
      </div>
      <button
        onClick={() => void copyLink()}
        className="btn-glow mt-3 w-full rounded-full px-5 py-2 text-xs font-semibold sm:w-auto"
        style={{ background: S.primary, color: S.primaryDark }}
      >
        {copied === "ok"
          ? t("pack.copied")
          : copied === "failed"
            ? t("pack.copyFailed")
            : t("growth.webview.copyLink")}
      </button>
    </div>
  );
}
