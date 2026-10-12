# day-budget-prices — price each route from its cap, leave paid rows out, one account cannot close Free (M)

## Problem (read on main)
- lib/ai-budget.ts:104-118 ROW_COST_CENTS prices generate, extract AND podcast at 19 c and every other
  model route at 2 c. The routes' real ceilings are in lib/ai-spend.ts:73-135 (ROUTE_COST[route].high):
  generate $0.191, extract $0.140, chat $0.089, quiz $0.026, podcast $0.021, solve $0.019,
  study-plan $0.017, quiz-explain $0.016, deepdive $0.012, grade $0.005. Podcast is priced 9x too high,
  grade 4x too high, chat 4.5x too LOW.
- lib/rate-limit.ts:629-643 `rowsToday` counts api_usage for every account, no user or plan filter: a
  paying Max account's packs spend the free plan's day (Session 66 (a): "$19.00 of the $15.00 day budget"
  from 100 generate rows).
- One free account inside its own fair-use caps (quiz-explain 600/mo, grade 400/mo) is 1,000 rows x 2 c =
  $20 estimated for $2-11 real: it alone turns the free plan off until 00:00 UTC.
- readCents' deadline path returns null silently (ai-budget.ts:176-192); a missing service key
  (rate-limit.ts `adminClient` null) means the budget never applies, with no log.

## Who and cost
On the day it trips, every free account and every new signup is told "The AI is at capacity" on the first
Generate with no upgrade prompt, at a tenth of the spend it claims to guard, possibly from a customer's own
usage or one scripted free account. Conversely 168 max-context tutor turns ($15 real) read as $3.36.

## Fix
- lib/ai-budget.ts: per-route prices in tenths of a cent from the caps (generate 191, extract 140, chat 89,
  quiz 26, podcast 21, solve 19, study-plan 17, quiz-explain 16, deepdive 12, grade 5, doc/youtube/handoff
  0); keep `spendsOnAi` and the Record-over-RouteName shape. Reader contract becomes a per-account,
  per-route tally, e.g. `DayRows = Array<{ userId: string; route: RouteName; n: number }>`;
  estimate = sum over accounts of min(that account's cost, a third of the budget). One throttled log line
  when the deadline wins or the reader answers null. lib/ai-budget.ts must NOT import lib/ai-spend.ts
  (cycle through lib/rate-limit.ts); the test imports both and pins each price to ROUTE_COST[route].high
  within rounding.
- lib/rate-limit.ts `rowsToday`: one service-role select of `route, user_id` since midnight UTC, paged
  (cap about 5 pages; a truncated read counts what it has), tallied in JS, minus accounts whose profiles
  row is a paid plan (one small read of paid ids; an unreadable profiles read counts everybody, as now).
  A missing service key logs once (throttled), not per request.
- Keep: TTL 30 s, deadline 1.5 s, the 80% / 100% ALERT lines, paid plans always passing, AI_PAUSED, the
  refund of a refused try.

## Owned files
lib/ai-budget.ts · lib/rate-limit.ts · tests/ai-day-budget.test.ts

## Reproduce before / measure after (stub PostgREST in the test; then one curl to local /api/quiz with the
## provider unreachable and a fake key, as Session 66 (a) did; no model call, never the real table)
Tests that must fail on main:
- 79 podcast rows today → a free caller passes (refused on main).
- 100 generate rows all from a Pro account → a free caller passes (refused on main).
- one free account with 600 quiz-explain + 400 grade rows → other free callers pass.
- 170 chat rows from 10 free accounts → refused (passes on main).
- each price within rounding of ROUTE_COST[route].high.
Must still hold: 80 generate rows over 8 free accounts → 503 ai_busy with the row refunded.
Mutants (shasum backup, restore byte-for-byte): drop the paid filter; drop the per-account cap; put
podcast back to 191. Each must turn a test red.
Run: npx tsx --test tests/ai-day-budget.test.ts tests/usage-month.test.ts (the latter holds "only
lib/rate-limit.ts queries api_usage"), tsc, eslint silent.

## Do not change
The chat/solve quota and void semantics (a void staying off the plan quota is decided; fair-use 150/40
bounds it). LIMITS, the monthly meters, the budget's default ($15) and env name, scripts/ai-spend and
lib/ai-spend.ts, any route file, any DDL. Write in your notes for the owner: add credit first; the
api_usage(created_at) index still matters, more so now that rows are read rather than counted.
