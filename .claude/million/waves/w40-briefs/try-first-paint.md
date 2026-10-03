# try-first-paint — /try paints in the ad's language from the first frame (+ BrowserHint off a refused, stashed paste)

Size M. Stage: ad click -> /try first paint (every Meta ad lands on /try?lang=CODE, META-ADS-RUNBOOK.md:185).

## Problem A (verified in code; measured by the auditor)
- app/try/layout.tsx has no first-paint script; app/try/page.tsx has 0 fpText/fpSplit marks (app/auth/page.tsx has 14). The eyebrow (~:2162),
  H1 (:2170-2171), sub (:2181), label (:2301), placeholder (:2360), CTA (:2469) render plain t() strings, so the page is English until the
  dictionary chunk lands and hydrates.
- Auditor's harness (scratchpad/fv/h/h5.mjs, h5s.mjs, h10.mjs; fake Supabase, kill switch, /api/try intercepted): at 1.6 Mbps/150 ms English
  from ~0.7 s to ~3.1-3.3 s in es/pt/hi/si; at Slow-4G 1.8 -> 7.0 s. The swap is the only layout shift: CLS es 0.048, hi 0.046, pt 0.116,
  si 0.177; in si the notes box moves 50 px and the primary 429-473 -> 479-523, so an early tap on the English CTA lands in the textarea.
Who/cost: every non-English paid click (each ad set is one non-English geo) on slow LK/IN/BR mobile networks, in the bounce window.

## Fix A — reuse /auth's pattern exactly
1. lib/i18n/first-paint-script.ts: TRY_FIRST_PAINT_KEYS (above-the-fold only: growth.try eyebrow/heading/sub/label/placeholder/cta, the topic door,
   photo and sample buttons, the footnote sentences via fpSplit where they hold links, login link, nav.language, plus whatever else is in the first
   844 px), tryFirstPaintTable() and tryFirstPaintScript() built on the existing private `firstPaintScript(table, keys)` (:200) — the way
   authFirstPaintScript/inviteFirstPaintScript are. Keys with {count}/{vars} must be filled the way inviteFirstPaintRow does, or left null.
   Keep the table small (it is inline in every /try HTML): measure the HTML size before/after and report it.
2. app/try/layout.tsx: render the style + script AFTER {children} inside their own <Suspense fallback={null}>, exactly as app/auth/layout.tsx does
   (keeps the page boundary under React's inline-chunk budget). Keep metadata and JSON-LD unchanged.
3. app/try/page.tsx: spread fpText/fpPlaceholder/fpSplit/fpLang (lib/i18n/first-paint.ts) onto those elements, pass firstPaint/prepaint to
   LanguageSelector/BrowserHint if they support it (as /auth does), and call settleFirstPaint(locale) once the locale is ready (app/auth/page.tsx:137-139).
   No new dictionary keys. Do not mark the CTA's streaming label.

## Problem B (verified) — fold-in, one condition
app/try/page.tsx:3364 draws BrowserHint ("Open this in your browser" + Copy link) under `!hasPack && !accountId` only. After a refusal
(demo_day_global / demo_ip_used) the visitor's paste is stashed in this webview's localStorage for signup (`draftStashed`, :629; SpentCta :395);
following the hint opens Safari with no draft and the same refused IP. The comment at :3352-3363 states the rule "only while there is nothing to lose".
Fix B: also require `!draftStashed`. Pre-demo case (nothing typed) unchanged.

## Owned files
lib/i18n/first-paint-script.ts, app/try/layout.tsx, app/try/page.tsx, new tests/try-first-paint.test.ts, new tests/try-browser-hint.test.ts.

## Tests (must fail on main)
- tests/try-first-paint.test.ts modelled on tests/auth-first-paint.test.ts: every TRY key resolves in all ten locales (or is null by rule),
  the layout renders the script after children in a Suspense, the page marks each above-the-fold key and every marked key is in TRY_FIRST_PAINT_KEYS.
- tests/try-browser-hint.test.ts: source pin that the BrowserHint gate includes !draftStashed.
- tests/auth-first-paint.test.ts and tests/invite-first-paint.test.ts stay green.

## Reproduce / measure (heavy steps behind the flock; fake Supabase; kill switch; /api/try intercepted, never real)
Re-run the auditor's h5/h5s/h10 harness before and after at 390x844, IG iOS UA, CPU 4x, 1.6 Mbps/150 ms: before the first sample is English in
es/pt/hi/si with the CLS above; after the first sample is in the target language, CLS <= 0.01, no hydration warning. en unchanged;
?lang=en after a stored si paints English; a failed dictionary chunk settles back to English. h7.mjs: after a 429 refusal with a stashed paste no
"Open this in your browser"; a fresh /try still shows it. 87/87 static pages. Mutants: remove one mark; drop !draftStashed.

## Do not change
The demo logic, refusal handling, empty-box disabled rule (a separate future item), tap sizes, metadata/JSON-LD, the /auth and /invite tables.
