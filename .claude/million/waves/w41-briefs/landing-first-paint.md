# landing-first-paint — `/`'s hero in the reader's language from the first frame

## Problem (verified in code on main; auditor measured)
app/landing-page.tsx has 0 `fpText` marks (app/try/page.tsx has 12). The hero (:912-949:
landing.hero.eyebrow, titleLine1, titleStart, titleHighlight, subtitle, ctaSecondary, ctaPrimary,
reassurance) prerenders in English; the locale swaps only when the dictionary chunk arrives after
hydration (app/language-provider.tsx:124-185, `adoptLocale`). lib/i18n/pre-hydration.ts already
knows the language before paint, but has no words. /try (265cbe8), /auth and /invite solve this
with first-paint tables in lib/i18n/first-paint-script.ts (AUTH_FIRST_PAINT_KEYS :55,
TRY_FIRST_PAINT_KEYS :385, internal `firstPaintScript` :212, `tryFirstPaintScript` :437) inlined
by a server layout (app/try/layout.tsx:93-110, its own Suspense boundary).
Auditor (local build, Fast 3G + CPU 4x, signed out, empty storage, browser locale only; harness
scratchpad/w41mob): es English 1.80 s -> Spanish 5.39 s CLS 0.030; ko 1.70 -> 5.73 CLS 0.044;
si 360x740 1.71 -> 5.96 CLS 0.290 (hero demo card 125 -> 35 px, CTAs move 398->469->511);
hi CLS 0.178; pt Slow 3G English 5.37 s -> 17.66 s. en control CLS 0.0005.

## Who / cost
Every non-English phone landing on stydra.xyz (Instagram bio link, organic, shared links): the
hero rewrites itself and the CTAs jump 70-110 px under the thumb ~4 s in. Top of the funnel in
the markets the ads buy.

## Fix
Mirror try-first-paint:
- In lib/i18n/first-paint-script.ts add LANDING_FIRST_PAINT_KEYS + row/table/script builders
  (reuse the internal firstPaintScript and the word helpers; no new mechanism). Keys: the hero
  keys above, the nav's Log in and Try/short labels and language button label, and whatever text
  the hero demo card shows (that card's height change is most of si's CLS — include its strings or
  the CLS target fails).
- Inline the script (and authFirstPaintStyle if the fonts need it, as /try does) from app/page.tsx
  in its own Suspense boundary after the page, like app/try/layout.tsx. app/page.tsx stays a
  server component; JSON-LD unchanged.
- Spread `fpText(key)` on those nodes in app/landing-page.tsx. Handle the h1's three parts and the
  <br>/<span> structure the way /try handles split strings (TRY_SPLIT_PATTERN) if needed.
- Must not touch the signed-in branch of landing-page; hydration must produce 0 warnings (follow
  exactly how /try avoids mismatches).
- Keep the HTML cost bounded: hero + nav only. Report the gzipped HTML delta for `/`.
The nine fixed-language landings (/es, /si, ...) are separate pages — leave them.

## Owned files
lib/i18n/first-paint-script.ts, app/page.tsx, app/landing-page.tsx,
new tests/landing-first-paint.test.ts.

## Tests that must fail on main
landing-first-paint.test.ts, modelled on tests/try-first-paint.test.ts: every LANDING key resolves
in all ten dictionaries, every key has an fpText mark in landing-page.tsx and every hero fpText is
in the table, app/page.tsx inlines the landing script, and the script run against the prerendered
hero (jsdom-free string check as try's test does) turns it into si/es text. Existing landing-*,
try-first-paint, auth-first-paint tests stay green.

## Reproduce / measure (heavy steps under the flock lock)
Fast 3G + CPU 4x, signed out, empty storage, locale si-LK / hi-IN / ko-KR / es-ES, 360x740 and
320x568; fake Supabase, kill switch, never load production. Before: English h1 from ~1.7 s, swap
5.4-6.0 s, CLS si 0.29 / hi 0.18. After: target language at FCP in 8/8 runs, no swap at hydration,
CLS < 0.05 (si font swap aside), 0 hydration warnings; with JS blocked the hero is translated;
en unchanged at CLS ~0.

## Must not change
/try's, /auth's and /invite's tables and scripts (refactor shared helpers only if behaviour-neutral
and their tests stay green), copy, hero hrefs, the signed-in landing.
