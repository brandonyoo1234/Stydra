/**
 * The translated landing pages, and the annotations that make ten near-identical
 * pages one page in ten languages rather than nine duplicates of a tenth.
 *
 * Every rule here is one whose breach is silent. A missing route renders
 * nothing and logs nothing — the language simply has no page, and the app looks
 * exactly the same. A missing sitemap entry leaves a page that works perfectly
 * and is never crawled. A one-sided hreflang annotation is not an error at all
 * to Google; it is discarded, along with the nine that pointed at it. None of
 * these show up in a browser, in a type check, or in a build.
 *
 * They are also all consequences of adding a locale, which is a thing this repo
 * makes deliberately easy: `LOCALES` plus a dictionary "flows everywhere",
 * per lib/i18n/config.ts. Everywhere now includes a route, a sitemap entry, an
 * hreflang key and a `lang` attribute, and the point of deriving each from
 * `LOCALES` is that the eleventh language cannot get three of the four.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";

import {
  DEFAULT_LOCALE,
  FIXED_LANGUAGE_PATHS,
  LOCALES,
  localeHomePath,
  pageLanguage,
  type Locale,
} from "../lib/i18n/config";
import { PUBLIC_PAGES, canonicalUrl, hreflangAlternates } from "../lib/public-pages";
import { localeLandingMetadata } from "../components/LocalizedLanding";
import { routesOnDisk, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import type { Metadata } from "next";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { modifyRouteRegex } from "next/dist/lib/redirect-status";
import nextConfig from "../next.config";
import { SEO_META } from "../lib/i18n/seo-meta";
import { homeJsonLd } from "../lib/home-structured-data";

const ROOT = join(import.meta.dirname, "..");
const TRANSLATED = LOCALES.filter((l) => l !== DEFAULT_LOCALE);

// ── the routes ─────────────────────────────────────────────────────────────

test("every language has a page, and no page exists for a language we don't have", () => {
  // Both directions. The first is the one that goes missing when a locale is
  // added; the second is what's left behind when one is removed, and a stray
  // `/xx` still in the sitemap is a 404 submitted to Google.
  const onDisk = TRANSLATED.filter((l) => existsSync(join(ROOT, "app", l, "page.tsx")));
  assert.deepEqual(
    onDisk,
    [...TRANSLATED],
    "app/<locale>/page.tsx does not match LOCALES — a language was added or removed " +
      "without its landing page",
  );

  const routed = routesOnDisk().filter((r) => /^\/[a-z]{2}$/.test(r));
  assert.deepEqual(
    routed.sort(),
    TRANSLATED.map(localeHomePath).sort(),
    "a two-letter route exists that is not one of LOCALES — either a locale page was " +
      "left behind, or an unrelated route has taken a shape that reads as one",
  );
});

test("each locale page renders its own locale, not a copy of its neighbour", () => {
  // The failure this catches is a copy-paste: nine files that differ by two
  // characters, and one of them says "es" twice. Nothing else would notice —
  // `/fr` would build, serve, and be perfectly good Spanish.
  for (const locale of TRANSLATED) {
    const source = src(`app/${locale}/page.tsx`);
    const named = [...source.matchAll(/"([a-z]{2})"/g)].map((m) => m[1]);
    assert.ok(named.length > 0, `app/${locale}/page.tsx names no locale at all`);
    for (const name of named) {
      assert.equal(
        name,
        locale,
        `app/${locale}/page.tsx renders "${name}" — the page is at one language's URL ` +
          `and serving another's words`,
      );
    }
  }
});

// ── the sitemap ────────────────────────────────────────────────────────────

test("every locale page is submitted", () => {
  const submitted = new Set(PUBLIC_PAGES.map((p) => p.path));
  for (const locale of TRANSLATED) {
    assert.ok(
      submitted.has(localeHomePath(locale)),
      `${localeHomePath(locale)} is not in PUBLIC_PAGES — the page exists and nothing ` +
        `asks Google to look at it`,
    );
  }
});

// ── hreflang ───────────────────────────────────────────────────────────────

test("the cluster names every language and an x-default", () => {
  const map = hreflangAlternates();
  for (const locale of LOCALES) {
    assert.equal(
      map[locale],
      canonicalUrl(localeHomePath(locale)),
      `hreflang "${locale}" does not point at that language's page`,
    );
  }
  assert.equal(map["x-default"], canonicalUrl("/"), "x-default should be the English page");
  assert.equal(
    Object.keys(map).length,
    LOCALES.length + 1,
    "hreflang map has an entry that is neither a locale nor x-default",
  );
});

test("hreflang codes are language-only, not region-narrowed", () => {
  // `es-ES` is Spanish *as read in Spain* and excludes Latin America, which is
  // most Spanish speakers. `bcp47()` returns exactly that, correctly, for Intl
  // — so the mistake here is one import away and reads as more precise.
  for (const key of Object.keys(hreflangAlternates())) {
    if (key === "x-default") continue;
    assert.ok(
      /^[a-z]{2}$/.test(key),
      `hreflang key "${key}" carries a region — it targets a country rather than a language`,
    );
  }
});

test("every hreflang target is a URL we actually submit", () => {
  // An annotation pointing at a page that isn't in the sitemap — or worse,
  // doesn't exist — is discarded along with the reciprocal claims that
  // depended on it.
  const submitted = new Set(PUBLIC_PAGES.map((p) => canonicalUrl(p.path)));
  for (const [key, url] of Object.entries(hreflangAlternates())) {
    assert.ok(submitted.has(url), `hreflang "${key}" points at ${url}, which we do not submit`);
  }
});

test("the English page carries the map too, or none of the others count", () => {
  // Reciprocity is the whole rule, and `/` is the one page that isn't built by
  // `localeLandingMetadata` — so it is the one that can quietly stop declaring
  // its siblings while all nine keep declaring it.
  const source = src("app/page.tsx");
  assert.match(
    source,
    /hreflangAlternates\(\)/,
    "app/page.tsx no longer declares the language alternates — every hreflang " +
      "annotation on all nine translated pages is void without it",
  );
});

// ── the page's own head ────────────────────────────────────────────────────

test("each locale page is canonical at its own URL and lists its siblings", async () => {
  for (const locale of TRANSLATED) {
    const meta = await localeLandingMetadata(locale);
    assert.equal(
      meta.alternates?.canonical,
      localeHomePath(locale),
      `${localeHomePath(locale)} does not declare itself canonical — a page that points ` +
        `its canonical elsewhere is asking not to be indexed`,
    );
    assert.deepEqual(
      meta.alternates?.languages,
      hreflangAlternates(),
      `${localeHomePath(locale)} carries a different alternates map from the rest of the ` +
        `cluster, which is what makes an annotation one-sided`,
    );
  }
});

test("each locale page's head is in its own language", async () => {
  // The dictionaries load lazily and `getDictionary` falls back to English on
  // a miss — quietly, by design, because a failed chunk fetch in a browser
  // should not blank the UI. Here that fallback would mean nine pages with
  // identical English titles at nine URLs: the exact duplicate-content shape
  // this whole cluster exists to avoid, shipped silently.
  const english = await localeLandingMetadata(DEFAULT_LOCALE as Locale);
  const seen = new Map<string, Locale>();
  for (const locale of TRANSLATED) {
    const meta = await localeLandingMetadata(locale);
    const title = String(meta.title);
    assert.notEqual(
      title,
      String(english.title),
      `${localeHomePath(locale)} has the English title — its dictionary did not load`,
    );
    const clash = seen.get(title);
    assert.equal(
      clash,
      undefined,
      `${localeHomePath(locale)} and ${clash && localeHomePath(clash)} share a title`,
    );
    seen.set(title, locale);
    assert.ok(meta.description, `${localeHomePath(locale)} has no description`);
  }
});

test("a locale page states the language of its words, whoever is reading", () => {
  // `lang` is a claim about the prose, not a preference: a Spanish page left
  // saying `lang="de"` for a reader whose app is German makes VoiceOver read
  // Spanish through a German voice, phoneme by phoneme. This is the same rule
  // the English-only marketing pages are on, pointed the other way — see the
  // docblock on FIXED_LANGUAGE_PATHS.
  for (const locale of TRANSLATED) {
    const path = localeHomePath(locale);
    assert.equal(
      FIXED_LANGUAGE_PATHS[path],
      locale,
      `${path} is not declared as fixed-language, so it inherits the reader's locale`,
    );
    for (const reader of LOCALES) {
      assert.equal(
        pageLanguage(path, reader),
        locale,
        `${path} claims to be ${pageLanguage(path, reader)} for a ${reader} reader`,
      );
    }
  }
});

// ── the search-result line (w43 seo-head) ──────────────────────────────────

/**
 * The word each language searches for the product with. The ten titles used
 * to be the hero slogan — "Stop re-reading. Start remembering.", "다시 읽지
 * 마세요…" — and not one of them named flashcards in any language, which is
 * the strongest on-page signal there is and the line a person clicks.
 */
const PRODUCT_TERM: Record<Locale, RegExp> = {
  en: /flashcard/i,
  es: /flashcards/i,
  fr: /fiches de révision/i,
  pt: /flashcards/i,
  de: /Karteikarten/,
  hi: /फ़्लैशकार्ड/,
  zh: /闪卡/,
  ja: /暗記カード|フラッシュカード/,
  ko: /플래시카드/,
  si: /ෆ්ලෑෂ්කාඩ්/,
};

/** What the page's `<title>` and meta description say, as Next resolves them. */
async function headOf(locale: Locale): Promise<{ title: string; description: string; og: string; tw: string }> {
  const meta: Metadata =
    locale === DEFAULT_LOCALE ? (await import("../app/page")).metadata : await localeLandingMetadata(locale);
  const og = meta.openGraph as { title?: unknown } | undefined;
  const tw = meta.twitter as { title?: unknown } | undefined;
  // `/` shares the root layout's segment, where `%s · Stydra` does not apply,
  // so it writes the brand on itself; the nine below it get it from the template.
  let title: string;
  if (locale === DEFAULT_LOCALE) {
    const absolute = (meta.title as { absolute?: unknown } | null)?.absolute;
    assert.equal(typeof absolute, "string", "/'s title should be `absolute`, the template does not reach it");
    assert.ok(String(absolute).endsWith(" · Stydra"), `/'s title "${absolute}" drops the brand`);
    title = String(absolute).slice(0, -" · Stydra".length);
  } else {
    assert.equal(typeof meta.title, "string", `${localeHomePath(locale)}'s title should be a plain string through the template`);
    title = String(meta.title);
  }
  return { title, description: String(meta.description ?? ""), og: String(og?.title ?? ""), tw: String(tw?.title ?? "") };
}

test("all ten landings name the product in their own language's search words, not the slogan", async () => {
  const seen = new Map<string, Locale>();
  for (const locale of LOCALES) {
    const path = localeHomePath(locale);
    const { title, description, og, tw } = await headOf(locale);
    assert.match(title, PRODUCT_TERM[locale], `${path}'s <title> "${title}" does not name the product`);
    assert.match(og, PRODUCT_TERM[locale], `${path}'s og:title does not name the product`);
    assert.match(tw, PRODUCT_TERM[locale], `${path}'s twitter:title does not name the product`);
    assert.match(description, PRODUCT_TERM[locale], `${path}'s description does not name the product`);
    // The ` · Stydra` template adds 9; Google shows about 60 before cutting.
    assert.ok([...title].length <= 60, `${path}'s title is ${[...title].length} characters before " · Stydra"`);
    assert.ok(
      [...description].length >= 50 && [...description].length <= 155,
      `${path}'s description is ${[...description].length} characters — Google shows about 155`,
    );
    assert.doesNotMatch(title, /Stydra/, `${path}'s title names the brand, which the template already appends`);
    const clash = seen.get(title);
    assert.equal(clash, undefined, `${path} and ${clash && localeHomePath(clash)} share a title`);
    seen.set(title, locale);
  }
  assert.notEqual(
    (await headOf(DEFAULT_LOCALE)).title,
    "Stydra — Stop re-reading. Start remembering.",
    "/ is back on the layout's slogan default",
  );
});

test("a locale landing keeps the hero as its h1 and the search line only in its head", async () => {
  // The table is server-only: not a dictionary key, so the ten browser
  // dictionaries do not carry it.
  for (const locale of LOCALES) {
    assert.ok(!src(`lib/i18n/dictionaries/${locale}.ts`).includes(SEO_META[locale].title), `${locale}.ts carries the SEO title`);
  }
  assert.doesNotMatch(src("components/LocalizedLanding.tsx"), /title = `\$\{L\.hero\.titleLine1\}/);
});

test("the translated landings take their language row from the home's component, not a copy of it", () => {
  // The copy is how the nine drifted: 30 px rows where the home's are 44, and
  // (w44, footer-prefetch) eight other languages' landings fetched on scroll
  // after the home's row had stopped. One list, in components/LocaleLinks.tsx.
  const landing = withoutComments(src("components/LocalizedLanding.tsx"));
  assert.match(landing, /<LocaleLinks\b[^>]*\bcurrent=\{locale\}/, "LocalizedLanding does not render <LocaleLinks current={locale}>");
  assert.doesNotMatch(landing, /\bLOCALES\s*\.\s*(filter|map)\b/, "LocalizedLanding lists the locales itself again");
  assert.doesNotMatch(landing, /\bLOCALE_NAMES\b/, "LocalizedLanding prints the language names itself again");
  assert.doesNotMatch(landing, /\bhrefLang=/, "LocalizedLanding writes its own hreflang anchors again");
});

/** The headers next.config.ts sends on `path`, matched the way the server matches them. */
async function headersAt(path: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const entry of await nextConfig.headers!()) {
    const match = getPathMatch(entry.source, { strict: true, removeUnnamedParams: true, regexModifier: (r) => modifyRouteRegex(r), sensitive: false });
    if (match(path) === false) continue;
    for (const { key, value } of entry.headers) out.set(key.toLowerCase(), value);
  }
  return out;
}

test("each landing says its language in a Content-Language header, and no other page claims one", async () => {
  // The served <html lang> is "en" on all ten (one static root layout,
  // corrected in the browser by lib/i18n/pre-hydration.ts), so a crawler that
  // runs no JavaScript reads /ko as English without this header.
  for (const locale of LOCALES) {
    const path = localeHomePath(locale);
    assert.equal((await headersAt(path)).get("content-language"), locale, `${path} sends no Content-Language: ${locale}`);
  }
  for (const path of ["/try", "/auth", "/upload", "/es/x", "/kor", "/pdf-to-flashcards", "/share/ab12"]) {
    assert.equal((await headersAt(path)).get("content-language"), undefined, `${path} claims a language it does not fix`);
  }
});

test("/ tells search engines the site's name in a WebSite node", () => {
  const graph = homeJsonLd({ "@type": "FAQPage", mainEntity: [] })["@graph"] as Array<Record<string, unknown>>;
  const site = graph.filter((n) => n["@type"] === "WebSite");
  assert.equal(site.length, 1, "/'s JSON-LD has no WebSite node");
  assert.equal(site[0].name, "Stydra");
  assert.equal(site[0].url, canonicalUrl("/"));
  assert.equal(site[0].inLanguage, "en");
  assert.equal(site[0].alternateName, "stydra.xyz");
  assert.deepEqual(Object.keys(site[0]).sort(), ["@type", "alternateName", "inLanguage", "name", "url"], "nothing invented");
  assert.ok(graph.some((n) => n["@type"] === "FAQPage") && graph.some((n) => n["@type"] === "SoftwareApplication"));
  assert.match(withoutComments(src("app/page.tsx")), /const jsonLd = homeJsonLd\(\{ "@type": "FAQPage", mainEntity: faqs \}\);[^]*JSON\.stringify\(jsonLd\)/, "app/page.tsx does not emit homeJsonLd");
});
