"use client";

import { useEffect, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "stydra-install-dismissed";

/**
 * "Install the app" banner shown on mobile browsers only.
 * - Chromium/Android: uses the captured beforeinstallprompt event for a real
 *   one-tap install.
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
    try {
      if (localStorage.getItem(DISMISS_KEY)) return;
    } catch { /* private mode */ }

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      // iOS Safari exposes standalone on navigator
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) return;

    const mobile = window.innerWidth < 768;
    if (!mobile) return;

    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot user-agent check; navigator does not exist on the server
    setIsIOS(ios);

    if (ios) {
      // No install event on iOS — show instructions after a short delay
      const t = setTimeout(() => setShow(true), 2500);
      return () => clearTimeout(t);
    }

    const onPrompt = (e: Event) => {
      e.preventDefault();
      try {
        if (localStorage.getItem(DISMISS_KEY)) return; // dismissed after mount
      } catch { /* private mode */ }
      setInstallEvent(e as BeforeInstallPromptEvent);
      setShow(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  function dismiss() {
    setShow(false);
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch { /* private mode */ }
  }

  async function install() {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === "accepted") setShow(false);
    else dismiss();
  }

  if (!show) return null;

  return (
    <div
      className="fixed inset-x-3 z-[55] rounded-2xl p-4 flex items-center gap-3 shadow-xl"
      style={{
        bottom: `calc(4.75rem + var(--safe-bottom))`,
        background: S.surface,
        border: `1px solid ${S.border}`,
        animation: "splashRise 0.4s cubic-bezier(0.22,1,0.36,1) both",
      }}
      role="dialog"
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
        <span aria-hidden>✕</span>
      </button>
    </div>
  );
}
