# try-outage-sample — when /try refuses for an AI outage, offer the no-AI sample pack beside the two buttons that lead nowhere

## Problem (auditor walked a local build with /api/try canned to 502 {code:"ai_unavailable"} and /api/health/ai to 503; planner verified the gating in source)
A stranger types notes, presses, waits, and gets the alert with growth.try.aiDownNote ("paused for everyone… with an account too… Your notes stay in this box"; drawn at app/try/page.tsx:2839 when `aiDown`, :616). The alert's button row (~:2850-2895) offers Try again (same refusal) and Create a free account (an account the note says cannot build either). The sample pack, which costs no model call, is drawn only at :2740 when `!realPackOnScreen && notes.trim().length === 0`, and the visitor has just typed notes; the topic view never shows it. Screenshots: scratchpad/w60-stranger/shots/out-en-390-ai_unavailable-try-refused.png.

## Who and cost
Every cold visitor who presses on /try while the Anthropic credit is out, which is production today and has been since Session 65. They never see a card.

## Fix
Inside the error alert's button row, when `aiDown` is true, add one button labelled `t("growth.try.sampleCta")` (existing key, ten locales; no new copy). Its handler runs the sample flight directly (`sample(readerLocale(locale))`, :1312) and clears the error, NOT `startSample()` (:1358-1366), which does `setNotes(pastedSample.current)` and would overwrite the notes the outage note promises are kept. Then make the way back honest: the "Paste my own notes" handler under a shown sample (~:3088-3096, `setNotes("")`) must not clear notes the visitor typed before this path (e.g. a ref set by the new button; when set, skip the clear and put the cursor in the box). Check what `runSample` reads from `notes`/`pastedSample` and that the sample screen does not present the visitor's own notes as the sample's source text. Button order and weight: with three buttons the row must still fit 320 px (flex-wrap, each min-h-11); the sample button should be the filled one in this state since it is the only one that works, Try again and the account link ghost.

## Owned files
app/try/page.tsx, tests/try-outage-sample.test.ts (new). Existing /try tests that pin the alert row (try-retry.test.ts, try-message-match.test.ts, try-sample-free.test.ts) may need a line moved; touch nothing else in them.

## Before / after (local build, fake Supabase, kill switch, /api/try INTERCEPTED to 502 ai_unavailable, health 503; headless Chrome 390x844 en and 320x568 de or si)
Before: after typing and pressing, the alert's buttons are Try again and Create a free account only. After: a third button with the sampleCta text; pressing it puts the sample's first card on screen with zero requests to /api/try or /api/generate; after "Paste my own notes" the textarea still holds the typed notes. The button is absent for a 429 rate limit / daily cap, absent when health answers 200, absent in a non-outage 500. Topic view: decide whether it shows too (it should: same dead end) and say so. No horizontal overflow at 320; console empty; no hydration warning.

## Tests that must fail on main
Source-level: the alert row contains a sampleCta button gated on `aiDown`; its handler calls the sample flight and does not call startSample or setNotes with the sample text; the paste-own handler's clear is guarded. Mutations: remove the aiDown gate; swap the handler to startSample. Then `npm run build` (NODE_OPTIONS=--max-old-space-size=3072) and `STYDRA_GATE=1 npx tsx --test tests/first-load-budget.test.ts`: /try must stay under 256,200 bytes (254,843 at HEAD, ~1,350 of room). Do not raise the budget; if you cannot fit, report the number.

## Do not change
Any dictionary, the card prompt, /api/try, the caps logic in lib/demo-retry.ts (a cap still shows the account as the only way on), when `aiDown` is asked (no health call before a press), the empty-box sample door at :2740.

## Rules for every w60 implementer
- Work only in your worktree; never push. Iterate with `npx tsc --noEmit`, `npx eslint` on your files and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the whole gate.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and fails every non-local request before Chrome starts. Never call /api/generate or /api/try for real (intercept), never load a production page in a browser, no live Anthropic call, no mail/push/cron, no Lemon Squeezy/Meta/Vercel/DDL.
- Mutation-test your new tests: shasum the file, mutate, see red, restore byte for byte.
- Read `node_modules/next/dist/docs/` before using a Next API you have not just seen used in this repo. ESLint baseline is silence.
