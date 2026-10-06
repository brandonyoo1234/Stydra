import { LOCALES, type Locale } from "@/lib/i18n/config";

/**
 * Whether a paste is the sample notes — the four paragraphs about
 * photosynthesis the product ships in every language — so that running them
 * never costs a model call.
 *
 * Those paragraphs already have their pack, written out in lib/demo-packs, and
 * most of the packs new accounts make are exactly that pack. /try's "Use
 * sample notes" and onboarding's ready-made pack never reached a model. What
 * still did was the same text arriving by another road: copied from beside
 * the landing page's example (components/ExamplePack.tsx), pasted from another
 * locale's page, pasted with the line breaks or spacing a phone's clipboard
 * changes, or pasted into /upload by a signed-in student — the most expensive
 * route there is, for a pack we already hold. Each of those was a full
 * Anthropic run of text we wrote.
 *
 * Exact after normalisation, and nothing looser. Changing one word makes it
 * the student's own text, and their own text is always a real run: this must
 * never answer "the sample" for notes somebody wrote.
 *
 * Two answers, for two kinds of caller:
 *
 *   - `sampleNotesLocale` is synchronous and carries no prose. It compares a
 *     fingerprint of the normalised paste against SAMPLE_FINGERPRINTS below,
 *     so /try and /upload can ask on a press, and /try's stash effect on every
 *     keystroke, without pulling ten languages of paragraphs into a page
 *     bundle (see the note at the top of lib/demo-packs/sample-notes.ts).
 *   - `matchSampleNotes` is for the server. It takes the fingerprint's answer
 *     as a candidate and then compares the normalised paste with that
 *     locale's real text, so a hash collision cannot turn a stranger's notes
 *     into our pack on the route that decides whether the model runs.
 *
 * tests/sample-match.test.ts recomputes the table from the texts themselves,
 * so a translator's fix to any sample fails the suite instead of quietly
 * sending that locale's sample back to the model.
 */

/** Curly and low-9 quotes, single and double, and the prime marks a keyboard substitutes. */
const SINGLE_QUOTES = /[\u2018\u2019\u201A\u201B\u2032]/g;
const DOUBLE_QUOTES = /[\u201C\u201D\u201E\u201F\u2033]/g;

/**
 * The paste with everything a clipboard, a phone or a word processor changes
 * without the writer changing a word taken out: Unicode composed to NFC,
 * curly quotes made straight, and every run of whitespace — CRLF, a blank line
 * between paragraphs, a trailing space, a no-break or ideographic space — made
 * one space, then trimmed.
 *
 * Nothing else. Case, punctuation, dashes and the zero-width joiners Sinhala
 * is spelled with are kept, because each of those is a character somebody
 * typed.
 */
export function normaliseNotes(text: string): string {
  return text
    .normalize("NFC")
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A 53-bit fingerprint of the normalised text, as hex (cyrb53: two 32-bit
 * multiply-xorshift lanes over UTF-16 code units). Not a security boundary —
 * the server confirms against the real text — only a way to recognise ten
 * known strings without shipping them. Two unrelated pastes share one with a
 * chance of about one in nine quadrillion.
 */
export function notesFingerprint(text: string): string {
  const s = normaliseNotes(text);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

/**
 * Each locale's sample notes, by fingerprint. English is EN_SAMPLE_NOTES in
 * lib/demo-packs/sample-notes.ts; the rest are `sampleNotes` in
 * lib/demo-packs/<locale>.ts. Held as literals so no page has to load the
 * paragraphs to recognise them; tests/sample-match.test.ts is what keeps them
 * true.
 *
 * Editing a sample means three things, not one: the new fingerprint here, the
 * old one moved to LEGACY_SAMPLE_FINGERPRINTS below, and the old text added to
 * lib/demo-packs/sample-notes-legacy.ts.
 */
export const SAMPLE_FINGERPRINTS: Readonly<Record<string, Locale>> = {
  "1ac516c980acc6": "en",
  "f3ddd1e1529b5": "es",
  "113545dea0d0ae": "fr",
  "f44ddc675fda0": "pt",
  "13dda7c2a0cb78": "de",
  "10cdad71e3b0f8": "hi",
  "134e07fb3da404": "zh",
  "a97448b3e6e7c": "ja",
  "1b6a2af9e80b70": "ko",
  "10b061e26e3c9d": "si",
};

/**
 * The fingerprints of sample notes as they read before a wording fix: the
 * texts in lib/demo-packs/sample-notes-legacy.ts, which is where the server
 * confirms them. A tab opened before a deploy, the landing page somebody
 * copied from last week and a clipboard all still hold the old paragraphs,
 * and a paste of them is our text and must not cost a model run.
 *
 * w45 took the em dashes out of seven locales' notes; these are the seven
 * entries SAMPLE_FINGERPRINTS held until then (es, ja and ko did not change).
 * Add to this table when a sample changes again; never remove from it.
 */
export const LEGACY_SAMPLE_FINGERPRINTS: Readonly<Record<string, Locale>> = {
  "743f46710db6a": "en",
  "85a88c1f27342": "fr",
  "d3ff2347acc11": "pt",
  "11da983dc69bca": "de",
  "cecb21984d9d8": "hi",
  "112b837afd012f": "zh",
  "1a52a859fc0686": "si",
};

/**
 * Which locale's sample notes this paste is, or `null` when it is anybody's
 * own text. Cheap enough for a keystroke: a length check first, then one pass
 * over the paste.
 */
export function sampleNotesLocale(text: string): Locale | null {
  // Every sample runs to hundreds of characters, and a paste of a lecture is
  // not worth a pass. Loose bounds, on the raw length, so neither ever
  // decides a match — the fingerprint does.
  if (text.length < 200 || text.length > 20000) return null;
  const fingerprint = notesFingerprint(text);
  const locale = SAMPLE_FINGERPRINTS[fingerprint] ?? LEGACY_SAMPLE_FINGERPRINTS[fingerprint];
  return locale && (LOCALES as readonly string[]).includes(locale) ? locale : null;
}

/**
 * `sampleNotesLocale`, confirmed against the real text of the locale it
 * names. For a server deciding whether to run the model: a fingerprint that
 * collided with a stranger's notes is caught here and they get their run.
 *
 * The texts are loaded, not imported: this module is also on the /try and
 * /upload pages, and a static import here would put the prose in their
 * bundles, which is the thing the fingerprint exists to avoid.
 */
export async function matchSampleNotes(text: string): Promise<Locale | null> {
  const candidate = sampleNotesLocale(text);
  if (!candidate) return null;
  const { EN_SAMPLE_NOTES, sampleNotes } = await import("@/lib/demo-packs/sample-notes");
  // `sampleNotes` answers null for English, and for a chunk that failed to
  // load — in which case there is nothing to confirm against, and a paste we
  // cannot confirm is the visitor's own.
  const real = candidate === "en" ? EN_SAMPLE_NOTES : await sampleNotes(candidate);
  const pasted = normaliseNotes(text);
  if (real !== null && normaliseNotes(real) === pasted) return candidate;
  // Not today's text. The sample as it read before a wording fix is still the
  // sample: same rule, the whole text after normalisation, against the copies
  // kept for exactly this. A chunk that fails to load confirms nothing.
  try {
    const { LEGACY_SAMPLE_NOTES } = await import("@/lib/demo-packs/sample-notes-legacy");
    const earlier = LEGACY_SAMPLE_NOTES[candidate] ?? [];
    return earlier.some((old) => normaliseNotes(old) === pasted) ? candidate : null;
  } catch {
    return null;
  }
}

/**
 * The language the sample's pack should be shown in, for notes in
 * `notesLocale` read on a page set to `pageLocale`.
 *
 * The same answer the model gives the real run: every route appends a
 * language requirement for any page language but English, and with none the
 * prompt says to write in the language of the notes. So a Hindi page gets
 * Hindi cards whatever sample was pasted, and an English page gets the cards
 * of the notes it was given — Spanish notes, Spanish cards.
 */
export function samplePackLocale(notesLocale: Locale, pageLocale: Locale): Locale {
  return pageLocale === "en" ? notesLocale : pageLocale;
}
