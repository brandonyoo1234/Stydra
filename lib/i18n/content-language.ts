// Maps a locale to an instruction appended to AI system prompts so generated
// study content (flashcards, quizzes, explanations, podcasts) comes out in the
// user's language. Server-safe: no client imports. Used by the AI API routes.
// The instruction is generated from the locale's name, so a new language added
// in config.ts needs no change here.
import { isLocale, LOCALE_NAMES, type Locale } from "./config";

function buildInstruction(name: string): string {
  return `CRITICAL LANGUAGE REQUIREMENT: Write ALL output — titles, questions, answers, definitions, study steps, and explanations — entirely in ${name}. Even if the source material is in English, teach it in natural, fluent ${name}. You may keep established technical terms, proper nouns, formulae, and code in their original form when a translation would confuse a student, but every sentence of instructional prose must be in ${name}.`;
}

/** Normalize an untrusted request value into a supported locale (defaults to en). */
export function coerceLocale(value: unknown): Locale {
  return isLocale(typeof value === "string" ? value : undefined) ? (value as Locale) : "en";
}

/** Returns the system-prompt addendum for a locale, or "" for English (the default). */
export function languageInstruction(value: unknown): string {
  const locale = coerceLocale(value);
  if (locale === "en") return "";
  return buildInstruction(LOCALE_NAMES[locale]);
}

export { LOCALE_NAMES };
