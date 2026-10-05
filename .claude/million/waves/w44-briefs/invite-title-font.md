# invite-title-font — /invite holds a Latin pack name in the system face for hi and si readers until load

## Problem (by code; NOT yet measured: measure first)
- w42 (cefbc5a) fixed /share: authFirstPaintStyle puts `.font-display` in the system stack while FP_FONT_ATTR is set
  (lib/i18n/first-paint-script.ts:174-181), so a Latin title wrapped to two lines until `load` and one after (36 px
  jump at 390 px, CLS 0.0348). shareFirstPaintStyle (:605-612) keeps `var(--font-display)` first.
- /invite still uses the old style: app/invite/[token]/layout.tsx:151 emits `authFirstPaintStyle()`, and
  app/invite/[token]/InviteView.tsx:527 server-renders the pack's own name (the owner's text, nearly always Latin) in
  `font-display text-3xl sm:text-4xl font-bold`, larger than /share's title, with the Join button below it.
- tests/invite-locale-join.test.ts:381 pins the current call.

## Who / cost
A Hindi or Sinhala friend opening a study-group invite on a phone: the title rewraps at load and Join moves. Near-zero volume.

## Step 1: measure on main
Harness: fake Supabase answering the invite read (status ok), `?lang=hi` and `?lang=si`, 390x844 and 360x740, Slow 4G
throttle, invite titled "Cell biology basics" and one longer Latin title ("Introduction to Organic Chemistry II").
Record the h1 height and the Join button's top before and after `load`, and CLS.
**If no cell shows a shift, stop: report the numbers and ship nothing.**

## Step 2: fix (if it shifts)
- app/invite/[token]/layout.tsx: import and emit `shareFirstPaintStyle()` instead of `authFirstPaintStyle()`.
- Confirm Bricolage is not newly requested earlier for a non-Latin title (it has no Devanagari/Sinhala glyphs) and
  that the Noto file is still asked for only after `load`.
- Update the source pin at tests/invite-locale-join.test.ts:381 and add the css assertion
  tests/share-first-paint.test.ts (~:413) makes: display face first for hi and si, for the invite layout.

## Owned files
app/invite/[token]/layout.tsx, tests/invite-locale-join.test.ts
(lib/i18n/first-paint-script.ts belongs to first-paint-login-and-si: do not edit; use the exported function as is.
That item also changes FONT_WAIT.si, so re-read your numbers are for main's stack and say so.)

## After
Same eight cells: Join button top unmoved across `load`, CLS not above main, the untitled-pack heading (our translated
word) unchanged, en/ko invites byte-identical in the served style.

## Tests that must fail on main
The updated pin and the css assertion. Mutant: swap back to authFirstPaintStyle -> red.

## Do not change
InviteView, the invite script/table, the join flow (w36 locale + join kept).

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
