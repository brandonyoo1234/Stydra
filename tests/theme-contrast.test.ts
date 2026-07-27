/**
 * Two things nothing else was checking.
 *
 * 1. Text has to be readable. `--muted` is the colour of almost every sentence
 *    on the site that isn't a heading, and it had been picked by eye: 3.8:1
 *    against the page in forest, 2.5:1 in ocean, dusk, ember and arctic. WCAG
 *    AA wants 4.5:1 for text at these sizes, and at 2.5:1 the ember and arctic
 *    body copy is a shade away from the background — the marketing pages that
 *    explain why to pay for this were the copy in question.
 *
 * 2. The palette is written down twice — as CSS custom properties in
 *    app/globals.css, which is what the browser renders with, and as a TS
 *    object in lib/themes.ts, which the theme picker and the pre-hydration
 *    favicon script read. Nothing tied them together, so fixing a colour in
 *    one and not the other was a silent half-fix.
 *
 * The ratios below are computed the way WCAG defines them (sRGB relative
 * luminance), against every background a token is actually painted on — which
 * includes `--surface-hover`, the lightest of them and therefore the one that
 * decides the answer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { THEMES, type ThemeName } from "../lib/themes";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

/** The CSS var block for one theme, as a map of custom property to hex. */
function cssVars(theme: ThemeName): Record<string, string> {
  const block = new RegExp(`\\[data-theme="${theme}"\\][^{]*\\{([^}]*)\\}`).exec(css);
  assert.ok(block, `app/globals.css has no [data-theme="${theme}"] block`);
  return Object.fromEntries(
    [...block[1].matchAll(/(--[\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map(([, k, v]) => [k, v.toUpperCase()])
  );
}

const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => channel(c / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `color-mix(in srgb, <fg> <pct>%, transparent)` over a background. */
function tint(fg: string, bg: string, pct: number): string {
  const [f, b] = [fg, bg].map((h) => parseInt(h.slice(1), 16));
  const mix = (shift: number) =>
    Math.round((((f >> shift) & 255) * pct + ((b >> shift) & 255) * (1 - pct)));
  return "#" + [16, 8, 0].map((s) => mix(s).toString(16).padStart(2, "0")).join("").toUpperCase();
}

const themeNames = Object.keys(THEMES) as ThemeName[];

for (const name of themeNames) {
  const theme = THEMES[name];
  const vars = cssVars(name);

  test(`${name}: globals.css and lib/themes.ts describe the same palette`, () => {
    for (const [token, prop] of [
      ["bg", "--bg"],
      ["surface", "--surface"],
      ["border", "--border"],
      ["primary", "--primary"],
      ["text", "--text"],
      ["muted", "--muted"],
      ["accent", "--accent"],
    ] as const) {
      assert.equal(
        vars[prop],
        theme[token].toUpperCase(),
        `${name}.${token} is ${theme[token]} in lib/themes.ts but ${vars[prop]} in app/globals.css`
      );
    }
  });

  /**
   * Every background `--muted` is painted on. The tint is the pill/chip
   * treatment used across the landing and comparison pages
   * (`color-mix(in srgb, var(--primary) 10%, transparent)` over the page).
   */
  const backgrounds = {
    "--bg": theme.bg,
    "--surface": theme.surface,
    "--surface-hover": vars["--surface-hover"] ?? theme.surface,
    "a 10% primary tint": tint(theme.primary, theme.bg, 0.1),
  };

  for (const [where, bg] of Object.entries(backgrounds)) {
    test(`${name}: body text is readable on ${where}`, () => {
      const ratio = contrast(theme.muted, bg);
      assert.ok(
        ratio >= 4.5,
        `${name}: --muted ${theme.muted} on ${bg} is ${ratio.toFixed(2)}:1, under the 4.5:1 normal-size text needs. Raise the lightness, keep the hue.`
      );
    });
  }

  test(`${name}: headings and links clear their thresholds`, () => {
    // --text carries headings and primary copy; --primary carries links, the
    // eyebrow labels and button text, all of which are large or bold.
    const worst = Object.values(backgrounds).reduce(
      (a, bg) => Math.min(a, contrast(theme.text, bg)),
      Infinity
    );
    assert.ok(worst >= 4.5, `${name}: --text is only ${worst.toFixed(2)}:1 at worst`);

    const primaryWorst = Object.values(backgrounds).reduce(
      (a, bg) => Math.min(a, contrast(theme.primary, bg)),
      Infinity
    );
    assert.ok(primaryWorst >= 3, `${name}: --primary is only ${primaryWorst.toFixed(2)}:1 at worst`);
  });

  test(`${name}: muted still reads as secondary, not as body`, () => {
    // The point of raising it was legibility, not promotion. If it ever gets
    // within striking distance of --text the hierarchy the page is built on
    // stops existing.
    const mutedRatio = contrast(theme.muted, theme.bg);
    const textRatio = contrast(theme.text, theme.bg);
    assert.ok(
      textRatio / mutedRatio >= 2,
      `${name}: --muted (${mutedRatio.toFixed(2)}:1) is too close to --text (${textRatio.toFixed(2)}:1) to read as secondary`
    );
  });
}
