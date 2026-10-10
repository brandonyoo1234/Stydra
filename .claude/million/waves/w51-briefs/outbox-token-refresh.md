# outbox-token-refresh — ratings held while the sign-in refresh was failing go out when it succeeds

## Problem (verified on main)
lib/use-outbox-flush.ts:42-44 asks for a flush on mount and on `online` only; there is no auth
subscription in the outbox path. lib/outbox-flush.ts:141 returns from the pass when sendsAs is
false (no usable session, or the read still out), and its comment (:67-69) says the next mount
or `online` asks again. w50's outbox-anon-guard made every write in that state a kept one and
left the queue without a trigger (Session 60 (d)4). Failing source test "3" in
/private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51-loose/w51-loose-evidence.test.ts.

## Who / cost
A student whose token expired mid-review while the auth server or connection was failing: the
whole review sits in localStorage. When the refresh succeeds a minute later on the same screen
nothing is sent; close the tab and the ratings and the study day stay on that device. The
reminder mail and other devices see the cards as due and the day unstudied: a streak can break
over a review they did.

## Fix (lib/use-outbox-flush.ts)
Inside the existing effect subscribe with client.auth.onAuthStateChange and call the same flush
on TOKEN_REFRESHED and SIGNED_IN, deferred with setTimeout(…, 0) (supabase-js holds its auth
lock during the callback and the flush calls getSession). Unsubscribe in the cleanup; guard a
client without `auth` as sendsAs does. Put the subscription in a small exported plain function
in the same file so a test drives it without rendering a hook. flushOutbox is single-flight, so
an hourly refresh with an empty box costs one local read. Only flush when the event's session
user is this userId.

## Owned files
lib/use-outbox-flush.ts, tests/outbox-token-refresh.test.ts (new)

## Measure
New test: fake client whose getSession answers null, then a session; flush once (box kept,
nothing sent); emit TOKEN_REFRESHED through the captured callback; the three ratings and the
day are delivered with no `online` event and no remount. SIGNED_OUT and INITIAL_SESSION do not
flush; a different user's SIGNED_IN does not flush this box; cleanup unsubscribes; a client
with no `auth` does not throw. Before: red (no subscription). After: green, and
outbox-anon-guard, outbox-arrival, write-ahead, the "one auth read per load" tests
(dashboard-asks-auth-once and neighbours) stay green: the subscription must add NO network
auth read.

## Do not change
lib/outbox-flush.ts, lib/rating-outbox.ts, lib/card-progress.ts (owned by
rating-order-and-truth) — call only their existing exports. The hook's return shape.

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
