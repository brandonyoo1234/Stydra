/**
 * /si's eyebrow stays on one line while Geist is still loading, so the hero
 * does not jump when it lands.
 *
 * At 390 px (a 350 px box) the Sinhala eyebrow measured 347.75 px in Geist and
 * 351.31 px in Geist's fallback, whose space is ~0.6 px wider: two lines, then
 * one, and everything under it moved up 18 px — the 0.016 layout shift w32 left
 * on /si for Sinhala readers. A -0.06em word-spacing puts both states inside
 * the box (346.3 / 342.7 px). Measured in macOS Chrome with an iOS UA only.
 *
 * The widths belong to this sentence, so the test pins it: a new eyebrow needs
 * remeasuring (scratch harness: the eyebrow's nowrap width with and without
 * Geist in its stack, against its box), not a copy of these numbers.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import si from "../lib/i18n/dictionaries/si";
import { src } from "./source-scan";

const FILE = "components/LocalizedLanding.tsx";

test("the hero eyebrow tightens its spaces for Sinhala, and only with word-spacing", () => {
  const code = src(FILE);
  const at = code.indexOf("{L.hero.eyebrow}");
  assert.ok(at > 0, `${FILE} no longer renders L.hero.eyebrow`);
  const tag = code.slice(code.lastIndexOf("<p", at), at);
  assert.match(tag, /className="label"/, "the hero eyebrow is no longer the .label paragraph this was measured on");
  assert.match(
    tag,
    /style=\{locale === "si" \? \{ wordSpacing: "-0\.06em" \} : undefined\}/,
    "the Sinhala eyebrow lost its word-spacing, so it wraps to two lines until Geist arrives and the hero jumps 18 px",
  );
  assert.doesNotMatch(tag, /letterSpacing/, "letter-spacing turns off the ligatures that join Sinhala conjuncts");
});

test("the eyebrow is still the sentence the widths were measured on", () => {
  assert.equal(
    si.landing.hero.eyebrow,
    "සටහන් → ෆ්ලෑෂ්කාඩ් + ප්‍රශ්නාවලියක් තත්පර 20කින් පමණ",
    "the Sinhala eyebrow changed: remeasure it with and without Geist at 390 px before keeping (or dropping) its word-spacing",
  );
});
