/**
 * The link-preview cards are the only thing we ship that nobody on the team
 * ever looks at. They are generated on a server route, rendered by Satori, and
 * seen for the first time inside somebody else's Reddit thread — so the two
 * ways they break are both silent:
 *
 * 1. A headline or a chip row too wide for the 1200px frame. Satori does not
 *    wrap, does not shrink and does not warn; the words just run off the edge
 *    and the card goes out with half a sentence on it.
 * 2. A non-ASCII character. No font is loaded for these images (deliberately —
 *    see lib/og-card.tsx), so the built-in face is all there is, and a curly
 *    quote pasted in from a design doc renders as tofu.
 *
 * Both are caught here, from the same numbers the renderer lays out with.
 *
 * This file is why the copy lives in lib/og-copy.ts rather than inline in the
 * six route files: a .ts module can be imported and checked, six .tsx modules
 * that each construct an ImageResponse cannot.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CARD_INNER_WIDTH,
  CHAR_WIDTH_RATIO,
  OG_CARDS,
  chipRowWidth,
  headlineFontSize,
} from "../lib/og-copy";
import { PUBLIC_PAGES } from "../lib/public-pages";
import { DEFAULT_LOCALE, LOCALES, localeHomePath } from "../lib/i18n/config";

const cards = Object.entries(OG_CARDS);

/**
 * The header row before the eyebrow starts: the 56px badge, the "Stydra"
 * wordmark at 40px, and the gaps between them.
 */
const HEADER_PREFIX = 56 + 18 + 114 + 18 + 12;
/** Eyebrow is 22px uppercase with 4px of tracking. */
const EYEBROW_CHAR = 22 * 0.57 + 4;

test("every public page in the sitemap has a card", () => {
  // Read from PUBLIC_PAGES rather than restating it, so a page added to the
  // sitemap tomorrow is checked here without anyone remembering to come back.
  // The two legal pages are exempt: they fall back to the site-wide card set in
  // app/layout.tsx, and nobody shares a privacy policy into a group chat.
  const LEGAL = ["/privacy", "/terms"];
  // The translated landing pages are exempt for the reason stated at the top of
  // this file: no font is loaded for these images, so the built-in face is all
  // there is, and it has no glyphs for Devanagari, Han, Hangul or Sinhala. A
  // card generated for `/hi` or `/ja` would be a row of tofu — strictly worse
  // than the English site card they fall back to, which at least says what the
  // product is. Shipping fonts for six scripts to draw ten variants of one
  // image is not a trade worth making; a shared `/es` link unfurls with the
  // English card and the Spanish `<title>` beside it.
  const TRANSLATED = LOCALES.filter((l) => l !== DEFAULT_LOCALE).map(localeHomePath);
  const exempt = new Set([...LEGAL, ...TRANSLATED]);
  const wantCards = PUBLIC_PAGES.map((p) => p.path).filter((p) => !exempt.has(p));
  assert.ok(wantCards.length >= 6, `only ${wantCards.length} pages want a card`);
  for (const route of wantCards) {
    assert.ok(route in OG_CARDS, `${route} has no entry in OG_CARDS`);
  }
});

for (const [route, card] of cards) {
  test(`${route}: everything drawn is ASCII`, () => {
    // `alt` is exempt — it goes into a meta tag, not into the image.
    const drawn = [card.eyebrow, ...card.headline, ...card.chips];
    for (const text of drawn) {
      const bad = [...text].filter((ch) => ch.charCodeAt(0) > 126 || ch.charCodeAt(0) < 32);
      assert.deepEqual(
        bad,
        [],
        `${route}: ${JSON.stringify(text)} contains ${JSON.stringify(bad.join(""))}, which has no glyph in the built-in font`
      );
    }
  });

  test(`${route}: the headline fits the frame`, () => {
    const fontSize = headlineFontSize(card.headline);
    for (const line of card.headline) {
      const width = line.length * CHAR_WIDTH_RATIO * fontSize;
      assert.ok(
        width <= CARD_INNER_WIDTH,
        `${route}: "${line}" is about ${Math.round(width)}px at ${fontSize}px — ${CARD_INNER_WIDTH}px is all there is. Shorten it or add a rung to headlineFontSize().`
      );
    }
  });

  test(`${route}: the chip row fits on one line`, () => {
    // Satori's flex row does not wrap here, so an overlong row is simply cut
    // off at the right edge of the image.
    const width = chipRowWidth(card.chips);
    assert.ok(
      width <= CARD_INNER_WIDTH,
      `${route}: chips are about ${Math.round(width)}px wide, over the ${CARD_INNER_WIDTH}px available`
    );
    assert.ok(card.chips.length >= 2 && card.chips.length <= 4, `${route}: 2-4 chips, got ${card.chips.length}`);
  });

  test(`${route}: the eyebrow fits beside the wordmark`, () => {
    const width = HEADER_PREFIX + card.eyebrow.length * EYEBROW_CHAR;
    assert.ok(
      width <= CARD_INNER_WIDTH,
      `${route}: the header row is about ${Math.round(width)}px wide, over ${CARD_INNER_WIDTH}px`
    );
  });

  test(`${route}: alt says something specific`, () => {
    // The default here would be the site tagline on every card, which is what
    // a screen reader and an image search both get instead of the page.
    assert.ok(card.alt.length >= 20, `${route}: alt text is too thin to be useful`);
    if (route !== "/") {
      assert.notEqual(card.alt, OG_CARDS["/"].alt, `${route}: alt is still the homepage's`);
    }
  });
}
