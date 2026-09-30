/**
 * /si's hero eyebrow carries no width tweak for one phone.
 *
 * w33 tried a -0.06em word-spacing on the Sinhala eyebrow, so that at 390 px
 * (a 350 px box) it fitted one line both before and after Geist arrives and
 * the hero stopped moving 18 px at ~2.7 s. It fixed 390 px and broke 375 px
 * (iPhone SE, 12/13 mini) and 384 px instead: on 375 px, si readers' CLS went
 * 0.0086 -> 0.0311 in 4 of 4 pairs, because once Noto Sans Sinhala lands
 * (~13 s on Slow 4G) the tightened line fits one line where it had drawn two,
 * and the hero moves up 15 px after the page is readable.
 *
 * The line sits within a few pixels of its box at iPhone widths, and each font
 * that arrives (Geist, then Noto Sans Sinhala) changes its width by a few
 * pixels. A spacing value only moves the width at which it flips from two
 * lines to one; it cannot remove it. A real fix has to make the hero
 * independent of the eyebrow's line count (for example reserving its second
 * line on narrow screens), measured at 360, 375, 384, 390, 393, 412 and
 * 430 px, not a nudge to the text.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src } from "./source-scan";

const FILE = "components/LocalizedLanding.tsx";

test("the hero eyebrow has no spacing nudge that moves its wrap to another width", () => {
  const code = src(FILE);
  const at = code.indexOf("{L.hero.eyebrow}");
  assert.ok(at > 0, `${FILE} no longer renders L.hero.eyebrow`);
  const tag = code.slice(code.lastIndexOf("<p", at), at);
  assert.match(tag, /className="label"/, "the hero eyebrow is no longer the .label paragraph this was measured on");
  assert.doesNotMatch(
    tag,
    /wordSpacing|letterSpacing|word-spacing|letter-spacing|tracking-/,
    "a spacing nudge on the eyebrow moves the width where it flips from two lines to one (w33: fixed 390 px, broke 375 and 384 px); make the hero independent of its line count instead",
  );
});
