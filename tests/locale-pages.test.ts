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
