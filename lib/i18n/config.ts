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

/**
 * The query parameter that lets a link choose the language it opens in.
 *
 * Auto-detection reads `navigator.language`, which is the language of the
 * phone rather than of the person holding it — and in Sri Lanka and India a
 * phone set to English is the norm for people who read Sinhala or Hindi. So
 * the audience these translations were written for was the audience least
 * likely to be shown them: they'd have to already be using the app to find
 * the picker that reveals it speaks their language.
 *
 * A link can now say. `stydra.app/try?lang=si` opens in Sinhala whatever the
 * phone is set to, which is what a link posted to a Sinhala audience should
 * do.
 */
export const LANG_PARAM = "lang";

/**
 * The locale a `?lang=` value names, or null if it doesn't name one.
 *
 * Null rather than DEFAULT_LOCALE for anything unrecognised, deliberately: a
 * typo'd or stale `?lang=` must fall through to the visitor's own browser
 * language, not force them into English.
 */
export function localeFromParam(value: string | null | undefined): Locale | null {
  if (!value) return null;
  const lc = value.trim().toLowerCase();
  if (isLocale(lc)) return lc;
  // A full BCP-47 tag is a reasonable thing to paste into a link, and it's
  // what someone copying `navigator.language` would produce: si-LK, pt_BR.
  const base = lc.split(/[-_]/)[0];
  return isLocale(base) ? base : null;
}

/** The locale a URL's query string asks for, or null. */
export function localeFromSearch(search: string | null | undefined): Locale | null {
  if (!search) return null;
  try {
    return localeFromParam(new URLSearchParams(search).get(LANG_PARAM));
  } catch {
    return null;
  }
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
