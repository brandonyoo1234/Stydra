/**
 * One rule for the share-card head on `/` and the nine translated landings.
 *
 * The ten are one cluster: the same product line in ten languages, each read
 * from lib/i18n/seo-meta.ts. Their search heads (`<title>`, meta description)
 * were made to agree in w43; the share heads were not, because `/` builds its
 * through `shareMeta` in app/page.tsx and the nine through
 * `localeLandingMetadata`, and nothing compared the two. So a home link pasted
 * into X carried a sentence the page no longer says anywhere else, its card
 * title said "… · Stydra" above an `og:site_name` that already says Stydra,
 * and it was the one page of the ten that named no `og:locale`.
 *
 * What is held here, on all ten metadata objects as Next receives them:
 *   - og:title and twitter:title are the table's title, with no brand suffix
 *     (og:site_name carries the brand) — while `/`'s `<title>` keeps it;
 *   - og:description and twitter:description are the meta description;
 *   - og:locale is the page's own language tag;
 *   - the zh/ja/ko descriptions fit the width a results page shows.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Metadata } from "next";

import { DEFAULT_LOCALE, LOCALES, bcp47, localeHomePath, type Locale } from "../lib/i18n/config";
import { SEO_META } from "../lib/i18n/seo-meta";
import { SITE_NAME, canonicalUrl, shareMeta } from "../lib/public-pages";
import { localeLandingMetadata } from "../components/LocalizedLanding";

type Head = {
  title: string;
  description: string;
  og: { title?: string; description?: string; locale?: string; siteName?: string; url?: string };
  tw: { title?: string; description?: string };
};

async function headOf(locale: Locale): Promise<Head> {
  const meta: Metadata =
    locale === DEFAULT_LOCALE ? (await import("../app/page")).metadata : await localeLandingMetadata(locale);
  const title =
    typeof meta.title === "string" ? meta.title : String((meta.title as { absolute?: unknown } | null)?.absolute ?? "");
  return {
    title,
    description: String(meta.description ?? ""),
    og: (meta.openGraph ?? {}) as Head["og"],
    tw: (meta.twitter ?? {}) as Head["tw"],
  };
}

/**
 * Width in full-width characters: a results page cuts a snippet by how wide it
 * draws, and a kana, hanzi or hangul syllable is twice a Latin letter or a
 * space. "PDF" and "YouTube" are in all three lines, so counting code points
 * would overstate them.
 */
function fullWidth(s: string): number {
  let n = 0;
  for (const ch of s) n += (ch.codePointAt(0) ?? 0) > 0x2e7f ? 1 : 0.5;
  return n;
}

test("the card titles on all ten landings are the search title without the brand, which og:site_name carries", async () => {
  for (const locale of LOCALES) {
    const path = localeHomePath(locale);
    const { og, tw } = await headOf(locale);
    assert.equal(og.title, SEO_META[locale].title, `${path}'s og:title`);
    assert.equal(tw.title, SEO_META[locale].title, `${path}'s twitter:title`);
    assert.equal(og.siteName, SITE_NAME, `${path}'s og:site_name`);
    assert.ok(!og.title?.includes(SITE_NAME), `${path}'s og:title repeats the brand og:site_name already states`);
    assert.ok(!tw.title?.includes(SITE_NAME), `${path}'s twitter:title repeats the brand`);
  }
});

test("/ keeps the brand on its <title>, where a branded search matches it", async () => {
  const { title } = await headOf(DEFAULT_LOCALE);
  assert.equal(title, `${SEO_META.en.title} · ${SITE_NAME}`);
});

test("a pasted link shows the sentence a search result shows, on all ten", async () => {
  for (const locale of LOCALES) {
    const path = localeHomePath(locale);
    const { description, og, tw } = await headOf(locale);
    assert.equal(description, SEO_META[locale].description, `${path}'s meta description`);
    assert.equal(og.description, description, `${path}'s og:description differs from its meta description`);
    assert.equal(tw.description, description, `${path}'s twitter:description differs from its meta description`);
  }
});

test("all ten name their own og:locale and og:url", async () => {
  const seen = new Set<string>();
  for (const locale of LOCALES) {
    const path = localeHomePath(locale);
    const { og } = await headOf(locale);
    assert.equal(og.locale, bcp47(locale).replace("-", "_"), `${path}'s og:locale`);
    assert.match(String(og.locale), /^[a-z]{2}_[A-Z]{2}$/, `${path}'s og:locale is not language_TERRITORY`);
    assert.equal(og.url, canonicalUrl(path), `${path}'s og:url`);
    seen.add(String(og.locale));
  }
  assert.equal(seen.size, LOCALES.length, "two landings claim one og:locale");
});

test("shareMeta states og:locale only for a page that names its language", () => {
  const plain = shareMeta({ path: "/terms", title: "Terms", description: "The terms." });
  assert.ok(!Object.hasOwn(plain.openGraph, "locale"), "a page that named no language got an og:locale");
  const ko = shareMeta({ path: "/terms", title: "Terms", description: "The terms.", locale: "ko" });
  assert.equal(ko.openGraph.locale, "ko_KR");
  // Nothing else moves when the language is named.
  const { locale: _locale, ...rest } = ko.openGraph;
  void _locale;
  assert.deepEqual(rest, plain.openGraph);
  assert.deepEqual(ko.twitter, plain.twitter);
});

test("the zh, ja and ko descriptions fit the width a results page shows", () => {
  for (const locale of ["zh", "ja", "ko"] as const) {
    const { description } = SEO_META[locale];
    const width = fullWidth(description);
    assert.ok(width <= 70, `${locale}'s description is ${width} full-width characters wide; about 70 are shown`);
    assert.ok(width >= 40, `${locale}'s description is ${width} wide, too short to say what the page offers`);
  }
  // What the shorter lines must still say: the product, what goes in, that it is free.
  assert.match(SEO_META.ja.description, /フラッシュカード/);
  assert.match(SEO_META.ja.description, /PDF/);
  assert.match(SEO_META.ja.description, /無料/);
  assert.match(SEO_META.ko.description, /플래시카드/);
  assert.match(SEO_META.ko.description, /PDF/);
  assert.match(SEO_META.ko.description, /무료/);
});
