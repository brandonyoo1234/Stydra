// Central i18n config: the languages Stydra supports.
// Add a new locale here + a dictionary in ./dictionaries and it flows everywhere.

export const LOCALES = ["en", "es", "fr", "pt", "de", "hi", "zh", "ja", "ko", "si"] as const;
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
  ko: "한국어",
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
  ko: "Korean",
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
  ko: "🇰🇷",
  si: "🇱🇰",
};

// The full BCP-47 tag behind each of our two-letter codes.
//
// Two callers, both of which need the region rather than the bare language:
//
//  - The Web Speech API. Give Chrome "pt" and it quietly falls back to the OS
//    language and transcribes the wrong thing.
//  - Intl, for every date and number the app prints. The region is what picks
//    "27/07/2026" over "7/27/2026" and "1.000" over "1,000" — and the pairings
//    below are the ones the dictionaries were written in (see
//    LOCALE_ENGLISH_NAMES: Portuguese here is Brazilian, Chinese is Simplified).
//
// One table rather than two, so adding a language is one edit and can't leave
// half the app formatting in the wrong region.
const BCP47_TAGS: Record<Locale, string> = {
  en: "en-US",
  es: "es-ES",
  fr: "fr-FR",
  pt: "pt-BR",
  de: "de-DE",
  hi: "hi-IN",
  zh: "zh-CN",
  ja: "ja-JP",
  ko: "ko-KR",
  si: "si-LK",
};

/** The BCP-47 tag for a locale — for Intl, and for anything else needing one. */
export function bcp47(locale: Locale): string {
  return BCP47_TAGS[locale] ?? BCP47_TAGS.en;
}

/** The tag to hand the Web Speech API for recognition and synthesis. */
export function speechLang(locale: Locale): string {
  return bcp47(locale);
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

/**
 * `href` with the `?lang=` dropped, or null if there wasn't one.
 *
 * The parameter wins over everything on every load — that is the point of it,
 * and it is right for the first load. It is wrong for the second. A reader who
 * arrives on `?lang=si` and then picks English from the selector has answered
 * the link; leaving the parameter in the address bar means the next reload asks
 * again and overrules them. Worse than ignored: the script above writes the
 * link's answer back over their stored one on the way past, so the choice they
 * made isn't merely lost, it's erased, and nothing on the screen says a choice
 * was ever made. A phone set to English is the norm among people who read
 * Sinhala — the audience these links are posted to is the audience most likely
 * to want the other language.
 *
 * Null rather than the unchanged string when there is nothing to drop, so the
 * caller can skip the history write entirely: replacing a URL with itself is a
 * no-op worth not doing on a route a router is managing.
 *
 * Relative, because that is what `history.replaceState` should be given — the
 * origin is not this function's to restate. Everything else survives: the path,
 * the hash, and every other parameter, `?redirect=` on /auth included.
 */
export function urlWithoutLangParam(href: string): string | null {
  try {
    const url = new URL(href);
    if (!url.searchParams.has(LANG_PARAM)) return null;
    url.searchParams.delete(LANG_PARAM);
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

/**
 * `href` with `?lang=` set to the language the reader is actually reading in.
 *
 * The mirror of `urlWithoutLangParam`, and it exists for one sentence:
 * `growth.webview.how` tells a visitor in Instagram's in-app browser that the
 * link they are about to copy "keeps your language and the page you're on".
 * components/BrowserHint.tsx copies `window.location.href`, and on /auth and
 * /voice-tutor there is nothing in that address to keep — nothing in the funnel
 * re-appends the parameter after /try, and the browser they paste into has an
 * empty localStorage, so the page opens in English and the promise made in
 * their own language turns out to be false at exactly the moment they left the
 * webview because we asked them to.
 *
 * Set rather than "set if absent": the reader may have arrived on `?lang=si`
 * and then picked English, in which case the parameter in the address bar is
 * the answered question and `locale` is the answer. The current locale is
 * always the truer of the two.
 *
 * `href` back unchanged when it won't parse, because the caller's alternative
 * is showing nothing at all, and a link with no language beats no link.
 */
export function urlWithLangParam(href: string, locale: Locale): string {
  try {
    const url = new URL(href);
    url.searchParams.set(LANG_PARAM, locale);
    return url.toString();
  } catch {
    return href;
  }
}

/**
 * A link the app hands to somebody else, in the language of the person handing
 * it over — and, for English, exactly as it was.
 *
 * Every share the app builds — a pack's /share link and its study-group
 * /invite, a quiz result, a friend invite, /try's "Send these cards" — goes to
 * a classmate, and a classmate of a Sinhala or Hindi reader is likely to hold
 * a phone set to English (see `LANG_PARAM`). Without the parameter that friend
 * gets English chrome, an English sign-up and an account whose reminders are
 * English, on the one channel that costs nothing.
 *
 * English is left off rather than written out. It is what a link with no
 * parameter already falls back to for most readers, and `?lang=en` on an
 * English sharer's link would overrule a Spanish friend's own browser — the
 * sharer's language is a hint worth sending only when it is the one a phone
 * would not guess. Set rather than appended, like `urlWithLangParam`: a link
 * built from an address that already carries `?lang=` (the /try a visitor
 * arrived at from an ad) says the sharer's current language once.
 *
 * Applied when the link is drawn, not when it is stored, so a share_id minted
 * before this existed needs no rewrite, and a sharer who changes language
 * afterwards hands out the new one. `href` back unchanged when it won't parse.
 */
export function shareLinkFor(href: string, locale: Locale): string {
  if (locale === DEFAULT_LOCALE) return href;
  return urlWithLangParam(href, locale);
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
  // Every zh-* tag lands on one dictionary, and that dictionary is Simplified
  // (LOCALE_ENGLISH_NAMES and BCP47_TAGS above both say so). So zh-TW and zh-HK
  // readers are served Simplified rather than nothing — the right call for a
  // browser-language guess, and not a claim that they are served their script.
  // Anything pointed at a Traditional-reading audience on purpose — an ad set
  // geo-targeted at Taiwan or Hong Kong — is pointed at the wrong dictionary
  // until a zh-Hant locale exists.
  if (lc.startsWith("zh")) return "zh";
  if (lc.startsWith("ja")) return "ja";
  if (lc.startsWith("ko")) return "ko";
  return DEFAULT_LOCALE;
}

export const STORAGE_KEY = "stydra-lang";

/**
 * Routes whose language their URL decides, rather than their reader.
 *
 * This was `ENGLISH_ONLY_PATHS`, a list, because for a long time every path on
 * it had the same answer. It is a map now because the answer stopped being the
 * same one — see the locale entries at the bottom, and `localeHomePath` below.
 *
 * Two kinds of page are on it, for two different reasons.
 *
 * **Fixed to English.** The search landing pages and `/vs/turbolearn` are
 * English on purpose — they exist to catch English search strings, and
 * translating them would be one more page of upkeep per locale, a bill that
 * grows every time a language is added, for no extra traffic (see
 * components/UseCasePage.tsx). The legal pages are English because a translated
 * policy is a second policy. And `/offline` is English because it renders when
 * there is no network to fetch a dictionary chunk over.
 *
 * **Fixed to their own language.** `/es`, `/fr` and the rest are the translated
 * landing pages, and they are the reason this stopped being a list. `/es` is
 * Spanish for everybody who opens it, including a reader whose app is set to
 * German — that is what makes it a page Google can index as Spanish rather than
 * one more rendering of the homepage.
 *
 * Neither kind calls `t()`: the first has no translations and the second has
 * exactly one, chosen by the URL. That shared property is what the derivation
 * in tests/lang-link.test.ts keys on, and it is why both kinds belong on one
 * map rather than in two constants that would drift.
 *
 * They need naming here because `lang` is not a preference. It is a claim about
 * the words on the page, and a screen reader acts on it: `lang="es"` over
 * English prose makes VoiceOver read it aloud through a Spanish voice, phoneme
 * by phoneme. That was the live behaviour on all seven English-only pages — not
 * only for a reader who had chosen a language, but on a first visit, off
 * `navigator.language` alone, which is the visit those pages exist for. The
 * translated pages are the same bug pointed the other way, and would be the
 * worse half of it: Spanish prose announced in an English voice is what a
 * Spanish reader would get on the page built for them.
 *
 * What surrounds the page is a separate question and gets a separate answer.
 * The app chrome — the skip link, the install banner, the signed-in nav — is
 * translated on every route including these, so it carries its own `lang` at
 * the element (WCAG 3.1.2, Language of Parts). This constant is about the page.
 *
 * `data-lang` is a third fact and keeps the reader's own locale: it selects the
 * font stack, and every stack in globals.css starts with the Latin face, so
 * English text is drawn identically under every one of them.
 */
export const FIXED_LANGUAGE_PATHS: Readonly<Record<string, Locale>> = {
  "/free-flashcard-maker": DEFAULT_LOCALE,
  "/pdf-to-flashcards": DEFAULT_LOCALE,
  "/youtube-to-notes": DEFAULT_LOCALE,
  "/powerpoint-to-flashcards": DEFAULT_LOCALE,
  "/handwritten-notes-to-flashcards": DEFAULT_LOCALE,
  "/vs/turbolearn": DEFAULT_LOCALE,
  "/vs/anki": DEFAULT_LOCALE,
  "/vs/solvely": DEFAULT_LOCALE,
  "/vs/quizlet": DEFAULT_LOCALE,
  // The public shelf. English-only for the same reason as the /vs pages: it
  // exists to be found by an English search for a subject, and the packs it
  // lists carry their own language on their own already-translated pages.
  "/library": DEFAULT_LOCALE,
  "/privacy": DEFAULT_LOCALE,
  "/terms": DEFAULT_LOCALE,
  "/offline": DEFAULT_LOCALE,
  // Each translated landing page states the language it is written in. Built
  // from the same list the pages are generated from, so a locale cannot get a
  // page without getting the `lang` that page has to carry.
  ...Object.fromEntries(
    LOCALES.filter((l) => l !== DEFAULT_LOCALE).map((l) => [`/${l}`, l] as const),
  ),
};

/** Every path whose language its URL decides, for the guards that check them. */
export const FIXED_LANGUAGE_ROUTES: readonly string[] = Object.keys(FIXED_LANGUAGE_PATHS);

/**
 * The home of the translated landing page for `locale`.
 *
 * `/es`, `/fr`, … and `/` for English, which has no prefix: the English page
 * is the site root and giving it one would be a second URL for a page that
 * already has one — the duplicate-canonical failure lib/public-pages.ts is
 * three docblocks about.
 */
export function localeHomePath(locale: Locale): string {
  return locale === DEFAULT_LOCALE ? "/" : `/${locale}`;
}

/**
 * The language of the words on `path`, for a reader who chose `locale`.
 *
 * Exact paths rather than prefixes, deliberately: a page added later at
 * `/terms-of-service` or `/privacy/eu` would be silently declared English by a
 * prefix match, and a wrong `lang` is precisely the failure being fixed. The
 * same reasoning now covers `/estimates` not being Spanish. A trailing slash is
 * tolerated because a link can carry one.
 */
export function pageLanguage(path: string, locale: Locale): Locale {
  const trimmed = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return FIXED_LANGUAGE_PATHS[trimmed] ?? locale;
}
