"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/app/language-provider";
import { LOCALES, LOCALE_NAMES } from "@/lib/i18n";

/** A small globe mark — signals "language" without relying on flag emojis. */
function GlobeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c2.6 2.6 3.6 5.9 3.6 9s-1 6.4-3.6 9c-2.6-2.6-3.6-5.9-3.6-9S9.4 5.6 12 3z" />
    </svg>
  );
}

/**
 * Language switcher. `variant="compact"` shows a globe + caret (for navs);
 * `variant="full"` shows globe + current language name (for settings).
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
          color: "var(--text)",
        }}
      >
        <GlobeIcon />
        {variant === "full" && <span>{LOCALE_NAMES[locale]}</span>}
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden
          style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .18s" }}>
          <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <ul
          role="listbox"
          className="absolute z-50 mt-2 min-w-[9rem] overflow-hidden rounded-2xl py-1 shadow-xl"
          style={{
            [align === "end" ? "right" : "left"]: 0,
            background: "var(--surface)",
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
                  color: "var(--text)",
                }}
              >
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
