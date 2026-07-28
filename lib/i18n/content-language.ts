// Maps a locale to an instruction appended to AI system prompts so generated
// study content (flashcards, quizzes, explanations, podcasts) comes out in the
// user's language. Server-safe: no client imports. Used by the AI API routes.
// The instruction is generated from the locale's name, so a new language added
// in config.ts needs no change here.
//
// The name comes from LOCALE_ENGLISH_NAMES, not the endonyms in LOCALE_NAMES —
// which is what this used to read, and config.ts says why next to both tables.
// Two of the nine are not the same language under the two names. The endonym
// "Português" names neither Brazil nor Portugal and "中文" names neither script,
// while the dictionaries and the BCP-47 tags the app formats dates with are
// pt-BR and zh-CN. So a Chinese student could get Traditional characters inside
// a Simplified interface: not a nuance, the wrong writing system on the page.
// The endonyms have a job — they label the language selector, where each
// language should name itself — and it isn't this one.
import { isLocale, LOCALE_ENGLISH_NAMES, type Locale } from "./config";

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
