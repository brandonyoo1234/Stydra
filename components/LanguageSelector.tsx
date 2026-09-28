"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/app/language-provider";
import { LOCALES, LOCALE_NAMES } from "@/lib/i18n";
import { useDropdownKeys } from "@/lib/use-dropdown-keys";
import { fpLabel, languageButtonLabel } from "@/lib/i18n/first-paint";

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
  firstPaint = false,
}: {
  variant?: "compact" | "full";
  align?: "start" | "end";
  /**
   * Marks the button's name for the first-paint script, on a page that runs
   * one (/auth; see lib/i18n/first-paint.ts), so a Sinhala reader's screen
   * reader does not announce "Language: English" until hydration.
   */
  firstPaint?: boolean;
}) {
  const { locale, setLocale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();
  const { triggerRef, listRef, close, onTriggerKeyDown } =
    useDropdownKeys<HTMLUListElement>(open, setOpen);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onTriggerKeyDown}
        // The compact variant is a globe and a caret, so with just the word
        // "Language" here there was nothing to say which language the site was
        // already in — the one thing someone reaching for this control needs.
        aria-label={languageButtonLabel(t("nav.language"), LOCALE_NAMES[locale])}
        {...(firstPaint ? fpLabel("nav.language") : {})}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        // A globe and a caret with no text, so the box is 30px tall: the 16px
        // globe, `py-1.5` and the border. The region grows from inside the
        // border, so `.tap` would make that 40; the tall variant makes it 52
        // without moving the box, which sits in every nav that draws it with
        // at least 12px clear above and below.
        className="relative tap tap-tall flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors"
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          color: "var(--text)",
        }}
      >
        <GlobeIcon />
        {variant === "full" && <span>{LOCALE_NAMES[locale]}</span>}
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden
          style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform var(--dur-fast) var(--ease-out)" }}>
          <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={t("nav.language")}
          className="pop absolute z-50 mt-2 min-w-[9rem] overflow-hidden py-1"
          style={{
            [align === "end" ? "right" : "left"]: 0,
          } as React.CSSProperties}
        >
          {LOCALES.map((l) => (
            // role="none" drops the list-item role. A listbox owns its options
            // directly, and an unexpected role in between is enough for a
            // screen reader to stop presenting these as the choices at all.
            <li key={l} role="none">
              <button
                type="button"
                role="option"
                aria-selected={l === locale}
                // Nine names in nine scripts. Without this each one is read in
                // the voice of whatever language the page is currently in,
                // which is how "සිංහල" comes out as a string of letter names.
                lang={l}
                onClick={() => {
                  setLocale(l);
                  close();
                }}
                className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors"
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
                  // Decorative — aria-selected already says which one is on.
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
