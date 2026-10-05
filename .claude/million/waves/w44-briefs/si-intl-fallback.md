# si-intl-fallback — Sinhala dates and lists print in English on desktop Chrome (no si ICU data)

## Problem (auditor reproduced in installed Chrome 154 headless; code verified)
- `Intl.DateTimeFormat.supportedLocalesOf(["si-LK"]).length === 0`;
  `new Intl.DateTimeFormat("si-LK",{weekday:"short",month:"short",day:"numeric"})` -> "Wed, Oct 7";
  `new Intl.ListFormat("si-LK",{type:"disjunction"})` -> "JPG, PNG, or WebP". hi/ko/ja/zh/de native in the same run.
  Node 24 returns Sinhala ("වප් 7 බදාදා", "JPG, PNG, හෝ WebP").
- lib/i18n/format.ts:41-48 documents the gap and deliberately does nothing (`safely` only catches throws).
  formatDate :107, formatList :210, formatMonthShort :342.
- English lands inside Sinhala sentences at: lib/next-review.ts:138 (the return day on the review summary, home,
  dashboard), app/signed-in-home.tsx:674, components/StudyHeatmap.tsx:76,86, app/dashboard/page.tsx:1539,
  app/knowledge/page.tsx:243, lib/image-mime.ts:73, app/upload/page.tsx:2816-2825.
- Not verified: Android Chrome / WebView and Safari. Say so in the report.

## Who / cost
Sinhala readers on desktop Chrome (the influencer audience the locale exists for): "Wed, Oct 7" as the day to come back.

## Fix (lib/i18n/format.ts only)
- A cached `hasLocaleData(locale)` per formatter kind (DateTimeFormat.supportedLocalesOf / ListFormat.supportedLocalesOf
  on bcp47(locale), guarded for a missing ListFormat).
- When false and locale is "si": format from small hand-written tables: 7 weekdays (long/short), 12 months
  (long/short), composed for exactly the option shapes the app uses: grep every formatDate/formatMonthShort/formatList
  call site and list the shapes in a comment ({weekday short, month short, day}, {weekday long, month long, day},
  {year, month long, day}, default {year, month short, day}, {month short}, ...), plus list joiners for disjunction
  (හෝ) and conjunction (සහ) in Node's exact punctuation. Respect the `timeZone` option the call sites pass.
  Any other option shape keeps today's behaviour (runtime Intl).
- A runtime WITH data never takes the table path. Rewrite the comment at :36-49.

## Owned files
lib/i18n/format.ts, tests/si-intl-fallback.test.ts (new)

## Before / after
Before: the Chrome check above (scratchpad/leftovers/cdp.mjs if still present). After, harness with an si account:
the /review summary's return day, the signed-in home date, the heatmap month labels are Sinhala; /upload's
unsupported-file error shows හෝ; hi and ko output unchanged in the same browser run; no hydration warning on `/` and
/si (server Node has data, the browser does not: check the server/client text of any SSR'd date matches or is client-only).

## Tests that must fail on main
- with supportedLocalesOf stubbed empty, the fallback's output equals Node's own full-ICU Intl output BYTE FOR BYTE for
  each shape across at least 14 dates (every weekday, every month, a year boundary) and for 1-, 2- and 3-item lists.
- with data present, the fallback is never taken (spy).
- Mutants: one month name, one weekday, the joiner, the hasLocaleData check inverted.

## Do not change
Any dictionary, any call site, any other locale's output, number/plural formatting.

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
