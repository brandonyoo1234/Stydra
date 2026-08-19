/**
 * How much room a string takes on a card, and where to cut one that takes too
 * much.
 *
 * `String.length` counts UTF-16 code units. It is not the number of characters
 * and it is not the width of them, and the share-link preview image was using
 * it for both: `headline.length > 90 ? headline.slice(0, 88) + "…"`. That
 * measure is right for exactly one alphabet, and the picture it produces is the
 * one thing about a shared pack a classmate sees before deciding whether to
 * open it — it is baked into a PNG, sitting in a group chat, and nothing about
 * it can be fixed after it is pasted.
 *
 * Three ways one number goes wrong across ten languages:
 *
 *  - A code unit is not a character. An emoji is two of them, and a pack called
 *    "📚 Biología celular…" cut at unit 88 can land between the halves of one —
 *    a lone surrogate, which is not a character at all and draws as a hollow
 *    box in the image.
 *  - A character is not a grapheme. Sinhala writes කො as ක plus a dependent
 *    vowel sign, Devanagari writes कि the same way, and Hangul can arrive as
 *    jamo. Cutting between a base letter and its vowel sign leaves the sign
 *    stranded on its own in front of the ellipsis — a mark no reader of that
 *    script would write, in a headline set at 68px.
 *  - A grapheme is not a column. A CJK ideograph is drawn about twice as wide
 *    as a Latin letter, so 90 of them is roughly 180 Latin letters' worth of
 *    headline: a Japanese or Chinese title that passes the check overflows the
 *    card it was measured for and runs off the bottom of the image.
 *
 * So width is counted in columns, and the cut is made between graphemes. Latin
 * is unaffected — one column each, one grapheme each — which is the point: the
 * measure that was already right for English stays right, and the nine other
 * languages stop being measured with it.
 */

import { graphemes } from "./i18n/format";

export { graphemes };

/**
 * Code points that take no room of their own: they are drawn onto the letter
 * before them, or they are not drawn at all.
 *
 * `Mn` and `Me` are the non-spacing and enclosing marks — Devanagari's matras
 * above the line, Sinhala's, Arabic's harakat, the accents behind "é" when it
 * arrives decomposed. `Cf` is the invisible machinery: zero-width joiners,
 * variation selectors, directional marks.
 *
 * Spacing marks (`Mc`) are deliberately not here. They do take room — but they
 * take it as part of the cluster they belong to, and the width of a cluster
 * below is the width of its widest part rather than the sum, so counting a
 * Sinhala consonant plus its spacing vowel sign as one column is exactly right
 * and counting it as two would not be.
 */
const ZERO_WIDTH = /^[\p{Mn}\p{Me}\p{Cf}]$/u;

/**
 * The ranges drawn at double width: East Asian Wide and Fullwidth, plus the
 * pictographs, which every font sets on a square em.
 *
 * Ranges rather than a property escape because `\p{East_Asian_Width=W}` is not
 * a thing JavaScript regexes can ask for — the property is not in the set
 * ECMAScript exposes.
 */
const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f], // Hangul Jamo, initial consonants
  [0x2e80, 0x303e], // CJK radicals, Kangxi, CJK symbols and punctuation
  [0x3041, 0x33ff], // Kana, Bopomofo, Hangul compatibility jamo, enclosed CJK
  [0x3400, 0x4dbf], // CJK Extension A
  [0x4e00, 0x9fff], // CJK Unified Ideographs
  [0xa000, 0xa4cf], // Yi
  [0xa960, 0xa97f], // Hangul Jamo Extended-A
  [0xac00, 0xd7a3], // Hangul syllables
  [0xf900, 0xfaff], // CJK compatibility ideographs
  [0xfe10, 0xfe19], // Vertical forms
  [0xfe30, 0xfe6f], // CJK compatibility forms, small form variants
  [0xff00, 0xff60], // Fullwidth ASCII
  [0xffe0, 0xffe6], // Fullwidth signs
  [0x1f300, 0x1f64f], // Misc symbols and pictographs, emoticons
  [0x1f680, 0x1f6ff], // Transport and map symbols
  [0x1f900, 0x1f9ff], // Supplemental symbols and pictographs
  [0x20000, 0x3fffd], // CJK Extensions B and beyond
];

/**
 * U+FE0F, written as an escape because it is invisible: a literal one in this
 * file would be a character nobody reviewing it could see.
 */
const EMOJI_PRESENTATION = "\uFE0F";

function codePointWidth(cp: number): number {
  for (const [lo, hi] of WIDE_RANGES) {
    if (cp >= lo && cp <= hi) return 2;
  }
  return 1;
}

/**
 * The columns one grapheme cluster occupies — the widest thing in it, never
 * the sum.
 *
 * A cluster is one drawn shape however many code points went into it: "é" is
 * one column whether it arrives precomposed or as e + U+0301, a Sinhala
 * consonant with its vowel sign is one, an emoji built from a joiner and four
 * pictographs is two rather than eight.
 */
export function graphemeWidth(cluster: string): number {
  // U+FE0F asks for the emoji rendering of whatever it follows, and an emoji is
  // drawn on a square em whatever the underlying character's own width is. It
  // is how ⚗️ and ⚖️ get to be pictures — both sit in a block full of
  // narrow symbols, and only the selector tells them apart from ⚗ and ⚖.
  if (cluster.includes(EMOJI_PRESENTATION)) return 2;
  let widest = 0;
  for (const ch of cluster) {
    if (ZERO_WIDTH.test(ch)) continue;
    widest = Math.max(widest, codePointWidth(ch.codePointAt(0)!));
  }
  // A cluster made of nothing but marks still has to advance the count, or a
  // string of them would be free and a budget could never be spent.
  return widest || 1;
}

/** The columns `text` occupies. */
export function displayWidth(text: string): number {
  let total = 0;
  for (const cluster of graphemes(text)) total += graphemeWidth(cluster);
  return total;
}

/**
 * The longest prefix of `text` that fits `max` UTF-16 code units, cut between
 * graphemes.
 *
 * The mismatched units are the point, and they are why this is not
 * `clampToWidth` with a different number. A budget spent on a screen is
 * counted in columns, because somebody is looking at it. A budget spent on a
 * filename is counted in code units, because nothing is: NTFS measures a name
 * in UTF-16 units and APFS and ext4 measure it in UTF-8 bytes, so a cap
 * written in characters is 80 of them on a Latin title and 240 bytes on a
 * Sinhala one — which is how a cap chosen to sit "well under any filesystem's
 * limit" quietly stops sitting under it.
 *
 * So how much room there is stays the machine's question in the machine's
 * unit, and only where the line falls is the reader's: whatever fits, fits in
 * whole characters. This cannot hand back the leading half of an emoji, or a
 * consonant that has lost the vowel sign it was written with.
 *
 * A first cluster that is already over budget yields "" rather than a piece of
 * it. Every caller of this has a fallback name, and a fallback beats half a
 * character.
 */
export function clipToUnits(text: string, max: number): string {
  if (max <= 0) return "";
  if (text.length <= max) return text;
  let kept = "";
  for (const cluster of graphemes(text)) {
    if (kept.length + cluster.length > max) break;
    kept += cluster;
  }
  return kept;
}

/** One column, and the reason `clampToWidth` can't spend the whole budget. */
const ELLIPSIS = "…";

/**
 * `text` if it fits `max` columns, otherwise as much of it as fits alongside an
 * ellipsis.
 *
 * The cut lands between graphemes, so nothing in the result is a piece of a
 * character. Trailing whitespace goes with the cut — "the mitochondrion …" is a
 * gap nobody typed.
 */
export function clampToWidth(text: string, max: number): string {
  if (max <= 0) return "";
  if (displayWidth(text) <= max) return text;
  const budget = max - 1;
  if (budget <= 0) return ELLIPSIS;
  let used = 0;
  let kept = "";
  for (const cluster of graphemes(text)) {
    const w = graphemeWidth(cluster);
    if (used + w > budget) break;
    used += w;
    kept += cluster;
  }
  return kept.replace(/\s+$/u, "") + ELLIPSIS;
}
