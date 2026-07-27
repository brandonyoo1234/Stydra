/**
 * Shared S object using CSS custom properties.
 * Import this in every component instead of declaring a local S = { bg: "#..." } const.
 * Values update instantly when the data-theme attribute changes on <html>.
 *
 * Usage:
 *   import { S } from "@/lib/theme-tokens";
 *   <div style={{ background: S.bg, color: S.text }}>...</div>
 *   <div style={{ border: `1px solid ${S.border}` }}>...</div>   // ← also works
 */
export const S = {
  bg:          "var(--bg)",
  surface:     "var(--surface)",
  border:      "var(--border)",
  primary:     "var(--primary)",
  primaryDark: "var(--primary-dark)",
  text:        "var(--text)",
  muted:       "var(--muted)",
  accent:      "var(--accent)",
  /** Long-form body copy — see the note beside its definition in globals.css. */
  prose:       "var(--prose)",
} as const;
