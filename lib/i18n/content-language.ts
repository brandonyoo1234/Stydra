// Maps a locale to an instruction appended to AI system prompts so generated
// study content (flashcards, quizzes, explanations, podcasts) comes out in the
// user's language. Server-safe: no client imports. Used by the AI API routes.
// The instruction is generated from the locale's name, so a new language added
// in config.ts needs no change here.
//
// The name comes from LOCALE_ENGLISH_NAMES, not the endonyms in LOCALE_NAMES —
// which is what this used to read, and config.ts says why next to both tables.
// Two locales are not the same language under the two names. The endonym
// "Português" names neither Brazil nor Portugal and "中文" names neither script,
// while the dictionaries and the BCP-47 tags the app formats dates with are
// pt-BR and zh-CN. So a Chinese student could get Traditional characters inside
// a Simplified interface: not a nuance, the wrong writing system on the page.
// The endonyms have a job — they label the language selector, where each
// language should name itself — and it isn't this one.
import { isLocale, LOCALE_ENGLISH_NAMES, type Locale } from "./config";

/**
 * What one language costs to write, as a multiple of English.
 *
 * A token is not a character and it is not a word. It is a piece of a
 * byte-pair vocabulary that was fitted mostly to English, so the same sentence
 * costs a different number of tokens depending on the script it is written in —
 * and the ten locales this app ships in span a factor of nearly four.
 *
 * That matters because every `max_tokens` in the app was chosen while reading
 * English output, and every one of these routes appends `languageInstruction`
 * telling the model to answer in something else. The ceiling is not a budget,
 * it is a guillotine: the model writes until it reaches it and then stops,
 * mid-object or mid-sentence, and `stop_reason` says so in a field none of
 * these routes read. So the Sinhala student — the first audience this product
 * was taken to — got the ceiling English was measured against, and the pack,
 * the quiz explanation or the worked solution simply ended early.
 *
 * The numbers are measured, not guessed. lib/demo-packs holds the same study
 * pack — one title, 7 steps, 10 concepts, 16 cards — translated into all ten
 * locales, which is exactly the comparison this needs: identical content, real
 * generated-study-material prose, no English left in it. Serialised as the
 * JSONL the routes actually emit and counted with the provider's own token
 * counter, that pack is:
 *
 *     en 1659   pt 2133   zh 2203   es 2233   fr 2430
 *     ja 2517   de 2515   ko 3023   hi 4105   si 5284
 *
 * The app's 1,288 UI strings, counted the same way, give the same ordering and
 * a longer tail — si 3.87x, hi 2.86x, ko 2.18x — because short strings tokenise
 * worse than prose. Each entry below is the higher of the two, rounded up.
 * Rounding up is free and rounding down is not: an unreached ceiling costs
 * nothing at all, since output tokens are billed on what the model wrote rather
 * than on what it was permitted to write. The only thing a generous ceiling
 * changes is the worst case of a genuinely long answer — which is the answer we
 * want, and which the prompts bound by asking for a specific number of cards.
 *
 * Re-measure when the demo packs change: scripts/ has no home for this, so the
 * probe is the four lines in the docblock of `outputTokens`.
 *
 * Written in tenths, and divided at the end of the multiply, because a decimal
 * here is not the number it looks like: `2.2 * 3000` is 6600.000000000001 in
 * binary floating point, and `Math.ceil` faithfully rounds that up to 6601. One
 * spare token never hurt a request, but a ceiling that doesn't match the table
 * it came from is a thing somebody has to work out twice.
 */
const SCRIPT_COST_TENTHS: Record<Locale, number> = {
  en: 10,
  es: 15,
  fr: 15,
  pt: 15,
  zh: 15,
  de: 18,
  ja: 18,
  ko: 22,
  hi: 29,
  si: 39,
};

/**
 * How many output tokens to allow, given the budget English needs.
 *
 * Call sites keep the number they already had — it is the one somebody sized
 * against real output — and this converts it for the script the answer will
 * actually be written in. `outputTokens(2000, language)` reads as "two thousand
 * tokens' worth of answer", which is the thing the author meant, rather than
 * "two thousand tokens", which is only the same thing in English.
 *
 * The locale is coerced, so an absent, unknown or hostile `language` on the
 * request body resolves to English and its ceiling — the same default the
 * prompt instruction takes, and the cheap one.
 *
 * To re-measure a locale, serialise `lib/demo-packs/<locale>` the way the
 * routes emit it and POST it to `/v1/messages/count_tokens`, which is free and
 * unbilled; the ratio against `en` is the entry.
 */
export function outputTokens(englishBudget: number, value: unknown): number {
  return Math.ceil((englishBudget * SCRIPT_COST_TENTHS[coerceLocale(value)]) / 10);
}

function buildInstruction(name: string): string {
  return `CRITICAL LANGUAGE REQUIREMENT: Write ALL output — titles, questions, answers, definitions, study steps, and explanations — entirely in ${name}. Even if the source material is in English, teach it in natural, fluent ${name}. You may keep established technical terms, proper nouns, formulae, and code in their original form when a translation would confuse a student, but every sentence of instructional prose must be in ${name}.`;
}

/** Normalize an untrusted request value into a supported locale (defaults to en). */
export function coerceLocale(value: unknown): Locale {
  return isLocale(typeof value === "string" ? value : undefined) ? (value as Locale) : "en";
}

/** Returns the system-prompt addendum for a locale, or "" for English (the default). */
export function languageInstruction(value: unknown): string {
  const name = contentLanguageName(value);
  return name ? buildInstruction(name) : "";
}

/**
 * The language generated content should be written in, named the way a prompt
 * should name it — or "" when that's English and there is nothing to say.
 *
 * `languageInstruction` builds the whole sentence, which is what nine of the
 * ten AI routes want. `/api/solve` needs the name on its own: it asks for a
 * reply in a labelled format, so it has to say which part of that format stays
 * in English. It used to say "in Sinhala" — a literal, from when there were two
 * languages — which meant a French student's prompt carried an instruction to
 * write French immediately followed by an instruction to write Sinhala.
 */
export function contentLanguageName(value: unknown): string {
  const locale = coerceLocale(value);
  return locale === "en" ? "" : LOCALE_ENGLISH_NAMES[locale];
}
