/**
 * The two image roles a theme has, and why they must not be swapped.
 *
 * `logo` is the display mark: 512x512, painted at 140px on the splash and 36px
 * in the nav, and always through next/image, which re-encodes it down to the
 * size actually asked for. `icon` is the favicon: fetched by the browser on
 * every page load, painted at 16-32px, and served as-is because a <link
 * rel="icon"> goes nowhere near the image optimizer.
 *
 * app/theme-provider swapped one for the other, so a returning visitor pulled
 * a 126 KB display asset down to draw a tab icon. Nothing typed catches that —
 * both fields are strings, and both files exist — so the sizes are the test.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { THEMES } from "../lib/themes";

/** Comfortably above every icon we ship and far below every logo. */
const FAVICON_CEILING = 32 * 1024;

const size = (file: string) => statSync(new URL(`../public/${file}`, import.meta.url)).size;

for (const [name, theme] of Object.entries(THEMES)) {
  test(`${name}: both images exist and the favicon is the small one`, () => {
    const icon = size(theme.icon);
    const logo = size(theme.logo);
    assert.ok(
      icon < FAVICON_CEILING,
      `${theme.icon} is ${icon} bytes — too big to hand a browser as a favicon`
    );
    // Not just "smaller": if these ever converge, one of them is the wrong file.
    assert.ok(icon * 2 < logo, `${theme.icon} (${icon}) should be far smaller than ${theme.logo} (${logo})`);
  });
}

test("no two themes share an image", () => {
  const themes = Object.values(THEMES);
  for (const field of ["logo", "icon"] as const) {
    const files = themes.map((t) => t[field]);
    assert.equal(
      new Set(files).size,
      files.length,
      `two themes point at the same ${field} — switching theme would look like nothing happened`
    );
  }
});
