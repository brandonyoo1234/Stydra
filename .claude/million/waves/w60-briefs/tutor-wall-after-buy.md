# tutor-wall-after-buy — a buyer from the tutor's quota wall must not come back to "you are out of replies" with no Try again

## Problem (code read on main; not walked in a browser)
- app/ai-tutor-chrome.tsx ~:695-719: a refused turn is stored as an assistant message `{failed}`; `retryable` is added only when `retryableFailure(code)` is true, and lib/tutor-turn.ts:57-60 makes it false for `quota_*`, `rate_month*`, `*_required`.
- :389-397 the save effect writes the transcript (wall sentence included) to sessionStorage; lib/tutor-store.ts `exchanges()` keeps a failed pair on purpose, TUTOR_MAX_AGE_MS is 12 h.
- :370-388 restores it after the reload that follows checkout.
- :517-519 `usePlanRefresh(userId, usage ? "free" : null, next => { if (isPaid(next)) setUsage(null); })` removes the meter's wall only; the bubble stays, and Try again (:~1104, `canRetry`) is drawn only for a retryable last turn.
Session 69 (c) lists it as a known consequence of tutor-kept.

## Who and cost
Exactly the buyer this wall converts: asked, was refused, paid, returns to the same question unanswered under a sentence telling them to upgrade, for up to 12 hours. First sale through this wall = a support mail or a refund.

## Fix (tutor only)
1. No-reload path: in the usePlanRefresh callback, when the plan lands paid and the last turn is a failed, non-retryable PLAN-WALL turn, mark it `retryable` so Try again appears and re-asks the question on the paid plan. The component must know it was a plan wall and not `text_too_long`/`text_missing`: use `failCode` (already in state) or a small predicate in lib/tutor-turn.ts (e.g. `planWallCode(code)`: quota_, rate_month, _required). Do not make a text refusal retryable.
2. Reload path: do not keep a plan-wall exchange. Add a pure helper beside `retryQuestion` in lib/tutor-turn.ts (e.g. `withoutTrailingWall(turns)`: drops a trailing {user, assistant failed && !retryable} pair, keeps everything else) and pass its result to `saveTutor` in the save effect. A restore then never opens on a wall sentence; the meter's live count still draws the wall for a free account. State the cost: a text_too_long pair is dropped from the kept thread too (failCode is not stored); that is fine.
   If dropping the pair leaves nothing, the stored thread must be removed/empty, not left stale from an earlier save.

## Owned files
app/ai-tutor-chrome.tsx, lib/tutor-turn.ts, tests/tutor-wall-after-buy.test.ts (new). You may add cases to tests/tutor-store.test.ts and tests/tutor-reply-top-and-retry.test.ts if a pin there moves. Not lib/tutor-store.ts unless (2) cannot be done in the caller; say so if you touch it.

## Before / after (harness: local build, fake Supabase, canned /api/chat = 429 with a quota code, profile plan flipped free -> pro between reads)
Before: reload shows the quota sentence as the last bubble, no button. After: reload shows only the earlier exchanges; in the no-reload path Try again is drawn once the plan lands and its press POSTs the same question with the earlier history and gets the canned 200 reply. A free account that did not buy still sees the wall sentence in the live session and no Try again. 390x844 en; check the desktop rail once.

## Tests that must fail on main
Unit: the helper drops a trailing {failed, not retryable} pair, keeps a retryable failed pair, keeps every earlier exchange, returns [] for a lone wall pair. Source pins: the save effect passes the helper's result to saveTutor; the plan callback marks the last wall turn retryable only under isPaid. Mutations: remove each, see red.

## Do not change
`retryableFailure` semantics for a free account (no Try again beside the upgrade offer), the 12 h age, the per-account key, what is sent to the model as history (`recentHistory` already keeps failed pairs out), dictionaries.

## Rules for every w60 implementer
- Work only in your worktree; never push. Iterate with `npx tsc --noEmit`, `npx eslint` on your files and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the whole gate.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and fails every non-local request before Chrome starts. Never call /api/generate or /api/try for real (intercept), never load a production page in a browser, no live Anthropic call, no mail/push/cron, no Lemon Squeezy/Meta/Vercel/DDL.
- Mutation-test your new tests: shasum the file, mutate, see red, restore byte for byte.
- Read `node_modules/next/dist/docs/` before using a Next API you have not just seen used in this repo. ESLint baseline is silence.
