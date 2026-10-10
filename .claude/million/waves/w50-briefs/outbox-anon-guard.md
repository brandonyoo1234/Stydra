# outbox-anon-guard — a failing token refresh no longer makes the outbox flush delete every queued rating and the queued study day (S)

## Problem (failing test B1 with the real supabase-js client)
supabase-js 2.107.0 `_getAccessToken` falls back to the publishable key when getSession() yields no usable session. lib/refresh-fetch.ts `keepSessionThroughServerErrors` deliberately keeps the stored session through 429/5xx on /auth/v1/token (w33), so the student stays signed in while requests go out as anon. RLS then answers PATCH/GET with 0 rows and POST with 42501. lib/outbox-flush.ts pass() :98-105: `if (error && worthKeeping(error)) return; dropRating(...)` and `if (!recorded && retry) return; dropStudyDay(...)` read that as the database refusing the student and delete the only copy.
B1 in /Users/brandon/memora/.claude/worktrees/w50-ratings/tests/w50-ratings-evidence.test.ts: stored session past expiry, token endpoint 503, PostgREST stub answering anon as RLS does -> after flushOutbox the session is still stored but {ratingsLeft:0, daysLeft:0}, expected {2,1}; all six REST requests went "as ANON". Log: scratchpad/w50-ratings/b1.log (session 4f05facd). It takes about 155 s because of the client's refresh backoff.

## Who / cost
A student who rated offline, comes back hours later (expired access token) while Supabase auth is rate-limiting, common on shared school IPs. useOutboxFlush runs on mount and the whole queue is deleted with no notice; a live rating in that window resolves as saved-nothing.

## Fix (never read a refusal as a verdict when the request was not sent as the student)
1. lib/outbox-flush.ts: before pass(), `const { data } = await client.auth.getSession(); if (!data.session || data.session.user.id !== userId) return` leaving the box untouched (the hook retries on the next mount/online). Mind the cost: getSession may itself wait on the failing refresh; it must not hang the flush past the existing deadline, and a thrown getSession leaves the box untouched.
2. Sturdier, covers live writes too, and stays out of other items' files: in the client's global fetch (lib/supabase.ts composes `withDeadline(keepSessionThroughServerErrors())`; add a small wrapper in lib/refresh-fetch.ts), fail any /rest/v1/ WRITE (POST/PATCH/PUT/DELETE) whose Authorization bearer equals the publishable key while a session is in storage, with a network-shaped failure the callers already keep. Read `worthKeeping` (lib/card-progress.ts:79) and recordStudyDayAt's `retry` rule (lib/streak.ts:133) to choose the shape; do NOT edit those files (owned by rating-write-ahead). "A session is in storage" = the sb-*-auth-token key lib/auth-hint.ts / app/layout.tsx already look for. A signed-out visitor's anon writes (funnel events, /try) must pass untouched; reads are left alone.
Ship 1 at least; ship 2 unless you can show a legitimate signed-in anon-bearer write it would break, and say which you shipped.

## Owned files
- lib/outbox-flush.ts
- lib/refresh-fetch.ts, lib/supabase.ts
- tests/outbox-anon-guard.test.ts (new)

## Reproduce before / measure after
Before: `npx tsx --test` on B1 fails as quoted (allow 400 s, or stub getSession / the backoff in your shipped test so it runs in seconds). After: ratingsLeft 2, daysLeft 1, zero REST writes carrying the anon bearer; a second flush once the token endpoint answers 200 delivers all three and empties the box; a genuine 42501 for a signed-in user (bearer = their token) is still dropped (existing pin in tests/outbox-arrival.test.ts / rating-outbox.test.ts stays green, unedited); signed-out anon insert passes; tests/refresh-*.test.ts and the w33 "a rate-limited refresh does not sign a student out" tests stay green.

## Tests that must fail on main
B1's scenario in tests/outbox-anon-guard.test.ts; the fetch wrapper unit cases (anon bearer + stored session + write -> fails network-shaped; + no stored session -> passes; student bearer -> passes; GET -> passes). Mutation: remove the session check -> B1 red; remove the wrapper -> its cases red.

## Do not change
lib/card-progress.ts, lib/streak.ts, lib/rating-outbox.ts, tests/rating-outbox.test.ts (rating-write-ahead). The 429/5xx keep-session behaviour itself. Server routes' service-role clients. Never point any test at the real Supabase URL (the suite pins its stub env since w39).

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
