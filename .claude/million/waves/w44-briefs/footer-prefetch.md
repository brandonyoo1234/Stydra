# footer-prefetch — scrolling to the home footer fires 87 prefetches, 36 for the nine language landings

## Problem (auditor measured on a local build; code verified)
- `/` at 390x800, scroll to the bottom: 87 `?_rsc=` requests in 4 s. /es /fr /pt /de /hi /zh /ja /ko /si take 4 each
  (36 requests, ~90 KB compressed, ~400 KB decoded); the rest are /vs/*, the intent pages, /privacy (16 KB), /terms,
  /feedback and two /auth links.
- components/LocaleLinks.tsx:42 plain `<Link>` with no prefetch prop; the same list is copied in
  components/LocalizedLanding.tsx:806-816 (with `py-1.5` taps, under 44 px); components/PublicFooter.tsx:72-91 legal rows.
- Session 53 (d)5: "the nine links prefetch on scroll (prefetch={false}?)", "LocalizedLanding.tsx keeps its own copy of
  the list", "the test renders only en (an en-only mutant and a hidden nav survive)".

## Who / cost
Every visitor who reads to the end of the home page downloads nine other languages' payloads on phone data. Waste, not conversion.

## Fix
- `prefetch={false}` on the language links in LocaleLinks, and on PublicFooter's legal rows (/privacy, /terms,
  /feedback, /privacy#choices). Read node_modules/next/dist/docs for this Next version's Link prefetch semantics first
  (AGENTS.md: this is not the Next you know) and confirm by the request log that `false` means no viewport prefetch.
- LocalizedLanding renders `<LocaleLinks current={locale}>` instead of its own copy (44 px taps come with it); keep its
  aria-label / heading equivalent and the visual colour if LocaleLinks allows a prop for it.
- Leave /try and /auth CTAs prefetching. Leave /vs and intent-page links alone unless they sit in the same row component.

## Owned files
components/LocaleLinks.tsx, components/LocalizedLanding.tsx, components/PublicFooter.tsx,
tests/home-locale-links.test.ts, tests/locale-pages.test.ts
(share-head must not edit tests/locale-pages.test.ts; it has its own test file.)

## Before / after (harness)
`/` at 390x800, scroll to the footer, count requests whose URL contains `_rsc`: before 87 (36 to the nine landings);
after 0 to the nine landings and 0 to /privacy, /terms, /feedback. Same on /es (its own list). Clicking a language link
still lands on the right page; hrefLang and lang attributes unchanged in the served HTML (curl the local build);
the nine links on `/` still count 9 and each is >= 44 px; CLS as main.

## Tests that must fail on main
- the prop is asserted on every language link and legal row.
- the test renders a non-English landing too: an en-only mutant and a `hidden` nav must now fail.
- LocalizedLanding no longer carries its own LOCALES.filter list.

## Do not change
The link text, order, hrefLang, the sitemap, any metadata.

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
