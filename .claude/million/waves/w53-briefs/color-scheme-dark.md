# color-scheme-dark (S) — tell the browser the app is dark

Main: d75ac8f3.

## Problem and evidence
All five themes in lib/themes.ts are dark, and `color-scheme` is declared nowhere: `grep -rn 'color-scheme\|colorScheme'
app lib components` is empty; app/globals.css `:root` (line ~55) and the theme blocks have none; the `viewport` export at
app/layout.tsx:215 has no `colorScheme`. The audit measured on a production build of main (fake Supabase, headless Chrome):
- computed `color-scheme` on `<html>` is `normal`; system `Canvas` is rgb(255,255,255);
- `/onboarding` `#onboarding-exam` (app/onboarding/page.tsx:493): the native calendar glyph is black on the ~#0B1710
  field, invisible empty and filled, at 1280x720 and 390x844; with the scheme forced dark it is white. The same unstyled
  `<input type="date">` is at app/upload/page.tsx:3264, app/pack/[id]/page.tsx:3941 and :4444,
  app/dashboard/page.tsx:1712, components/SessionNextSteps.tsx:201;
- `/auth`: Chrome's autofill paints rgb(232,240,254) with black text inside the dark login card;
- first paint with the stylesheet delayed 2.5 s: canvas white; with the meta injected, rgb(18,18,18).
Shots: scratchpad/w53-theme/shots/native-date-combined.png (and native-onb-*.png).
Who: every desktop Chrome/Edge student at the exam-date field (onboarding step, the field that drives the countdown and
reminders); every returning student whose browser autofills /auth; slow-connection ad traffic (white flash).

## Fix
- app/layout.tsx: add `colorScheme: "dark"` to the `viewport` export (Next emits `<meta name="color-scheme" content="dark">`,
  which applies before any CSS).
- app/globals.css: `color-scheme: dark;` in the `:root` block. Put it BEFORE any in-block comment: Lightning CSS has
  dropped declarations after an in-block comment in this repo.
- Read `node_modules/next/dist/docs/` for the Viewport API of this Next version before writing (AGENTS.md).

## Owned files
app/layout.tsx, app/globals.css, tests/theme-contrast.test.ts.

## Tests that must fail on main
In tests/theme-contrast.test.ts: the `viewport` export carries `colorScheme: "dark"`, and the `:root` block of
globals.css declares `color-scheme: dark` with no comment before it inside the block. Mutation: delete either → red.

## Reproduce before / measure after (harness: production build, fake Supabase, kill switch)
Before/after at 390x844 and 1280x720: clip `#onboarding-exam` (glyph light after); `getComputedStyle(document.documentElement).colorScheme`
is `dark`; a probe with `background: Canvas` computes dark; `curl -s localhost:<port>/ | grep color-scheme` shows the meta;
the built CSS under .next contains `color-scheme:dark`. Regression: screenshot dashboard, pack, review, quiz, upload,
settings, /auth, /try, `/` and /upgrade in forest and one other theme before and after; expected differences are
UA-drawn parts only (date glyph, autofill, scrollbars, select popups). Look hard at every native `<select>`, checkbox,
radio, range and file input, and at any unstyled text input or textarea whose colours came from the UA default — fix
only by leaving them readable, and report anything that changed.

## Do not
Add a light scheme or a `prefers-color-scheme` branch. Restyle the date inputs. Touch app/theme-provider.tsx or
lib/theme-boot.ts (the cross-tab theme sync was dropped). No dictionary changes.

## Rules for every w53 item
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch failing every non-local request before Chrome starts. No production writes, no /api/generate or /api/try through a server, no production page in a browser, no cron/push/email, no Lemon Squeezy/Meta/Vercel env/DDL, no live Anthropic calls, never print secrets, never push. Mutation-test with a shasum backup and restore byte-for-byte.
Machine: up to sixteen siblings build at once. Iterate with `npx tsc --noEmit` and `npx tsx --test tests/<name>.test.ts`; build with `NODE_OPTIONS=--max-old-space-size=3072`, retry after two minutes if it dies of memory; headless installed Chrome with its own --user-data-dir and a debugging port from your range.
