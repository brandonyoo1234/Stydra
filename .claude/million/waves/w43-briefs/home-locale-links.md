# home-locale-links — no English page links to the nine locale landings

## Problem (verified on main c0345c2)
- The home footer (app/landing-page.tsx ~1469-1622) has an English-only "Guides" nav (~1546-1560)
  whose own comment says linking from the homepage "is also how a crawler discovers them without
  relying on the sitemap" — but there is no link to /es /fr /pt /de /hi /zh /ja /ko /si anywhere on
  `/`. The home's LanguageSelector (components/LanguageSelector.tsx:57, :106) is <button>s rendered
  only when open, so a crawler sees no URL. LocalizedLanding already has the right pattern
  (components/LocalizedLanding.tsx:806-822: LOCALES.map -> <Link href={localeHomePath(l)}
  hrefLang lang>{LOCALE_NAMES[l]}</Link>), but the nine locale pages only link to each other.
- Auditor's curl of every sitemap <loc> on a local build: `/`, /try, /example, all intent and /vs
  pages = 0 body links to a locale landing; each locale page = 8.
- Who/cost: the homepage holds nearly all link equity (branded search 11/17 clicks; 7 pages indexed,
  SESSIONS.md GSC note); the ten-language landings were the main code-side SEO bet and get no
  internal link from it. Plainly right, cheap.

## Fix
- New components/LocaleLinks.tsx (server-safe, no hooks): a `<nav aria-label=...>` listing
  LOCALES except a given `current` as next/link anchors with href=localeHomePath(l), hrefLang and
  lang=bcp47(l), text LOCALE_NAMES[l], each with a >=44 px tap target (the footer's
  `inline-flex min-h-11 min-w-11` pattern).
- Render it in the home footer (app/landing-page.tsx) for every locale (hrefs are fixed URLs), next
  to the Guides nav, labelled by the existing `nav.language` key (en.ts has `nav.language`; check).
- Do NOT refactor LocalizedLanding to use it (seo-head owns that file) — leave a one-line note in your
  report that the two can share the component later.
- Fonts: language names in Sinhala/Devanagari/CJK on the English home must not pull extra web fonts
  or shift layout — check tests/landing-latin-ext-deferred.test.ts and landing-system-mono; if
  needed render the names in the system font stack. Check tests/landing-i18n.test.ts's cap on the
  footer's untranslated exemption.

## Owned files
components/LocaleLinks.tsx (new), app/landing-page.tsx, tests/home-locale-links.test.ts (new).
Not tests/locale-pages.test.ts, components/LocalizedLanding.tsx, app/page.tsx (seo-head owns them).
Not components/LoadFailed.tsx (chunk-load-recovery) — leave the outage screen (:775-788) as is.

## Reproduce before / measure after
- Build (fake Supabase env, never the real one), serve locally; for each sitemap <loc>,
  `curl -s localhost:PORT$p | grep -oE '<a [^>]*href="/(es|fr|pt|de|hi|zh|ja|ko|si)"' | wc -l`.
  Before `/` = 0; after `/` = 9.
- Chrome (kill switch on) at 360 px, en and si: no hydration warning, CLS 0, no horizontal
  overflow, no new font request in the network log; the signed-in home (data-auth "in") does not show
  the marketing footer (unchanged).

## Tests that must fail on main
- New test: the home's server render / source contains a link to every localeHomePath(l) except en,
  with hrefLang. Mutation: delete the nav -> fails (shasum backup, restore byte-for-byte).

## Do not change
- The Guides nav, the first-paint script tables, LanguageSelector. Heavy steps only under flock
  heavy.lock; the four AGENTS.md checks.
