# purchase-reported-right (M) — the first sales reach Meta and funnel_events, at the price paid

Main: d75ac8f3. Two defects in one path (the webhook's purchase report), one owner. No paying customer exists yet, so
the first sale is exactly the signal the ad account and the runbook queries are waiting for.

## 1. A yearly Pro sale is reported at the monthly price
Evidence: lib/subscription.ts:104-112 `billingFromVariantId` returns "yearly" only when the id is in
`LS_VARIANT_PRO_YEARLY`, else "monthly". SESSIONS.md:7569 records production getting only
`LS_VARIANT_PRO=1771486,1771492` and `LS_VARIANT_MAX=1771147`; the auditor's `vercel env ls production` (names only)
found no `LS_VARIANT_PRO_YEARLY` (the planner could not re-run that; the code fallback is right either way). The route
passes it straight on: app/api/webhooks/lemonsqueezy/route.ts:335 `billing: billingFromVariantId(variantId)`;
lib/purchase.ts:350-354 `settledUsd` then prices it monthly (13.99 against 104.99). `variantName` is already read at
route.ts:151, and the yearly variant is named "Stydra Pro Yearly" (SESSIONS.md:7561-7566).
Fix: `billingFromVariantId(variantId, env, variantName?)`: yearly when the id is in `LS_VARIANT_PRO_YEARLY` (the override,
unchanged) OR the name matches `/\b(year|yearly|annual)/i`. The route passes `variantName`. Check what `settledUsd`
does for a plan with no yearly price (Max) and keep it from inventing one.

## 2. `subscription_created` arriving after its own `subscription_updated` reports nothing
Evidence: route.ts:282-292 returns `{ ok: true, stale: true }` on `skipped` before the report at :324; lib/profile.ts:626
orders with `lt`, so an equal `updated_at` is refused; lib/purchase.ts:48-52 lets only `subscription_created` report.
The audit drove the real handler with signed events against a stateful stub: updated(active, T) then created(active, T)
→ plan pro (correct), 0 purchase rows; concurrent deliveries lost the purchase in 40/40 runs with an existing profile.
The same loss when created's first delivery 500s and its retry lands after updated. tests/purchase-reported-once.test.ts:582
pins the current order.
Fix: report for `reportsPurchase(event) && newPlan !== "free"` on the skipped path too (never on the error path), and
make the report idempotent instead of leaning on the guard: `purchaseEventId` (lib/purchase.ts:70) is deterministic per
subscription, so before inserting, read `funnel_events` for that `event_id` and do nothing (no insert, no Meta relay) when
a row exists. `funnel_events.event_id` has no unique index (db/funnel-events.sql:64), so the read is what stops a second
row. On the skipped path, if that read fails, do not report (a miss is cheaper than a double); on the applied path a
failed read reports as today. Two truly simultaneous deliveries can still both insert; Meta dedupes on the event id —
say so in a comment and the write-up. Keep `reportPurchase` awaited and unable to reject.

## Owned files
app/api/webhooks/lemonsqueezy/route.ts, lib/purchase.ts, lib/subscription.ts, tests/subscription.test.ts,
tests/purchase-reported-once.test.ts.

## Tests that must fail on main
- Unit: env `{ LS_VARIANT_PRO: "1771486,1771492", LS_VARIANT_MAX: "1771147" }`, id 1771492, name "Stydra Pro Yearly" →
  "yearly"; id 1771486, name "Stydra Pro" → "monthly"; the env list alone still → "yearly"; Max unchanged.
- Route level, stub PostgREST and the test fetcher the file already uses: signed created for 1771492 "Stydra Pro Yearly"
  relays 104.99 (main: 13.99). Signed updated then created (same `updated_at`, same subscription id) → exactly one
  `funnel_events` insert (main: 0); created sent a second and third time → still one; updated alone (a renewal) → 0;
  created first → 1. Rewrite the pin at :582 to the new rule. Mutation: drop the event-id read → the redelivery test red.

## Do not
Touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no request leaves the test process. Change the watermark or
ownership guards in lib/profile.ts, or what plan any event grants. Build the two-subscriptions ledger (dropped: M, rare,
needs its own design). Print no secret or env value.

## Rules for every w53 item
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch failing every non-local request before Chrome starts. No production writes, no /api/generate or /api/try through a server, no production page in a browser, no cron/push/email, no Lemon Squeezy/Meta/Vercel env/DDL, no live Anthropic calls, never print secrets, never push. Mutation-test with a shasum backup and restore byte-for-byte.
Machine: up to sixteen siblings build at once. Iterate with `npx tsc --noEmit` and `npx tsx --test tests/<name>.test.ts`; build with `NODE_OPTIONS=--max-old-space-size=3072`, retry after two minutes if it dies of memory; headless installed Chrome with its own --user-data-dir and a debugging port from your range.
