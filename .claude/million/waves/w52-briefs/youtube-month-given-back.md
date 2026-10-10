# youtube-month-given-back — a failed YouTube import stays on the minute's meter and comes off the month's

## Problem (w51 regression, verified on main dd54b93a)
- lib/rate-limit.ts:439-452 `used(since)` counts `.in("route", spendRoutes(route))` for both windows
  (called at :482 for the minute and :483 for the month). So `youtube:void` rows count toward
  LIMITS.youtube.perMonth (10 free / 120 Pro / 240 Max).
- app/api/extract-youtube/route.ts:228 voids every failed import that sent anything; the comment at
  :215-221 says the month cost "is meant". The w51 brief said the opposite
  (.claude/million/waves/w51-briefs/youtube-failed-import-counted.md: the month is given back).
  SESSIONS.md Session 61 (c) lists it as an open owner call.
- tests/youtube-failed-import-is-still-counted.test.ts:219-236 pins the regression (ten void rows -> 429 rate_month).

## Who and cost
Every free student pasting YouTube links: ten failures of any kind (captions off, private video, our
provider down) lock YouTube import for the month though nothing was delivered. /youtube-to-notes
advertises this route. During an outage each honest retry burns one.

## Fix
- lib/rate-limit.ts: give `used` a second argument, the route values to count (default
  `spendRoutes(route)`). Add a one-entry list, e.g.
  `MONTH_FORGIVES_FAILURE: readonly RouteName[] = ["youtube"]`, and at :483 pass `[route]` for routes
  in it. The minute keeps reading `youtube` + `youtube:void`; the month reads `youtube` alone.
- Rewrite the route comment at extract-youtube/route.ts:215-221 to say the month is given back and why
  (the only bound on a failing loop is then 4/min; that is what the w51 brief accepted).
- Rewrite the test at tests/youtube-failed-import-is-still-counted.test.ts:219 into three cases.

## Owned files
lib/rate-limit.ts, app/api/extract-youtube/route.ts, tests/youtube-failed-import-is-still-counted.test.ts

## Reproduce before / measure after
A failing test already exists: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-loose/w52-youtube-month-given-back.test.ts (stub PostgREST, fetch
replaced). Copy its cases into the owned test file. On main: "ten failed imports this month do not
refuse a free student's next import" -> actual 429 rate_month, expected 200. After: 3/3.
Then: `npx tsx --test tests/youtube-failed-import-is-still-counted.test.ts tests/rate-limit*.test.ts
tests/escaped-throw.test.ts tests/ai-void.test.ts tests/usage-month.test.ts` all green; tsc 0.

## Tests that must fail on main
1. Ten `youtube:void` rows this month -> the next free import is 200 (main: 429 rate_month).
Controls that pass on main and after: failures still burst at 4/min; ten imports that worked are
still rate_month for free and not for Pro.
Mutations (shasum backup, restore byte-for-byte): pass `spendRoutes(route)` for the month -> case 1
red; pass `[route]` for the minute -> the minute's cap test red.

## Do not change
LIMITS values; voidRateLimit / refundRateLimit; the refund-when-nothing-was-sent branch; any other
route's counting (generate and quiz voids stay on both meters: they spent model tokens). No live
provider call: fetch is stubbed in every test.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
