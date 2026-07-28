-- Which Lemon Squeezy subscription the plan on a profile came from.
-- Safe to run more than once (idempotent). Reversible: drop the column.
--
-- WHY A PAYING CUSTOMER CAN STILL END UP ON FREE WITH THE WATERMARK IN PLACE
--
-- db/plan-updated-at.sql made the webhook apply events in the order the
-- subscription changed rather than the order they arrived. That is the right
-- rule for one subscription. It is exactly the wrong rule for two, and a
-- student can easily have two:
--
--   1. They are on Pro — subscription A.
--   2. They hit a Max feature and buy Max from the upgrade wall. That is a
--      fresh checkout, so Lemon Squeezy creates subscription B. B's event is
--      newer than anything on the row, so it applies: plan = max.
--   3. They cancel Pro, because they are not using two subscriptions.
--   4. A's grace period ends and subscription_expired arrives for A, carrying
--      a timestamp *later* than B's creation — because it happened later.
--   5. It clears the watermark, and a Max customer is set to free.
--
-- Nothing corrects that until B renews, weeks later. The same shape demotes a
-- Max customer to Pro without anyone cancelling anything: A merely renewing
-- sends subscription_updated with status active and the Pro variant, which the
-- watermark happily accepts as the newest word on the subject.
--
-- Time cannot tell those apart, because time is not what is wrong: the event
-- is about a subscription that is no longer the one paying for this account.
-- This column records which subscription granted the plan, and the webhook
-- refuses an event from a different one when applying it would take the plan
-- DOWN. Events that grant the same tier or a better one always apply and take
-- over the record, so an upgrade never gets stuck behind the subscription it
-- is replacing.
--
-- Null means "we don't know which subscription this plan came from", which is
-- true of every row that exists today and of any plan set by hand in the
-- dashboard. Null lets a downgrade through, deliberately: refusing one would
-- keep cancelled accounts on a paid tier forever, and there is nothing to
-- backfill from — the subscription id was never stored.
--
-- The app works without this column — it detects the missing column (42703 /
-- PGRST204), falls back to the watermark alone, and logs a line naming this
-- file. So deploying before running this is safe; it just leaves the hole open.
--
-- Run db/plan-updated-at.sql and db/profiles-unique.sql too if you haven't.
-- The three answer different questions about the same write: whether this
-- event is the newest one (plan_updated_at), whether it is still the one that
-- matters (this column), and whether there is exactly one row to apply it to
-- (the unique index).

begin;

alter table profiles add column if not exists plan_subscription_id text;

comment on column profiles.plan_subscription_id is
  'Lemon Squeezy subscription id of the event that last set plan. The webhook '
  'refuses an event from a different subscription when it would lower the plan, '
  'so one subscription expiring cannot cancel a plan another one is paying for. '
  'Null = unknown, which permits the downgrade.';

commit;

-- Check afterwards — this should return the column, with all nulls at first:
--
--   select plan, plan_subscription_id, count(*) from profiles group by 1, 2;
