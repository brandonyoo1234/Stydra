-- When the plan on a profile was last set by a subscription event.
-- Safe to run more than once (idempotent). Reversible: drop the column.
--
-- WHY A PAYING CUSTOMER CAN END UP ON FREE WITHOUT IT
--
-- Lemon Squeezy retries a delivery that failed, and a retry re-sends the
-- *original* payload — not a fresh look at the subscription. The webhook
-- applied whatever arrived, in arrival order, with nothing to say that an
-- earlier state had already been overtaken. So:
--
--   1. subscription A expires. Lemon Squeezy sends subscription_expired.
--   2. Our handler answers 500 — a Supabase blip, or a variant renamed past
--      "pro"/"max", which app/api/webhooks/lemonsqueezy answers 500 on purpose.
--   3. The student resubscribes. Subscription B is created, the webhook
--      succeeds, and their profile says pro.
--   4. Lemon Squeezy retries step 1's delivery. It still says "expired".
--   5. The profile says free. They are paying us and have free-tier limits,
--      on every screen at once, and nothing corrects it until the next
--      renewal event weeks later.
--
-- An exact re-delivery of a *successful* event is the same shape, and Lemon
-- Squeezy makes no at-most-once promise.
--
-- This column is the watermark that fixes it: each subscription event carries
-- its own `updated_at`, which is the moment the subscription actually changed,
-- and the webhook only writes a plan when that moment is newer than the one
-- already recorded here. The comparison happens inside the UPDATE's own filter,
-- so two deliveries in flight at once can't both pass it.
--
-- Null means "no subscription event has ever been applied to this row", which
-- every event is newer than. That is the right default for the rows that exist
-- today: backfilling a real time would be inventing one, and backfilling `now()`
-- would make the next legitimate renewal look stale.
--
-- The app works without this column — it detects the missing column (42703 /
-- PGRST204) and falls back to the old unconditional write, logging a line that
-- names this file. So deploying before running this is safe; it just leaves the
-- hole open.
--
-- Run db/profiles-unique.sql too if you haven't. This column decides *whether*
-- to write a row; that index is what stops a second row existing to write.

begin;

alter table profiles add column if not exists plan_updated_at timestamptz;

comment on column profiles.plan_updated_at is
  'Lemon Squeezy subscription.updated_at of the event that last set plan. '
  'The webhook refuses any event not newer than this, so a retried or '
  'reordered delivery cannot undo a later one. Null = none applied yet.';

commit;

-- Check afterwards — this should return the column, with all nulls at first:
--
--   select plan, plan_updated_at, count(*) from profiles group by 1, 2;
