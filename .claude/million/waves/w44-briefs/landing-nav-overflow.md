# landing-nav-overflow — the home header's Try button is clipped in es, fr, ja, de, si on small phones

## Problem (auditor reproduced on a local build; code verified)
- app/landing-page.tsx:871-921: one non-wrapping flex row: logo + "Stydra" wordmark (shrink-0, ~95 px), language
  picker (~56), login link (`whitespace-nowrap px-2`), `/try` btn-glow (`whitespace-nowrap px-3`), inside `px-4`.
- Right edge of the /try button minus viewport width at `/?lang=<loc>`: es +52 (320), +28 (344), +12 (360);
  fr +28 (320), +4 (344); ja +30 (320), +6 (344); si +37 (320), +13 (344); de +17 (320). en/pt/hi/zh/ko fit.
  scrollWidth stays at the viewport: the button is clipped, not scrollable.

## Who / cost
Spanish readers on 360 px Android (the commonest width) and fr/ja/si/de readers on 320-344 px: the only filled button in
the header (the no-signup demo door) is cut off on the first frame. The hero CTA below is intact.

## Fix
Let the wordmark give way before the buttons do. Options, pick by measurement: hide the "Stydra" text below a width
where the row cannot fit (the logo mark stays and keeps the link's accessible name via aria-label), and/or tighten the
login link's and the row's padding/gap below `sm`. Must not depend on JS measurement (first paint is server-rendered
English plus the first-paint script) and must add no layout shift when the words swap to the reader's language.
English at >= 360 px stays pixel-identical (wordmark visible).

## Owned files
app/landing-page.tsx, tests/landing-first-paint.test.ts
(app/globals.css only if a utility cannot say it: ask first in your report rather than editing it.)

## Before / after (harness)
`/?lang=<loc>` for all ten languages x widths 320/344/360/375/390: read the /try nav link's
getBoundingClientRect().right. Before: 372 at 360 for es; at 320 es 372, ja 350, si 357, de 337, fr 348.
After: right <= viewport width in all 50 cells, login link and language picker still fully on screen and each >= 44 px
tall hit area, en at 360+ unchanged (screenshot diff of the header), CLS unchanged (0.000-0.001). Also check the
signed-out paid-return strip and the dictionary-load-failure line above the header still fit.

## Tests that must fail on main
A browserless test on the rendered/ source nav row: the wordmark is no longer an unshrinkable sibling of two nowrap
controls below the chosen width. Mutant: restore the unconditional wordmark -> red.

## Do not change
Any word (the /try copy freeze and all dictionary text stay), link targets, the lg nav, the hero, the first-paint
attributes (`fpText`).

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
