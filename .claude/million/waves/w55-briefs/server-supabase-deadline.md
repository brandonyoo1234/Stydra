# server-supabase-deadline

## Problem (verified on main 037d7473)
The browser client wraps fetch in withDeadline (lib/supabase.ts:37; lib/supabase-deadline.ts:125;
REST read budget 15 s at :73, writes 30 s). The three SERVER clients do not:
lib/supabase-admin.ts:42 `createClient(url, serviceKey, { auth: {...} })`, lib/auth-api.ts:30
(authClient), lib/rate-limit.ts:277 (callerClient). readSharedPack (lib/shared-pack.ts:85) reads
through the admin client. Auditor's local production build with a fake Supabase holding every REST
read for 30 s: time to first byte /share/<id> 30.01 s, /invite/<token> 30.02 s, /api/invite and
/api/share 503 only after 30.0 s, the share opengraph-image 30.3 s. The tab is blank white the whole
time. With the fake answering 500 instead, /share renders its localized could-not-load line with a
retry that heals: the good failure screen exists and is never reached on a hang.

## Who and cost
Share and invite links are the only organic acquisition path, opened on phones by people with no
account. During a Supabase stall each gets a blank page, then most likely the platform's timeout
page. The same missing deadline sits under every route that authenticates or rate-limits.

## Fix
- lib/supabase-deadline.ts: let withDeadline take an optional budget override (e.g.
  `withDeadline(inner, { read?: number })`) and export `SERVER_REST_READ_DEADLINE_MS = 8_000`.
  Default behaviour (no second argument) must be byte-for-byte what the browser has today. Server
  writes keep REST_WRITE_DEADLINE_MS; auth paths keep their existing budgets.
- Pass `global: { fetch: withDeadline(fetch, { read: SERVER_REST_READ_DEADLINE_MS }) }` to the three
  server createClient calls. callerClient already passes an options object with headers: merge,
  do not replace. authClient is cached; keep the reuse (a test proves two calls are one object).
- A SupabaseDeadlineError is an AbortError: confirm each of readSharedPack, the invite reader, the
  rate limiter and requireUser turns it into their existing failed-read path (retry screen / 503
  with a code / fail-open or fail-closed exactly as a network error does today) and not an uncaught
  throw. If the rate limiter's behaviour on a thrown fetch differs from its behaviour on `error`,
  say which it is in the handoff and do not change the policy.

## Owned files
lib/supabase-admin.ts, lib/auth-api.ts, lib/rate-limit.ts, lib/supabase-deadline.ts,
tests/supabase-deadline.test.ts (add cases), tests/server-supabase-deadline.test.ts (new).
NOTE: a sibling item adds a test-only file that pins lib/rate-limit.ts:530
(`if (month > fairUseCap(route, plan))`); do not touch the metering logic.

## Tests that must fail on main
New file, local stub server on 127.0.0.1 that never answers GET /rest/v1/*, with a short injected
budget so the test runs in milliseconds: a client built the way each of the three files builds it
rejects/answers an error within the budget (on main it hangs; bound the test with its own timer so
main fails rather than stalls). Source pins: each of the three createClient calls passes
`global.fetch` from withDeadline. Unit: the override changes the read budget only (write and auth
budgets unchanged; no-argument form unchanged). Mutant (shasum backup, restore): drop `global` from
supabase-admin -> red.

## Reproduce before / measure after
Local production build pointed at YOUR fake PostgREST (never the real URL; kill switch for
everything non-local) that sleeps 30 s on GET /rest/v1/packs:
`curl -o /dev/null -s -w '%{time_starttransfer}' http://127.0.0.1:<port>/share/<id>` and
/api/invite/<token>: before about 30 s; after within about 8 s, /share showing the load-failed
line with a retry that works once the fake is healed, /api/invite a 503 with a code. One build
(NODE_OPTIONS=--max-old-space-size=3072) is justified here; otherwise tsc + single test files.
Also run tests/*webhook*.test.ts, tests/purchase-reported-once.test.ts, tests/rate-limit*.test.ts.

## Do not change
The browser budgets, the webhook's write path semantics, any route's status codes or error codes,
lib/shared-pack.ts.
