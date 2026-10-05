# seo-head — slogan titles with no search term on / and the nine locale landings; no WebSite node; no Content-Language

## Problem (verified on main c0345c2)
- `/` title is the layout default "Stydra — Stop re-reading. Start remembering." (app/layout.tsx:105-108;
  og at app/page.tsx:16-18). The nine landings use the hero slogan as title and the subtitle as
  description (components/LocalizedLanding.tsx:411-435: title = titleLine1 + titleStart +
  titleHighlight). No title contains "flashcards", "tarjetas", "Karteikarten", "플래시카드"…; the
  intent pages already do it right (app/pdf-to-flashcards/page.tsx:12).
- `/` JSON-LD (app/page.tsx:51-71) has SoftwareApplication + FAQPage only — no WebSite node with the
  site name (what Google's site-name system reads) for the branded query that brings most clicks.
- Locale landings ship `<html lang="en">` (app/layout.tsx ~240, ~338; fixed only by JS in
  lib/i18n/pre-hydration.ts:66) and no Content-Language header, so non-JS crawlers (Bing/IndexNow
  -> Naver, AI crawlers) read /ko, /ja, /si as English. SEO-PLAN.md's "Verified" claim of lang="es-ES"
  in built output is stale.
- Organic today is branded only (17 clicks / 61 impressions in 28 days). Titles are the strongest
  on-page signal and the line people click.

## Fix
1. New lib/i18n/seo-meta.ts (server-only, NOT in en.ts so the client bundle does not grow):
   `Record<Locale, { title: string; description: string }>` (missing locale = tsc error). Each title
   names the product in that language + the inputs ("AI flashcard maker — turn notes and PDFs into
   flashcards"), <= ~60 chars before the " · Stydra" template; description <= ~155 chars, true to
   the product (free plan exists; no invented numbers). Use real search phrasing per language.
2. localeLandingMetadata uses it for title/description/og/twitter. Keep the hero as the on-page h1.
3. `/`: set the English title/description from the table in app/page.tsx (mind the `%s · Stydra`
   template — use `title: { absolute: … }` if needed) and share meta; leave layout's defaults for
   other pages unless they are the same string (then point them at the table).
4. app/page.tsx JSON-LD: add `{ "@type": "WebSite", name: SITE_NAME, alternateName: "stydra.xyz",
   url: canonicalUrl("/"), inLanguage: "en" }`. No ratings, nothing invented.
5. next.config.ts headers(): `Content-Language` per locale from LOCALES/localeHomePath, plus "en"
   for `/`. Pages must stay static (87/87, x-nextjs-prerender). Correct SEO-PLAN.md's Verified line.
6. Bump `updated` for `/` and the locale rows in lib/public-pages.ts (:74, :126 area) to today.

## Owned files
lib/i18n/seo-meta.ts (new), components/LocalizedLanding.tsx, app/layout.tsx, app/page.tsx,
next.config.ts, lib/public-pages.ts, SEO-PLAN.md, tests/locale-pages.test.ts.
Not app/landing-page.tsx (home-locale-links).

## Reproduce before / measure after
- Build with the fake Supabase env; `curl -s :PORT/$l | grep -o '<title>[^<]*'` and the meta
  description for all ten: before slogans; after each names its product term. `curl -sI :PORT/ko |
  grep -i content-language` -> "ko" (all nine + `/` en). Extract `/`'s ld+json: WebSite present.
- Build stays 87/87; locale pages stay prerendered.

## Tests that must fail on main
- tests/locale-pages.test.ts (:172-191 area): each locale title contains its product term (a
  per-locale list in the test); titles unique; description length bound; headers() covers every
  LOCALES entry; `/` graph has a WebSite node named Stydra.

## Do not change
- hreflang/alternates, canonical URLs, the hero copy in the dictionaries, the FAQPage markup.
  No live indexing calls (`npm run indexnow` is the integrator's/owner's, after deploy).
  Heavy steps only under flock heavy.lock; the four AGENTS.md checks.
