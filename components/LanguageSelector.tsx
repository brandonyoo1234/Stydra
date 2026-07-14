"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/app/language-provider";
import { LOCALES, LOCALE_NAMES, LOCALE_FLAGS } from "@/lib/i18n";

/**
 * Compact language switcher. `variant="compact"` shows just the flag (for the
 * sidebar rail / landing nav); `variant="full"` shows flag + name (for settings).
 */
export default function LanguageSelector({
  variant = "compact",
  align = "end",
}: {
  variant?: "compact" | "full";
  align?: "start" | "end";
}) {
  const { locale, setLocale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t("nav.language")}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full px-3 py-2 text-sm font-medium transition-colors"
        style={{
          background: "color-mix(in srgb, var(--primary) 8%, var(--bg))",
          border: "1px solid color-mix(in srgb, var(--primary) 18%, transparent)",
          color: "var(--fg)",
        }}
      >
        <span aria-hidden className="text-base leading-none">
          {LOCALE_FLAGS[locale]}
        </span>
        {variant === "full" && <span>{LOCALE_NAMES[locale]}</span>}
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden
          style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .18s" }}>
          <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <ul
          role="listbox"
          className="absolute z-50 mt-2 min-w-[10rem] overflow-hidden rounded-2xl py-1 shadow-xl"
          style={{
            [align === "end" ? "right" : "left"]: 0,
            background: "var(--card)",
            border: "1px solid color-mix(in srgb, var(--primary) 16%, transparent)",
          } as React.CSSProperties}
        >
          {LOCALES.map((l) => (
            <li key={l}>
              <button
                type="button"
                role="option"
                aria-selected={l === locale}
                onClick={() => {
                  setLocale(l);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors"
                style={{
                  background:
                    l === locale
                      ? "color-mix(in srgb, var(--primary) 12%, transparent)"
                      : "transparent",
                  color: "var(--fg)",
                }}
              >
                <span aria-hidden className="text-base leading-none">{LOCALE_FLAGS[l]}</span>
                <span className="flex-1">{LOCALE_NAMES[l]}</span>
                {l === locale && (
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                    <path d="M2.5 7.5L5.5 10.5L11.5 3.5" stroke="var(--primary)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
