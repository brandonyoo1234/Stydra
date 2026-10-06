# twitter-description: the site-wide twitter:description says what og:description says

## Problem (verified on ad9affb0)
app/layout.tsx:122-123 openGraph.description is "Turn your notes into flashcards, quizzes and study guides in seconds. Spaced repetition, an AI tutor that knows your cards, and audio recaps." while twitter.description at :134-135 is still the older "...in seconds — and actually remember them on exam day." The auditor's grep of the built HTML found 22 prerendered pages (auth, upgrade, upload, dashboard, claim, reset-password and others) carrying the old twitter line beside the new og line. Session 54 (d)5 lists it.
Who: anyone pasting a non-landing Stydra link where the twitter tags win. Cosmetic, no revenue claim; it closes an open item and removes an em dash from a share card.

## Fix
One constant for the fallback description used by both openGraph.description and twitter.description in app/layout.tsx. Do not touch the page-level `description` (:109-110), the titles, or pages that state their own metadata through `shareMeta`.

## Owned files
app/layout.tsx, tests/twitter-description.test.ts (new)

## Measure
After `npm run build`: `grep -l "actually remember them on exam day" .next/server/app/*.html | wc -l` before 22, after 0. On the local server, curl /auth and /upgrade: twitter:description equals og:description. `/`, /es, /ja keep the descriptions they have on main (they write their own; diff the head metas before and after).

## Tests that must fail on main
tests/twitter-description.test.ts: read app/layout.tsx and assert the twitter and openGraph fallback descriptions are the same expression or string, and the old sentence is absent. Mutant: restore the old string.

## Do not change
tests/share-head.test.ts, tests/head-metas.test.ts, lib/public-pages.ts, anything else in the layout (fonts, scripts, first-paint code).

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
