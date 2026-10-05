# share-head — the home page's share-card head lags its search head

## Problem (auditor: curl of a local build; code verified)
- app/page.tsx:22-30: `title = seo.title + " · Stydra"` goes to og:title and twitter:title, while /es /ja /ko /de /hi
  /si /zh carry og/twitter titles without the suffix (og:site_name "Stydra" is on all ten).
- app/page.tsx:27-28: `tweet:` is still the old sentence ("Turn your notes into flashcards, quizzes and study guides in
  seconds — ..."), so twitter:description differs from the meta and og descriptions w43 wrote.
- `/` emits no og:locale; the nine emit es_ES ... si_LK.
- CJK descriptions: zh 53, ja 82, ko 89 characters: ja and ko are cut by width in results.
- Session 53 (d)5 seo-head notes list all four.

## Who / cost
Previews when the home link is pasted into X, iMessage, KakaoTalk; a truncated ja/ko snippet. Cosmetic; cheapest item of the wave.

## Fix
- Drop the stale `tweet` override so X shows the same sentence as search.
- og:locale en_US for `/` (through shareMeta or the page, the way the nine get theirs).
- One rule for the brand on og/twitter titles on all ten: site_name already carries it, so `/`'s og:title and
  twitter:title lose " · Stydra". The `<title>` of `/` KEEPS the suffix (a branded search matches it; see the comment at
  app/page.tsx:15-20).
- Shorten the ja and ko descriptions in lib/i18n/seo-meta.ts to about 70 full-width characters, keeping the product
  term (フラッシュカード / 플래시카드) and the meaning; no new claims. Say in your report that no native reader has seen them.

## Owned files
app/page.tsx, lib/i18n/seo-meta.ts, lib/public-pages.ts, tests/share-head.test.ts (new)
(tests/locale-pages.test.ts belongs to footer-prefetch: if an existing assertion there pins the old strings, report it
to the integrator instead of editing; update SEO-PLAN.md only if it quotes the changed strings.)

## Before / after
curl the built `/` and the nine landings and diff og:title, twitter:title, twitter:description, og:locale: before, `/`
differs from the nine in three of four; after, one rule holds on all ten. `<title>`, meta description, canonical,
hreflang and Content-Language byte-identical to main except the ja/ko description text.

## Tests that must fail on main
tests/share-head.test.ts compares the og/twitter fields across all ten metadata objects (suffix rule, description
equality with the meta description, og:locale present on all) and bounds the CJK descriptions' length.

## Do not change
Any `<title>`, the en description, JSON-LD, the sitemap, hreflang. Search numbers are not comparable across w43's
deploy already; do not move titles again.

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
