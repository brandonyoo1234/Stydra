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
