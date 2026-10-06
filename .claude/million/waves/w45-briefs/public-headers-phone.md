# public-headers-phone: one-line Sign in / Sign up on /upgrade, and the wordmark kept on a shared pack and the locale landings at 320 px

## Problem (verified in source on ad9affb0; measurements are the auditor's, 10 languages x 320/360/375/390/412)
- app/upgrade/page.tsx:635 nav `flex ... gap-2 px-4 sm:px-6`, brand :636 `min-w-[36px] shrink-[99]`, signed-out links :664 and :667 `btn-ghost min-w-min px-4 py-2 text-sm` with no nowrap. In es/fr/de at 360-412 (pt/hi/si at 360-375, si at 390) each button wraps to two lines: button 51.6 px, nav 83.6 px instead of 68, wordmark gone. Trial: `white-space: nowrap` on both restores 68 px with no page overflow at 360-412 in all ten; at 320 it overflows es +17, fr +34, de +33.
- app/share/[share_id]/SharePackView.tsx:660 nav `px-6 py-6`, brand :666 `min-w-[40px] shrink-[99]`: de@320 is 15.9 px short, "Kostenlos registrieren" wraps (nav 99.6 vs 88).
- components/LocalizedLanding.tsx ~493-530 (nav px-5, login px-3): wordmark hidden at 320 in es (19.6 px short) and si (4.4 px).
Who: every signed-out phone visitor to the pay page in Spanish, French or German; German readers of a shared pack and es/si landing visitors on 320 px phones. A ragged two-line header on the page that asks for a card. Trust fix, no measured lift claimed.

## Fix
- /upgrade: `min-[360px]:whitespace-nowrap` on both signed-out links (not at 320). Also try `max-sm:px-3` on both; keep it only if your sweep shows it returns the wordmark somewhere and breaks nothing.
- SharePackView nav `px-4 sm:px-6`, and `whitespace-nowrap` on the Sign up button only if de@320 then fits with no page overflow.
- LocalizedLanding nav `px-4 sm:px-5`, login link `px-2 sm:px-3` (keep every tap target 44 px on touch).
- Home header: no change (w44 owns its shape).
Sweep every change over ten languages x 320/360/375/390/412 before keeping it; drop any class that makes `scrollWidth > clientWidth` in any cell.

## Owned files
app/upgrade/page.tsx, app/share/[share_id]/SharePackView.tsx, components/LocalizedLanding.tsx, tests/public-phone-overflow.test.ts

## Measure (before and after, same harness)
/upgrade signed out, ?lang= each of ten, five widths: nav height, each button height, wordmark visible, scrollWidth == clientWidth. Target: es/fr/de/pt/hi/si at 360-412 nav 68 and buttons 34.8; 320 no worse than today. /share/<id>?lang=de at 320: nav 88, wordmark visible. /es and /si at 320: wordmark visibility. Zero sideways scroll in all 150 cells. Check the signed-in /upgrade header is unchanged.

## Tests that must fail on main
Source pins in tests/public-phone-overflow.test.ts for the nowrap class on both /upgrade links and the padding classes on the two navs. Mutant: remove one class.

## Do not change
app/landing-page.tsx, any copy or dictionary, the plan cards or checkout links on /upgrade, first-paint scripts (the wordmark's reserved box on share and landing pages must keep working: re-run tests/share-first-paint and landing-first-paint).

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
