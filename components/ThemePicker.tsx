"use client";

import { useId, useState } from "react";
import { THEMES, type ThemeName } from "@/lib/themes";
import { useTheme } from "@/app/theme-provider";
import { useI18n } from "@/app/language-provider";
import { useDropdownKeys } from "@/lib/use-dropdown-keys";
import { Icon } from "@/components/Icon";

export function ThemePicker({ dropUp = false }: { dropUp?: boolean }) {
  const { theme, setTheme, ready } = useTheme();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const listId = useId();

  // The one place this control reads the theme out of React, and it is gated.
  //
  // Until `ready`, `theme` is DEFAULT_THEME — not the student's theme, the one
  // the server had to pick, a saved theme being in localStorage where a server
  // has never been. The *page* is not guessing over that window: the head
  // script in lib/theme-boot puts the saved theme on `data-theme` before the
  // first paint. So a student who chose Ocean opens a blue app, and this pill
  // spent the whole of hydration — the first frame through however many
  // seconds a phone takes to run the bundle, on every single page load — being
  // a green dot named "Switch theme: Forest".
  //
  // `shown` is null while React is still guessing, and everything below that
  // names, marks or ticks a theme comes from it: nothing named beats the wrong
  // name. What does not wait is the colour, which is read from CSS off the
  // attribute the script set — the one copy of the theme that was never wrong.
  const shown = ready ? theme : null;

  // Arrow keys, Home/End, Escape-back-to-the-trigger. Shared with
  // LanguageSelector, the sibling dropdown in the same nav, because the two
  // had already drifted: this one restored focus on Escape and that one
  // didn't, and neither answered an arrow key despite both announcing
  // themselves as a listbox.
  const { triggerRef, listRef, close, onTriggerKeyDown } =
    useDropdownKeys<HTMLDivElement>(open, setOpen);

  return (
    <div className="relative">
      {/* Trigger pill */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onTriggerKeyDown}
        // Which theme is on, not just "Switch theme" — on mobile the trigger is
        // a coloured dot and an emoji, so the label is the only way to know.
        // Once there is a theme to name: a name is the half of this label that
        // can be wrong, and "Switch theme" alone is still the whole control.
        aria-label={shown ? `${t("themes.switchAria")}: ${t(`themes.${shown}`)}` : t("themes.switchAria")}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer"
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          color: "var(--text)",
        }}
      >
        {/* From CSS, not from THEMES: --primary hangs off the same data-theme
            the head script settled before the first paint, so this dot is the
            page's own colour from the first frame and never has to wait.

            The dot is 12px inside a 16px slot so that this pill and the
            language pill beside it are the same height. Measured, not guessed:
            the globe next door is 16px, and without the slot this trigger came
            out 26px against its neighbour's 30px on a phone — two controls in
            one row, four pixels apart, which is the kind of thing that reads as
            careless without ever being noticed as a bug. */}
        <span className="grid h-4 w-4 shrink-0 place-items-center">
          <span
            className="h-3 w-3 rounded-full transition-colors"
            style={{ background: "var(--primary)", transitionDuration: "var(--dur-base)" }}
          />
        </span>
        {/* The label is hidden on a phone, where the dot and the caret are the
            whole control. It used to be the dot plus the theme's emoji, which is
            two marks for one thing and the second was drawn by the phone
            rather than by us. */}
        <span className="hidden sm:inline">{t("themes.label")}</span>
        {/* Without this the phone gets a coloured dot and nothing else, which
            reads as a status light rather than a control — a thing telling you
            the app is fine, not a thing you can press. The caret is the same
            one the language pill uses, and it turns over on open for the same
            reason. */}
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden
          className="shrink-0"
          style={{
            transform: open ? "rotate(180deg)" : "none",
            transition: "transform var(--dur-fast) var(--ease-out)",
          }}>
          <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5"
            strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {/* Backdrop — mouse dismissal only; the keyboard is handled by the hook. */}
      {open && (
        <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden />
      )}

      {/* Popover — opens upward in the bottom nav so it isn't pushed off-screen */}
      {open && (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={t("themes.switchAria")}
          className={`pop absolute right-0 z-50 w-44 p-1 ${dropUp ? "bottom-12" : "top-10"}`}
        >
          {/* `def` not `t` — the i18n `t` is in scope here and must not be shadowed. */}
          {(Object.entries(THEMES) as [ThemeName, (typeof THEMES)[ThemeName]][]).map(
            ([key, def]) => {
              const active = shown === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    setTheme(key);
                    close();
                  }}
                  className="w-full flex min-h-11 items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition cursor-pointer"
                  // --text, not --muted, for the four that are not on. They
                  // are the choices; --muted is the colour this app uses for
                  // supporting text, and four theme names in it read as four
                  // options that are unavailable. The one that is on is already
                  // marked three times over — its own hue, a filled background,
                  // a ring and a tick — so the others do not have to be dimmed
                  // to make it findable.
                  style={{
                    background: active ? "var(--bg)" : "transparent",
                    color: active ? def.primary : "var(--text)",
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
                  <span className="font-medium">{t(`themes.${key}`)}</span>
                  {active && (
                    // Decorative — aria-selected already announces the state,
                    // so leaving this readable would just say "tick" twice.
                    <Icon name="check" size={15} weight={2.25}
                      className="ml-auto" style={{ color: def.primary }} />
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
