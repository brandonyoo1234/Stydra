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
