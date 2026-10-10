/**
 * Whether a string can be drawn on a link-preview card at all.
 *
 * The share card (app/share/[share_id]/opengraph-image.tsx) is rendered by
 * Satori through next/og, with no font files of our own. Satori has a Latin
 * face built in and, for a handful of languages, fetches a Noto subset from
 * Google Fonts at render time. What it does not have is a shaping engine: it
 * lays glyphs out one after another in the order they are stored. That is
 * enough for Latin, Greek, Cyrillic, and for Chinese, Japanese and Korean,
 * whose characters stand alone. It is not enough for anything else, and a
 * render of one pack title per script on a3dfa02 showed exactly how:
 *
 *   - Sinhala, Gujarati, Gurmukhi, Oriya, Lao, Myanmar, Khmer, Tibetan,
 *     Armenian, Georgian, Ethiopic: no font is fetched, every letter is a box.
 *     A Sinhala student's pack reached a WhatsApp group as a row of rectangles.
 *   - Devanagari, Bengali, Tamil, Telugu, Kannada, Malayalam: the glyphs load
 *     but the vowel signs that are written before their consonant are drawn
 *     after it, and conjuncts fall apart into a letter and a visible virama —
 *     "विज्ञान" comes out as "वजि्ञान". Readable to nobody who reads Hindi.
 *   - Thai: the tone mark sits on top of the vowel above it instead of over
 *     it, so "ที่", the most common word in the language, loses its tone mark.
 *   - Hebrew is drawn left to right, backwards. Arabic is worse: Satori's
 *     Arabic ligature step throws, the route answers 500, and the link gets no
 *     preview image at all.
 *
 * So this is an allow-list, not a list of the scripts known to break. A script
 * nobody has rendered is one nobody has seen come out right, and the cost of
 * guessing wrong the other way is small: the card still goes out, it just
 * pitches Stydra instead of naming the pack — and the link preview's own title
 * line, which the phone shapes with its own fonts, still carries the name.
 *
 * Common (digits, punctuation, spaces, emoji) and Inherited (combining accents,
 * the joiners) belong to no script of their own and never decide anything.
 */
const DRAWABLE =
  /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Common}\p{Script=Inherited}]*$/u;

/** True when `text` holds a character the preview card cannot draw legibly. */
export function needsScriptFallback(text: string): boolean {
  return !DRAWABLE.test(text);
}

/**
 * The signs Unicode counts as pictographs that the card's built-in face has a
 * glyph for, so Satori draws them as text and asks nobody: © ® ™, the arrows
 * ↔ ↕ ↖ ↗ ↘ ↙ ↩ ↪, and ▶ ◀. "AP® Biology" and "Na+ ↔ K+" keep theirs.
 */
const TEXT_SIGN = String.raw`\u00A9\u00AE\u2122\u2194-\u2199\u21A9\u21AA\u25B6\u25C0`;

/**
 * Every character that is an emoji or part of one: the pictographs, the two
 * regional indicators that make a flag, the skin tones, the tag characters of
 * a subdivision flag, both variation selectors, the joiner that makes a family
 * out of four people, and the keycap mark — which goes while its digit stays,
 * so "3️⃣" is "3". The joiner goes only where it touches one of the others:
 * between two letters it is Sinhala's and Devanagari's own, and a name with no
 * emoji must come back untouched.
 *
 * Both selectors, U+FE0F (draw it in colour) and U+FE0E (draw it as text): the
 * plain heart a Japanese or Korean keyboard offers is the heart + U+FE0E. Left
 * behind after its heart, U+FE0E is a box in the headline and a request to
 * Google Fonts; left after a sign that stays, "©" + U+FE0E is to Satori one
 * emoji again and the card is back to asking jsdelivr for a9-fe0e.svg.
 */
const EMOJI = new RegExp(
  String.raw`\u200D*(?:(?![${TEXT_SIGN}])\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}\uFE0E\uFE0F\u20E3])\u200D*`,
  "gu",
);

/**
 * `text` with its emoji taken out and the words closed up.
 *
 * The card must not draw one. Satori has no emoji font, so next/og fetches
 * each emoji's picture from cdn.jsdelivr.net (Twemoji 14.0.2) while it renders
 * — and awaits that fetch outside any try. "Biology 🧬 finals" rendered with
 * the fetch stubbed showed the three ways it goes: the CDN refuses and the
 * render throws, so the link has no picture; it never answers and the render
 * never finishes; it answers 404, as it does for every emoji newer than that
 * Twemoji, and the title is drawn with a hole in it. A title with no emoji
 * makes no such call, and lib/og-card.tsx already states the rule: no network
 * fetch decides whether a preview exists.
 *
 * So the emoji is not on the picture. It is still in the preview's title line,
 * which the reader's own phone draws with its own font.
 *
 * A name with no emoji in it comes back exactly as it went in. One that had
 * some loses the spaces they stood between, and one with no letter or digit
 * left ("🔥 — 🔥") comes back empty, so the caller draws its fallback headline
 * rather than a dash.
 */
export function withoutEmoji(text: string): string {
  const kept = text.replace(EMOJI, "");
  if (kept === text) return text;
  const plain = kept.replace(/\s+/g, " ").trim();
  return /[\p{L}\p{N}]/u.test(plain) ? plain : "";
}
