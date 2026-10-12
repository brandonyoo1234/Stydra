# push-shared-browser — a signed-out student's push subscription must not pass to the next account

## Problem (verified on main 037d7473)
lib/push-client.ts:365-388 (syncPush, run on every signed-in app open from
app/loading-wrapper.tsx ~:521-530): for account B on a browser where A enabled reminders, B's
storedKey is null, so `existing && (storedKey === null || storedKey === key) ? existing : ...`
adopts the browser's existing subscription (A's) and postSubscription sends A's endpoint to
/api/push/subscribe under B. lib/sign-out.ts has no mention of push (grep: none) and app/api/push
has only key/ and subscribe/. lib/push-store.ts:34 MAX_SUBS = 1, newest wins, no cross-account
dedupe. Auditor reproduced with a stubbed browser under tsx --test: localStorage holds A's scoped
keys, getSubscription() returns A's subscription, permission granted; syncPush("user-B") POSTed
A's endpoint under B and wrote B's scoped key.

## Who and cost
Shared and sibling computers, the case lib/sign-out.ts says it is built for. (1) A's "cards due /
streak ends tonight" reminders keep appearing to whoever uses the browser after A signed out; (2) B
is enrolled without opting in; (3) a student who signs in once on a friend's permitted browser has
their own phone's subscription replaced (one slot) and silently loses reminders for good. Push is
the return channel; each case is a lost daily return or a privacy leak.

## Fix (client only; no new route, no DDL, no push sent)
1. syncPush: do not adopt a subscription another account owns. If any localStorage key that starts
   with the scoped PUSH_ENDPOINT_STORAGE prefix and belongs to a DIFFERENT user id holds
   `existing.endpoint`, return without posting (B opts in through enablePush, which already
   unsubscribes and re-subscribes, ~:333). Keep adoption when no account owns it (the offline
   first-POST case) and keep A's own re-sync and key-rotation paths exactly as they are.
2. signOutOfThisDevice (lib/sign-out.ts): before `leave()`, best effort and inside the existing
   deadline: serviceWorker.getRegistration() -> pushManager.getSubscription() -> unsubscribe(), and
   clear that user's two scoped push keys so a later sign-in by the same student re-subscribes
   through syncPush. Injected like `forget` so tests need no browser. It must run on the confirmed
   AND the failed/timeout sign-out paths, and a throwing or hanging one must never stop `leave`.
   The server copy is dropped by the existing 410 path (lib/push-send.ts ~:405 removeSub): do not
   add a server call.

## Owned files
lib/push-client.ts, lib/sign-out.ts, tests/push-client.test.ts, tests/sign-out.test.ts.
If the sign-out call sites must pass the new dependency, prefer a default inside lib/sign-out.ts so
no page file changes; app/dashboard/page.tsx and app/pack/[id]/page.tsx belong to siblings and must
not be touched. tests/dashboard-sign-out-goes-to-auth.test.ts: move a pin only if one breaks.

## Tests that must fail on main
push-client: A's scoped keys + A's live subscription, syncPush("user-B") -> zero POSTs to
/api/push/subscribe and no user-B keys (main: one POST). Still passing: syncPush("user-A") with a
rotated endpoint posts; a browser with a subscription and no scoped keys at all posts once.
sign-out: the injected push-forget is called on both paths; a rejecting one and a never-settling
one still reach `leave` within the deadline; the user's two scoped keys are gone afterwards.
Mutants (shasum backup, restore byte-for-byte): remove the owner check -> first test red; remove
the forget call -> sign-out test red.

## Measure
`npx tsx --test tests/push-client.test.ts tests/sign-out.test.ts tests/dashboard-sign-out-goes-to-auth.test.ts`
and every tests/push*.test.ts, 0 fail; tsc 0; eslint silent on the four files. No build. Every fetch
in the tests is answered by a stub; never send a real push, never call /api/push/* on a server.

## Do not change
public/sw.js, lib/push-store.ts, lib/push-send.ts, the routes, MAX_SUBS, enablePush's flow.
