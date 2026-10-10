# youtube-failed-import-counted — a failed YouTube import stays on the burst meter

## Problem (verified on main)
app/api/extract-youtube/route.ts:159 meters (LIMITS.youtube: 4/min, 10/month free); :163-185
call Supadata with the paid SUPADATA_API_KEY, then InnerTube and the youtube-transcript
library; :190 ends every no-transcript outcome with `refundRateLimit(user.id, "youtube")`,
which deletes the api_usage row (lib/rate-limit.ts:719-732). A deleted row is on neither the
per-minute nor the monthly count, so a failing request is never counted. Auditor's repro
(/private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/yt-loop.test.ts, stub PostgREST, global fetch replaced): 12 sequential POSTs in under a
second -> 400 x12, Supadata called 12 times, 96 outbound fetches, 0 rows left. One free account
with curl can loop it without limit. Not confirmed: whether Supadata bills an empty lookup.

## Who / cost
Abuse path: Supadata quota exhausted (then the most reliable provider is dead for every real
student pasting a link), YouTube blocking Vercel's egress sooner, function time. Silent.

## Fix
In the fall-through, when any outbound provider request was actually sent (track it: Supadata
key present and fetch attempted, or InnerTube/library attempted — in practice always once the
meter has been passed), call `voidRateLimit(user.id, "youtube")` instead of refundRateLimit.
The row becomes `youtube:void`: countThisMonth filters on the exact name so the student's
monthly import allowance is still given back, while the burst count already reads
`.in("route", spendRoutes(route))` (lib/rate-limit.ts:~451) and keeps counting it. Keep the
plain refund only for a path where nothing left the process. Confirm the fair-use/spend meters
handle a NO_MODEL_COST route's void rows sensibly (`youtube` is in NO_MODEL_COST :532, fails
open); change lib/rate-limit.ts only if a void list excludes it. Update the route's comment and
tests/escaped-throw.test.ts:~217 if it pins the word refund.

## Owned files
app/api/extract-youtube/route.ts, lib/rate-limit.ts (only if needed),
tests/youtube-failed-import-is-still-counted.test.ts (new), tests/escaped-throw.test.ts

## Reproduce before / measure after
Before: the repro fails with "the provider was called 12 times in one minute". After: the same
loop gets 400 x4 then 429; provider called 4 times; 4 rows named youtube:void; a count on
route=eq.youtube is 0. A successful import still leaves one `youtube` row. Everything stubbed:
no request to Supadata or YouTube leaves the test process.

## Tests that must fail on main
The new test (modelled on tests/handoff-refund.test.ts: stateful api_usage stub + stubbed
fetch). Mutation: swap voidRateLimit back to refundRateLimit -> red (shasum backup, restore).
Keep green: the refund pins on every AI route (Session 54), rate-limit tests, owned-writes.

## Do not change
LIMITS values, the provider order, the client-facing error/code (transcript_failed), any other
route's refund/void choice.

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
