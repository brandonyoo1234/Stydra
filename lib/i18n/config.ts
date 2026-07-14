// Central i18n config: the languages Stydra supports.
// Add a new locale here + a dictionary in ./dictionaries and it flows everywhere.

export const LOCALES = ["en", "si"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

// Human-readable names shown in the language selector (each in its own script).
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  si: "සිංහල",
};

// Short flag/emblem for the compact toggle.
export const LOCALE_FLAGS: Record<Locale, string> = {
  en: "🇬🇧",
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
  return DEFAULT_LOCALE;
}

export const STORAGE_KEY = "stydra-lang";
