// i18n resolver: pick a dictionary for a locale and resolve dot-path keys.
import en, { type Dictionary } from "./dictionaries/en";
import es from "./dictionaries/es";
import fr from "./dictionaries/fr";
import pt from "./dictionaries/pt";
import de from "./dictionaries/de";
import hi from "./dictionaries/hi";
import zh from "./dictionaries/zh";
import ja from "./dictionaries/ja";
import si from "./dictionaries/si";
import { DEFAULT_LOCALE, type Locale } from "./config";

export * from "./config";
export type { Dictionary };

const DICTIONARIES: Record<Locale, Dictionary> = { en, es, fr, pt, de, hi, zh, ja, si };

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale] ?? en;
}

// Walk a dot path ("landing.hero.title") into a nested object.
function resolvePath(obj: unknown, path: string): string | undefined {
  const value = path
    .split(".")
    .reduce<unknown>((acc, key) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[key] : undefined), obj);
  return typeof value === "string" ? value : undefined;
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    name in vars ? String(vars[name]) : match,
  );
}

/**
 * Translate a dot-path key for a locale.
 * Falls back to English, then to the raw key, so a missing translation
 * never crashes the UI — it just shows the English (or the key) instead.
 */
export function translate(
  locale: Locale,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const dict = getDictionary(locale);
  const value =
    resolvePath(dict, key) ??
    resolvePath(getDictionary(DEFAULT_LOCALE), key) ??
    key;
  return interpolate(value, vars);
}
