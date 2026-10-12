# ai-day-budget — a pause switch and a daily ceiling on what free accounts can spend

## Problem (verified on main)
- Every signed-in bound is per account: lib/rate-limit.ts:451 `meterRequest`
  counts api_usage `.eq("user_id", userId)` only. The one global count in the
  repo is the anonymous demo's (lib/anon-quota.ts:99 `GLOBAL_PER_DAY`).
- There is no pause env: grepping app+lib for AI_/SPEND/BUDGET/PAUSE/KILL/GLOBAL
  env reads finds only ANON_TRY_GLOBAL_PER_DAY. Stopping spend today means
  deleting ANTHROPIC_API_KEY.
- The auditor's table (scratchpad/w56-credit/free-account-spend.test.ts, reads the
  repo's own caps, no model call): one free account can spend about $18.92 in 40
  minutes; N accounts spend N times that and nothing notices.
- Production's credit ran out on 2026-10-12 (Session 65) and on 09-24; each time
  every AI route was down for every visitor for hours.

## Fix
New lib/ai-budget.ts, wired at the one choke point, `enforceRateLimit`
(lib/rate-limit.ts:623), for routes with model cost (`failsClosed`, i.e. not in
`NO_MODEL_COST`):
1. `AI_PAUSED=1` (exactly "1" or "true"): answer the existing ai_unavailable
   response BEFORE metering: no api_usage row, no model call, no new i18n code.
   Same check at the top of app/api/try/route.ts and app/api/try/photo/route.ts,
   before the demo is claimed.
2. Day budget, on by default at $15, `AI_DAY_BUDGET_USD` parsed one-way like
   `capFromEnv`/`globalPerDay` in lib/anon-quota.ts:~88 (unreadable, zero or
   negative lands on the default; an env can lower or raise it, never remove it).
   Estimate = two head counts on api_usage since UTC midnight through
   `adminClient`: generate-family rows (generate, generate:void, extract, podcast
   and their voids) x $0.19 + every other model-route row x $0.02; doc, youtube,
   handoff excluded. Memoise 30 s per instance.
3. After `meterRequest` says ok (and the quota recheck passes): if the estimate
   is over budget, read the plan lazily (the function already has `knownPlan` /
   `planOf`) and refuse FREE callers only, with the existing ai_busy 503 body,
   refunding the row with `refundRateLimit`. Paid plans always pass. A failed
   count fails OPEN (the per-account caps still hold; an outage of the count must
   not become an outage of the product).
4. A throttled `console.error("[ai] ALERT ai_day_budget 80%|100% …")` in the shape
   of `alertGlobalCeiling` in lib/anon-quota.ts so a log alert can match it.
Put the env names and the owner steps (Anthropic auto-reload and low-balance
mail, a separate key for local work, Supabase confirm-email/CAPTCHA) in your
final report for the integrator; do NOT edit OWNER-DO-THIS.md (item
ai-spend-report owns it).

## Owned files
- lib/ai-budget.ts (new)
- lib/rate-limit.ts
- app/api/try/route.ts
- app/api/try/photo/route.ts
- tests/ai-day-budget.test.ts (new)

## Must not change
- `LIMITS`, `fairUseCap`, `enforcePlanQuota`, refund/void semantics, any per-account
  number. No new error code, no dictionary key.
- lib/ai-health.ts, lib/anon-quota.ts, lib/ai-error.ts (import only).
- Several tests source-scan lib/rate-limit.ts (fair-use-scope, fair-use-vs-plan,
  api-usage-index, the w55 kill-tests, one pins a line position that w55 moved
  530 -> 533). Run every tests/*rate*, *meter*, *fair-use*, *usage*, *refund*,
  *void*, *kill* file after your edit and repair only position pins.

## Tests that must fail on main (tests/ai-day-budget.test.ts, on the stub PostgREST tests/metering-order.test.ts uses)
- 100 generate rows today from other user ids, fresh free user calls
  `enforceRateLimit` on "quiz": main returns null; after, 503 ai_busy, exactly one
  DELETE of the caller's row. Same seed, plan "pro": null.
- Under budget: null and no extra refusal. Count read answering 500: null.
- `AI_PAUSED=1`: enforceRateLimit on "chat" and "generate" answers ai_unavailable
  with zero api_usage inserts; "doc" is untouched; the two /try handlers answer
  ai_unavailable with no anon_try_usage insert and zero provider fetches.
- `AI_DAY_BUDGET_USD` of "abc", "0", "-5" lands on 15; "40" is 40.
Mutation: drop the over-budget branch, then the pause branch; a test fails for
each. shasum backup, restore byte-for-byte. No live Anthropic call, ever.
Run: tsc, the new file plus the files named above, eslint.
