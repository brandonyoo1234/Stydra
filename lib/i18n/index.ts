// i18n resolver: pick a dictionary for a locale and resolve dot-path keys.
import en, { type Dictionary } from "./dictionaries/en";
import { DEFAULT_LOCALE, type Locale } from "./config";
import { formatNumber, pluralCategory } from "./format";

export * from "./config";
export * from "./format";
export type { Dictionary };

/**
 * Only English is bundled eagerly. The other nine dictionaries are ~520 KB of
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
  ko: () => import("./dictionaries/ko"),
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

/**
 * The locale a page may say it is in, having asked for `wanted`.
 *
 * `getDictionary` falls back to English so that a missing chunk shows English
 * words rather than nothing — which is the right answer for the words, and the
 * wrong one for everything downstream that reads the locale as a fact. The
 * locale is what `<html lang>` is set from, and lib/i18n/config.ts already says
 * what that attribute is: not a preference, a claim about the words on the
 * page, which a screen reader acts on by switching voice. A reader whose
 * Sinhala chunk 404s after a deploy — the ordinary fate of a stale chunk URL —
 * was left on a page that said `lang="si"` over English prose and read it aloud
 * through a Sinhala voice, phoneme by phoneme. Exactly the failure that
 * constant exists to prevent, arriving by the other door.
 *
 * So the answer is drawn from what is actually in memory rather than from what
 * was asked for. English words, English claim.
 */
export function localeToClaim(wanted: Locale): Locale {
  return isDictionaryLoaded(wanted) ? wanted : DEFAULT_LOCALE;
}

/**
 * Fetch `wanted` and answer with the locale the page may then claim.
 *
 * The pair, in one call, because `loadDictionary` resolves on a failed fetch
 * and so tells a caller nothing: awaiting it and then using `wanted` is the
 * defect, and it is the natural thing to write. Anything that raises the
 * displayed locale goes through here — the preference can still be stored, and
 * a later load will retry it, but what the page *says* it is only moves when a
 * dictionary arrived to say it with.
 */
export async function adoptLocale(wanted: Locale): Promise<Locale> {
  await loadDictionary(wanted);
  return localeToClaim(wanted);
}

// Walk a dot path ("landing.hero.title") into a nested object.
function resolveNode(obj: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((acc, key) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[key] : undefined), obj);
}

/**
 * The one sentence out of a key, choosing a grammatical form if the key has
 * several.
 *
 * A counted key is written as `{ one: "…", other: "…" }` rather than as two
 * sibling keys with a suffix, so the forms of one sentence sit together and a
 * translator can see at a glance that they are the same sentence twice.
 *
 * The count comes from `vars.count` by convention, and only from there. A key
 * that interpolates two numbers — "{steps} steps · {cards} cards" — has no
 * single answer to "which form?", so those stay written one way and are not
 * pluralised; picking one of the two numbers to agree with would just be a
 * different sentence that is wrong.
 *
 * Missing `count` resolves to `other`. It is the form that reads correctly for
 * every number but one, and the `{count}` hole it leaves unfilled renders
 * literally — so the mistake shows up on screen rather than as a quietly
 * singular sentence about eleven cards.
 */
function pickForm(node: unknown, locale: Locale, vars?: Record<string, string | number>): string | undefined {
  if (typeof node === "string") return node;
  if (!node || typeof node !== "object" || !("other" in node)) return undefined;
  const forms = node as Record<string, unknown>;
  const count = vars?.count;
  const form = typeof count === "number" ? forms[pluralCategory(locale, count)] : undefined;
  const chosen = form ?? forms.other;
  return typeof chosen === "string" ? chosen : undefined;
}

/**
 * Fill the `{name}` holes, printing numbers the way the reader writes them.
 *
 * This was `String(vars[name])`, which is to say English digits and English
 * grouping in every language: forty-six `{count}` keys, plus every xp,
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
  // Which language's grammar chooses the form: the one the words are in, which
  // is what `localeToClaim` above already answers for `<html lang>`. The two
  // questions are the same question, and a sentence has only one answer to it.
  //
  // This used to pass `locale` here, on the reasoning that a reader whose
  // dictionary hasn't loaded still reads as themselves. That holds for the
  // number — see `interpolate` below, which is still given `locale` — and not
  // for the grammar, because the grammar is a property of the sentence and the
  // sentence is in English. Conjugating English prose by Japanese rules picks
  // `other` at one, and `home.dueHeading`'s `other` is "{count} cards ready for
  // review": a Japanese, Chinese or Korean reader on the first paint of any
  // page, before their chunk resolves — and permanently once a deploy leaves a
  // stale chunk URL 404ing — read "1 cards ready for review". French,
  // Portuguese, Hindi and Sinhala count 0 as `one` and got the mirror of it,
  // "0 card". Six of the ten locales, and both of the exact sentences the
  // plural machinery was built to end.
  const spoken = localeToClaim(locale);
  const value =
    pickForm(resolveNode(dict, key), spoken, vars) ??
    pickForm(resolveNode(getDictionary(DEFAULT_LOCALE), key), DEFAULT_LOCALE, vars) ??
    key;
  // `locale`, not the locale the sentence came from: when a key is missing and
  // this falls back to English, the reader is still the person it is being
  // printed for, and the numbers in it are still theirs.
  return interpolate(locale, value, vars);
}
