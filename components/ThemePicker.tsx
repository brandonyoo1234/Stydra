"use client";

import { useState } from "react";
import { THEMES, type ThemeName } from "@/lib/themes";
import { useTheme } from "@/app/theme-provider";
import { useI18n } from "@/app/language-provider";

export function ThemePicker({ dropUp = false }: { dropUp?: boolean }) {
  const { theme, setTheme } = useTheme();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const current = THEMES[theme];

  return (
    <div className="relative">
      {/* Trigger pill */}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label={t("themes.switchAria")}
        className="flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition cursor-pointer"
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          color: "var(--accent)",
        }}
      >
        <span
          className="h-3 w-3 rounded-full shrink-0 transition-all"
          style={{ background: current.primary }}
        />
        <span className="hidden sm:inline">{t("themes.label")}</span>
        <span className="sm:hidden">{current.emoji}</span>
      </button>

      {/* Backdrop */}
      {open && (
        <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
      )}

      {/* Popover — opens upward in the bottom nav so it isn't pushed off-screen */}
      {open && (
        <div
          className={`absolute right-0 z-50 w-44 rounded-2xl p-1.5 shadow-xl ${dropUp ? "bottom-12" : "top-10"}`}
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
          }}
        >
          {/* `def` not `t` — the i18n `t` is in scope here and must not be shadowed. */}
          {(Object.entries(THEMES) as [ThemeName, (typeof THEMES)[ThemeName]][]).map(
            ([key, def]) => {
              const active = theme === key;
              return (
                <button
                  key={key}
                  onClick={() => {
                    setTheme(key);
                    setOpen(false);
                  }}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition cursor-pointer"
                  style={{
                    background: active ? "var(--bg)" : "transparent",
                    color: active ? def.primary : "var(--muted)",
                  }}
                >
                  {/* Color dot with active ring */}
                  <span
                    className="h-4 w-4 rounded-full shrink-0"
                    style={{
                      background: def.primary,
                      boxShadow: active
                        ? `0 0 0 2px var(--bg), 0 0 0 4px ${def.primary}`
                        : "none",
                    }}
                  />
                  <span className="font-medium">
                    {def.emoji} {t(`themes.${key}`)}
                  </span>
                  {active && (
                    <span className="ml-auto text-xs" style={{ color: def.primary }}>
                      ✓
                    </span>
                  )}
                </button>
              );
            }
          )}
        </div>
      )}
    </div>
  );
}
