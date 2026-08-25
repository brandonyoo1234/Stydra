-- Which advert produced this account. First touch, written once at sign-up.
-- Safe to run more than once (idempotent). Reversible: drop the columns.
--
-- WHAT QUESTION THIS ANSWERS AND WHY NOTHING ELSE CAN
--
-- funnel_events measures the path: how many landed, how many ran the demo, how
-- many signed up. It cannot tell you which campaign produced *revenue*, and
-- revenue is the only number that decides whether a campaign lives. The reason
-- is structural rather than a gap in the table: the row that proves revenue —
-- the purchase — arrives from the Lemon Squeezy webhook days or weeks later,
-- from a server, with no browser and no visitor id attached to it. There is
-- nothing in that request to join back to the click.
--
-- The account is the join. It is the one thing present at both ends: created
-- by the person who clicked the advert, and named by the subscription that
-- pays. So the campaign is written onto the profile at sign-up and stays
-- there, and the whole report is one query:
--
--   select signup_utm_campaign, plan, count(*)
--   from profiles group by 1, 2 order by 1;
--
-- FIRST TOUCH, NEVER OVERWRITTEN
--
-- These columns hold the visit that introduced this person to the product, not
-- the most recent one. The direct visit three days later is not a second
-- introduction, and letting it win is how paid traffic reports itself as
-- organic. lib/attribution.ts never rewrites a stored capture, and this write
-- happens exactly once, in the same call that saves the username at onboarding.
--
-- All null is the ordinary state of an organic sign-up, and of every row that
-- exists today. An untagged visit stores nothing at all — deliberately, because
-- a first touch recorded for an organic reader is the record that would refuse
-- the advert click a week later.
--
-- WHAT IS IN THEM
--
-- Only what was in the URL of a link we published: the utm_* parameters we set
-- ourselves and Meta's click id. No names, no addresses, nothing typed. The
-- landing path has any id segment already replaced with `*` by the app, for the
-- same reason next.config.ts sets a Referrer-Policy: a pack id has no business
-- in a marketing report.
--
-- The app works without these columns. lib/profile.ts detects the missing
-- column (42703 / PGRST204), retries the write with the username alone and logs
-- a line naming this file — so a deploy that reaches production before this SQL
-- does saves the account and loses only the attribution.

begin;

alter table profiles add column if not exists signup_utm_source text;
alter table profiles add column if not exists signup_utm_medium text;
alter table profiles add column if not exists signup_utm_campaign text;
alter table profiles add column if not exists signup_utm_content text;
alter table profiles add column if not exists signup_utm_term text;
alter table profiles add column if not exists signup_fbclid text;
alter table profiles add column if not exists signup_landing_path text;
alter table profiles add column if not exists signup_first_seen text;

comment on column profiles.signup_utm_campaign is
  'First-touch utm_campaign, captured in the browser and written once at '
  'onboarding. Join with plan to see which campaign produced revenue. Null on '
  'organic sign-ups and on every row predating this file.';

comment on column profiles.signup_fbclid is
  'First-touch Meta click id. Kept so a purchase can be reconciled against '
  'Meta''s own attribution by hand when the numbers disagree.';

comment on column profiles.signup_first_seen is
  'ISO timestamp of the click, as the browser saw it. Text rather than '
  'timestamptz: it comes from a device clock that may be wrong, and a wrong '
  'clock should not fail the write that carries the campaign.';

-- The report above groups by campaign across the whole table, so it reads
-- every row either way; this index is for the narrower question — "show me the
-- accounts from this campaign" — which is the one asked while a campaign is
-- running. Partial, because the column is null on most rows and an index of
-- nulls is a table scan wearing a different hat.
create index if not exists profiles_signup_campaign_idx
  on profiles (signup_utm_campaign)
  where signup_utm_campaign is not null;

commit;

-- Check afterwards — this should return the columns, with all nulls at first:
--
--   select signup_utm_campaign, signup_fbclid, count(*)
--   from profiles group by 1, 2;
