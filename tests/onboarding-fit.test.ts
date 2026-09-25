/**
 * Onboarding's second step, on the narrowest phone we still size for.
 *
 * Step 2 is built to show the subject box and the sample on the first screen at
 * 390×844. At 320 wide the headline, the sentence under it and both buttons each
 * wrap one line longer. In French and Portuguese that put the sample button at
 * y 812–856, below an 844 fold, measured in Chrome with Instagram's user agent.
 *
 * The cap icon over the step is decoration: it carries no word and no way in.
 * So it is the part that goes below 360px. That frees 48px (the 28px icon and
 * its 20px margin), and the French and Portuguese sample ends at 808. Measured
 * again across all ten locales at 390, 375, 360 and 320, every sample and
 * subject box sits inside 844, and no tap target is under 44px. At 360 and up
 * nothing moved; the icon is still there.
 *
 * What this pins is the part a type check cannot see: the icon is the only
 * thing on the step that a width takes away, and it is taken below 360, not
 * at every width and not at none.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/onboarding/page.tsx"));

test("the cap icon over step 2 is dropped below 360px and kept above it", () => {
  const icon = PAGE.indexOf('<Icon name="cap"');
  assert.ok(icon >= 0, "the step lost its icon, so this measurement no longer describes it");
  const wrapper = PAGE.lastIndexOf("<div", icon);
  const cls = /className="([^"]*)"/.exec(PAGE.slice(wrapper, icon))?.[1].split(/\s+/) ?? [];
  assert.ok(cls.includes("hidden"), "the icon is back at 320, and French puts the sample below the fold again");
  assert.ok(cls.includes("min-[360px]:flex"),
    "the icon no longer comes back at 360: every phone lost it, or it comes back at a width that still overflows");
  assert.ok(!cls.includes("flex"), "a bare `flex` beside `hidden` shows it at every width");
});

test("no other part of the step is hidden by width", () => {
  // Hiding the headline, the subject box or the sample at a width would fit
  // the screen by taking away the thing it was built to show.
  // `hidden` as a whole class, bare or behind a variant; not `overflow-hidden`.
  const widthHidden = [...PAGE.matchAll(/className="([^"]*)"/g)]
    .map((m) => m[1])
    .filter((c) => c.split(/\s+/).some((token) => /^(?:[^\s:]+:)*hidden$/.test(token)));
  assert.deepEqual(widthHidden, ["mb-5 hidden justify-center min-[360px]:flex"],
    "onboarding hides something else by width");
});
