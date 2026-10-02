# suite-any-machine — the suite is green wherever it runs, and never reaches the real Supabase

## Problem (measured on main 46aa79b in the cloud container, Node v22.22.0, 4 CPUs)
`STYDRA_GATE=1 npm test` → 7397 pass / 4 fail with the container's env (NEXT_PUBLIC_SUPABASE_URL = the
PRODUCTION project, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY set), 7400 / 1 with both vars unset.
The owner's Mac reported 7401 / 0 at the same commit (Session 48).

Env-dependent (pass with the vars unset, fail with them set):
- tests/checkout-plan-refresh.test.ts "a Pro that lands after the page's first read still reaches the screen" — 'the hook never read the plan after a checkout'
- tests/funnel-try-body-cap.test.ts "a body declared past the bound is refused before it is read" — actual is 'https://<prod>.supabase.co': the code under test reached for the real project URL
- tests/try-photo.test.ts "a photo declared past the bound is refused before it is read" — same
These mean a test run on any machine with a real .env (the owner's Mac has .env.local) can build a client for, and possibly send a request to, PRODUCTION. Find out exactly what each one does with the URL (a request sent? only a client built?) and say so in findings.

Not env-dependent (fails with the vars unset too, here; passes on the Mac):
- tests/plan-refresh-surfaces.test.ts "back from checkout with the tutor at 10/10: the count goes on the first read that finds Pro" — 'the wall is still up after the first poll back from checkout' (actual {used:10,quota:10}). Likely Node 22 vs the Mac's Node mock-timer / microtask behaviour or the ordering in tests/plan-refresh-stub.ts `advance`. Root-cause it; do not loosen the assertion's meaning.

## Fix
Tests and their stubs only (tests/*.ts) unless the root cause is a real product bug, in which case say so and fix the product minimally. Every test that stubs Supabase must pin its own URL/key regardless of the process env, and any fetch to a host it did not stub must throw (as plan-refresh-stub does). Run order must not matter (a module that captured env at import time is a likely cause — check lib/supabase*.ts).

## Owned files
tests/checkout-plan-refresh.test.ts, tests/funnel-try-body-cap.test.ts, tests/try-photo.test.ts, tests/plan-refresh-surfaces.test.ts, tests/plan-refresh-stub.ts, and any test helper they share. No app/ or components/ file.

## Proof
Before/after: the full suite both with the env as given and with both vars unset → 0 fail both ways; each of the 4 files alone, 3 runs each. Add a guard test if cheap: a suite-level check that no test file hard-codes reliance on process.env.NEXT_PUBLIC_SUPABASE_URL being unset.
