// i18n resolver: pick a dictionary for a locale and resolve dot-path keys.
import en, { type Dictionary } from "./dictionaries/en";
import { DEFAULT_LOCALE, type Locale } from "./config";
import { formatNumber } from "./format";

export * from "./config";
export * from "./format";
export type { Dictionary };

/**
 * Only English is bundled eagerly. The other eight dictionaries are ~460 KB of
 * JS combined, and statically importing them here put ALL of it in the shared
 * chunk — every visitor downloaded Sinhala, Hindi, Japanese and the rest just
 * to read the English landing page.
 *
 * These `import()` calls are deliberately written as literal, statically
 * analysable specifiers so the bundler emits one chunk per locale. Don't
 * collapse them into `import(`./dictionaries/${locale}`)` — a template literal
 * makes the bundler include every possible match, which is the bug this fixes.
 *
 * Each dictionary file annotates its own `const xx: Dictionary`, so the
 * compile-time guarantee that every locale mirrors en.ts is unaffected.
 */
const LOADERS: Record<Exclude<Locale, "en">, () => Promise<{ default: Dictionary }>> = {
  es: () => import("./dictionaries/es"),
  fr: () => import("./dictionaries/fr"),
  pt: () => import("./dictionaries/pt"),
  de: () => import("./dictionaries/de"),
  hi: () => import("./dictionaries/hi"),
  zh: () => import("./dictionaries/zh"),
  ja: () => import("./dictionaries/ja"),
  si: () => import("./dictionaries/si"),
};

const loaded: Partial<Record<Locale, Dictionary>> = { en };
const inflight = new Map<Locale, Promise<void>>();

/** True once `locale`'s dictionary is in memory and `translate` will use it. */
export function isDictionaryLoaded(locale: Locale): boolean {
  return loaded[locale] !== undefined;
}

/**
 * Fetch a locale's dictionary. Resolves immediately if already loaded, dedupes
 * concurrent calls, and resolves (rather than rejects) on a failed chunk fetch
 * — a flaky network should leave the UI in English, not break it.
 */
export function loadDictionary(locale: Locale): Promise<void> {
  if (loaded[locale]) return Promise.resolve();
  const loader = LOADERS[locale as Exclude<Locale, "en">];
  if (!loader) return Promise.resolve();

  let pending = inflight.get(locale);
  if (!pending) {
    pending = loader()
      .then((mod) => {
        loaded[locale] = mod.default;
      })
      .catch(() => {
        // Chunk failed to load — translate() keeps falling back to English.
      })
      .finally(() => {
        inflight.delete(locale);
      });
    inflight.set(locale, pending);
  }
  return pending;
}

/** The loaded dictionary for `locale`, or English if it hasn't loaded yet. */
export function getDictionary(locale: Locale): Dictionary {
  return loaded[locale] ?? en;
}

// Walk a dot path ("landing.hero.title") into a nested object.
function resolvePath(obj: unknown, path: string): string | undefined {
  const value = path
    .split(".")
    .reduce<unknown>((acc, key) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[key] : undefined), obj);
  return typeof value === "string" ? value : undefined;
}

/**
 * Fill the `{name}` holes, printing numbers the way the reader writes them.
 *
 * This was `String(vars[name])`, which is to say English digits and English
 * grouping for all nine languages: forty-six `{count}` keys, plus every xp,
 * streak, achievement goal and character count in the app, printed 10000 to a
 * German reader who writes it 10.000. The locale was already an argument to
 * `translate` — it just never reached the one place in this file that turns a
 * value into text.
 *
 * Here rather than at the call sites, deliberately. A caller who has to
 * remember `formatNumber(locale, n)` is a caller who will forget, and the
 * forgetting is invisible: the sentence still renders, still in the right
 * language, with one number in the wrong one. Ten call sites remembered and
 * forty-odd didn't, which is the ratio you get from a rule nothing enforces.
 */
function interpolate(
  locale: Locale,
  template: string,
  vars?: Record<string, string | number>,
): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => {
    if (!(name in vars)) return match;
    const value = vars[name];
    return typeof value === "number" ? formatNumber(locale, value) : value;
  });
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
  // `locale`, not the locale the sentence came from: when a key is missing and
  // this falls back to English, the reader is still the person it is being
  // printed for, and the numbers in it are still theirs.
  return interpolate(locale, value, vars);
}
