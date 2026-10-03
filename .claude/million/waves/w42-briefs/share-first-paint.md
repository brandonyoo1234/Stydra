# share-first-paint: /share paints its chrome in the reader's language from the first frame

## Problem (verified in code; auditor measured)
lib/i18n/first-paint-script.ts has AUTH_ (:55), INVITE_ (:289), TRY_ (:385) and LANDING_ (:463)
first-paint tables, each inlined by a route (app/auth/layout.tsx, app/invite/[token]/layout.tsx,
/try, /). Nothing for /share: app/share/[share_id]/ has no layout.tsx, and SharePackView.tsx's
t() strings (nav ~642-643, label ~679, save doors ~300-307, card labels ~140-148, the closing
CTA) are English in the server HTML. Auditor (Android UA, 360x740, Fast 3G + CPU 4x, signed out):
si-LK English from FCP 871 ms until 3512 ms then Sinhala, CLS 0.067 (en 0); ko-KR 920->3289 ms;
hi-IN 865->3388 ms; en-US with ?lang=si 926->3524 ms; with /_next JS blocked: English for good.
Listed open in SESSIONS.md Session 47 (d)4 and Session 48.

## Who / cost
Every non-English friend opening a shared pack (nearly always a phone webview): 2.5-3 s of English
buttons over their own-language cards, then a layout shift under the signup doors — on the only
free acquisition loop. Same fault /, /try, /auth and /invite were fixed for.

## Fix
Mirror app/invite/[token]/layout.tsx and INVITE_FIRST_PAINT_KEYS:
- SHARE_FIRST_PAINT_KEYS + shareFirstPaintTable/Script in first-paint-script.ts: the share.* chrome
  (sharedPack, signUpFree, saveIntro, createFreeAccount, logIn, cta*), pack.share, pack.question,
  pack.clickToReveal, pack.answer, share.clickToSeeQuestion (use the exact keys SharePackView
  renders; verify each). Plurals/vars only if the script supports them, else leave them.
- New app/share/[share_id]/layout.tsx inlining the script after children and the si/hi font-wait
  style (authFirstPaintStyle) as /invite does; keep page.tsx's generateMetadata working.
- fpText(...) marks in SharePackView.tsx; per-card labels marked by attribute so one entry writes all.
- Optional, small: in SharePackView.shareLink, add the reader's locale (urlWithLangParam from
  lib/i18n/config.ts, import only; do not edit config.ts) when locale != en and the URL has no lang.
No new keys.

## Owned files
lib/i18n/first-paint-script.ts, new app/share/[share_id]/layout.tsx,
app/share/[share_id]/SharePackView.tsx, new tests/share-first-paint.test.ts (modelled on
tests/invite-locale-join.test.ts / tests/try-first-paint.test.ts).

## Reproduce / measure (local production build, fake Supabase, kill switch; heavy steps under flock)
Re-run the auditor's matrix: si-LK, ko-KR, hi-IN, en-US?lang=si at 360x740 and 320x568, Fast 3G +
CPU 4x, plus a run with /_next JS blocked. Before: English chrome ~0.9-3.5 s, English for good
when blocked, si CLS 0.067. After: target language in the first frame in every run including the
blocked one, no swap, si CLS <= en baseline. en HTML text byte-identical; report the HTML size cost
(gzipped) of the inlined table. No hydration warnings in en and si.

## Tests that must fail on main
Every SHARE key exists in all ten dictionaries and is marked in SharePackView; the share layout
inlines the script; the table covers every marked element. Mutation-check one mark and the layout.

## Must not change
first-paint.ts's reader guess (GUESS_HIDDEN, shareReader), the save intent/claim flow, the
AUTH/INVITE/TRY/LANDING tables' contents and their pinned byte budgets, app/share/[share_id]/page.tsx
data reads, the OG image.
