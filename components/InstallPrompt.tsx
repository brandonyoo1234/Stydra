"use client";

import { useEffect, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import {
  canOfferInstall,
  clearStashedInstallEvent,
  installDismissed,
  isIOSAgent,
  onInstallOffer,
  rememberInstallDismissed,
  requestInstall,
  type BeforeInstallPromptEvent,
} from "@/lib/install-boot";

/**
 * "Install the app" banner shown on mobile browsers only.
 * - Chromium/Android: prompts with the `beforeinstallprompt` event caught by
 *   the head script in lib/install-boot.ts. It cannot be caught here — this
 *   component mounts a second into the page, and the event fires long before
 *   that and is never repeated.
 * - iOS Safari: shows Share → "Add to Home Screen" instructions (iOS has no
 *   install API).
 * Hidden when already running standalone or after the user dismisses it.
 */
export function InstallPrompt() {
  const { t } = useI18n();
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [show, setShow] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const offerable = canOfferInstall({
      dismissed: installDismissed(),
      standalone:
        window.matchMedia("(display-mode: standalone)").matches ||
        // iOS Safari exposes standalone on navigator
        (navigator as unknown as { standalone?: boolean }).standalone === true,
      width: window.innerWidth,
    });
    if (!offerable) return;

    const ios = isIOSAgent(navigator.userAgent);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot user-agent check; navigator does not exist on the server
    setIsIOS(ios);

    if (ios) {
      // No install event on iOS — show instructions after a short delay
      const t = setTimeout(() => setShow(true), 2500);
      return () => clearTimeout(t);
    }

    // Almost always already caught: this component mounts a second into the
    // page and the event arrives in the first hundred milliseconds.
    return onInstallOffer((e) => {
      if (installDismissed()) return; // dismissed after mount, in another tab
      setInstallEvent(e);
      setShow(true);
    });
  }, []);

  function dismiss() {
    setShow(false);
    rememberInstallDismissed();
  }

  async function install() {
    const e = installEvent;
    if (!e) return;
    // Spent the moment it is used: `prompt()` may only be called once, so a
    // second press — or a second mount — must not find it and offer a button
    // that does nothing.
    setInstallEvent(null);
    clearStashedInstallEvent();
    const outcome = await requestInstall(e);
    setShow(false);
    // A browser refusal is not a student dismissal. The event is spent for
    // this page load, but a later load must still be allowed to offer a fresh
    // one instead of remembering a choice nobody made.
    if (outcome === "dismissed") rememberInstallDismissed();
  }

  if (!show) return null;

  return (
    // A banner, not a dialog: nothing is behind it, focus is not moved into it
    // and Escape does not close it. Calling it a dialog told a screen reader to
    // expect all three.
    <div
      className="fixed inset-x-3 z-[55] rounded-2xl p-4 flex items-center gap-3 shadow-xl"
      style={{
        bottom: `calc(4.75rem + var(--safe-bottom))`,
        background: S.surface,
        border: `1px solid ${S.border}`,
        animation: "splashRise 0.4s cubic-bezier(0.22,1,0.36,1) both",
      }}
      role="region"
      aria-label={t("pwa.installStydra")}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- fixed 40px local icon in a transient banner; next/image adds no value at this size. */}
      <img src="/icon-192.png" alt="" className="h-10 w-10 rounded-xl shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold" style={{ color: S.text }}>{t("pwa.getTheApp")}</p>
        <p className="text-xs leading-snug" style={{ color: S.muted }}>
          {isIOS
            ? t("pwa.iosHint")
            : t("pwa.installHint")}
        </p>
      </div>
      {!isIOS && (
        <button
          onClick={install}
          className="btn-glow rounded-full px-4 py-2 text-xs shrink-0"
          style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}
        >
          {t("pwa.install")}
        </button>
      )}
      <button
        onClick={dismiss}
        aria-label={t("common.dismiss")}
        className="shrink-0 h-7 w-7 rounded-full flex items-center justify-center text-sm"
        style={{ color: S.muted, border: `1px solid ${S.border}` }}
      >
        <Icon name="x" size={16} weight={2} />
      </button>
    </div>
  );
}
