// Central i18n config: the languages Stydra supports.
// Add a new locale here + a dictionary in ./dictionaries and it flows everywhere.

export const LOCALES = ["en", "es", "fr", "pt", "de", "hi", "zh", "ja", "si"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

// Human-readable names shown in the language selector (each in its own script).
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  es: "Español",
  fr: "Français",
  pt: "Português",
  de: "Deutsch",
  hi: "हिन्दी",
  zh: "中文",
  ja: "日本語",
  si: "සිංහල",
};

// The same languages named in English, for prompts. The AI-written reminder
// subject has to be told which language to write in, and the endonyms above
// are the wrong tool: "සිංහල" inside an English instruction is asking a model
// to infer from a script sample when the language has a plain name.
export const LOCALE_ENGLISH_NAMES: Record<Locale, string> = {
  en: "English",
  es: "Spanish",
  fr: "French",
  pt: "Brazilian Portuguese",
  de: "German",
  hi: "Hindi",
  zh: "Simplified Chinese",
  ja: "Japanese",
  si: "Sinhala",
};

// Short flag/emblem — no longer shown in the selector, kept for reference.
export const LOCALE_FLAGS: Record<Locale, string> = {
  en: "🇬🇧",
  es: "🇪🇸",
  fr: "🇫🇷",
  pt: "🇧🇷",
  de: "🇩🇪",
  hi: "🇮🇳",
  zh: "🇨🇳",
  ja: "🇯🇵",
  si: "🇱🇰",
};

// BCP-47 tags for the Web Speech API (lecture capture in /notes, the voice
// tutor). The API needs a region, not a bare language code, or Chrome quietly
// falls back to the OS language and transcribes the wrong thing.
const SPEECH_LANGS: Record<Locale, string> = {
  en: "en-US",
  es: "es-ES",
  fr: "fr-FR",
  pt: "pt-BR",
  de: "de-DE",
  hi: "hi-IN",
  zh: "zh-CN",
  ja: "ja-JP",
  si: "si-LK",
};

export function speechLang(locale: Locale): string {
  return SPEECH_LANGS[locale] ?? SPEECH_LANGS.en;
}

export function isLocale(value: string | null | undefined): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}

// Best-effort locale from a browser language string (e.g. "si-LK", "en-US,en").
export function detectLocale(navLang: string | null | undefined): Locale {
  if (!navLang) return DEFAULT_LOCALE;
  const lc = navLang.toLowerCase();
  if (lc.startsWith("si")) return "si";
  if (lc.startsWith("es")) return "es";
  if (lc.startsWith("fr")) return "fr";
  if (lc.startsWith("pt")) return "pt";
  if (lc.startsWith("de")) return "de";
  if (lc.startsWith("hi")) return "hi";
  if (lc.startsWith("zh")) return "zh";
  if (lc.startsWith("ja")) return "ja";
  return DEFAULT_LOCALE;
}

export const STORAGE_KEY = "stydra-lang";
