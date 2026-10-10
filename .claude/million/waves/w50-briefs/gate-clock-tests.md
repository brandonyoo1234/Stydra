# gate-clock-tests — the suite holds under a loaded Mac and outside Korea (tests only, S)

## Problem (auditor ran the whole suite five ways on main, 10-09 16:27-16:45 UTC)
- tests/math-plain.test.ts:225-251 "ninety kilobytes are read in well under a fifth of a second": hard 200 ms wall budget; read 237 ms with load average 219 (sibling agents building) -> 1 fail on correct code under TZ=UTC and TZ=Asia/Dhaka.
- TZ=Pacific/Kiritimati: tests/reminder-queue.test.ts:387 (studiedWithin fed `new Date("2026-08-26T12:00:00Z")`, read as the local day) and tests/si-intl-fallback.test.ts:128 (`noon()` is 12:00 UTC at :90, formatted locally).
- TZ=Etc/GMT+12: tests/reminder-nopack.test.ts:68 (TODAY 09:00Z and `toISOString()` signup stamps vs localDateKey, lib/reminder-queue.ts:609).
- By reading: tests/sitemap.test.ts:91 compares each page's `updated` with the UTC day, so a page dated on the owner's local day between 00:00 and 09:00 KST fails.

## Who / cost
No student. Waves now run up to sixteen agents building at once: the load at which the 200 ms budget goes red and costs a four-minute re-run or a wrong "regression" diagnosis.

## Fix (tests only)
- math-plain: replace the absolute 200 ms with a bound load cannot fake and a quadratic rule still fails, as Session 58's long-line tests do: seconds, or a ratio of the 90k reading to a 45k reading under about 3x (take the best of a few runs).
- reminder-queue, reminder-nopack, si-intl-fallback: build the fixed instants from local parts (`new Date(2026, 7, 26, 12)`) or from localDateKey so the day under test is the local day everywhere.
- sitemap:91: accept the later of the UTC and local day keys.

## Owned files
- tests/math-plain.test.ts
- tests/reminder-queue.test.ts
- tests/reminder-nopack.test.ts
- tests/si-intl-fallback.test.ts
- tests/sitemap.test.ts

## Reproduce before / measure after
Before: `TZ=Pacific/Kiritimati npx tsx --test tests/reminder-queue.test.ts tests/si-intl-fallback.test.ts` -> 2 fail; `TZ=Etc/GMT+12 npx tsx --test tests/reminder-nopack.test.ts` -> 1 fail. After: each of the five files is fail 0 under TZ=UTC, Asia/Seoul, Pacific/Kiritimati and Etc/GMT+12; math-plain passes while another build runs alongside and still FAILS when a rule in lib/math-plain.ts is made quadratic (mutate with a shasum backup, restore).

## Tests that must fail on main
The three TZ cases above (under those zones).

## Do not change
No source under lib/ or app/. tests/reminder-truth.test.ts belongs to reminder-mail-pin. Do not weaken any assertion other than the clock/zone construction; the test count per file should not drop.

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
