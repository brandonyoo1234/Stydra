-- Retention: clear Meta's click id once it can no longer attribute anything.
-- Safe to run more than once (idempotent). Reversible: drop the function and
-- unschedule the job — but not the scrub itself, which is the point of it.
--
-- WHAT THIS DELETES, AND WHAT IT DELIBERATELY DOES NOT
--
-- `fbclid` is the one column in this database that is a cross-site advertising
-- identifier. Meta puts it on the link, it identifies the click inside Meta's
-- graph, and it is the value app/api/events/route.ts rebuilds `_fbc` from when
-- the cookie is gone. Everything else the funnel log holds is first-party: an
-- event name, a random visitor id, a path, a locale, our own utm_* tags.
--
-- So this clears the identifier and keeps the row. Nothing is deleted. Every
-- count, every rate and every campaign group-by in META-ADS-RUNBOOK.md reads
-- exactly what it read before — `select utm_campaign, count(*) from
-- funnel_events group by 1` is unchanged to the row, because utm_campaign is
-- ours and stays.
--
-- That distinction is the whole design. The obvious retention policy — delete
-- pre-sign-in `funnel_events` rows after N days — was written and rejected
-- twice, because those rows are the denominator for every rate the ad spend is
-- judged on. A funnel with the tops of its stages deleted does not report a
-- smaller funnel, it reports a better one: the landings go and the signups
-- stay, and the conversion rate a budget decision gets made on climbs for no
-- reason anybody can see. Deleting measurement to satisfy a privacy principle
-- would have destroyed the measurement and kept the identifier for its whole
-- retention window anyway, which is the wrong half of the trade in both
-- directions.
--
-- WHY THIRTY DAYS
--
-- Meta's longest attribution window is 7-day click. After it closes, an fbclid
-- can attribute nothing: the campaign it belonged to has already reported, and
-- Meta itself will not credit a conversion to a click that old. What is left
-- is a hand-reconciliation use — profiles.signup_fbclid's own comment says so,
-- "kept so a purchase can be reconciled against Meta's own attribution by hand
-- when the numbers disagree" — and that argument is worth a month, while a
-- campaign is running and being argued about, and not worth a year.
--
-- Thirty days is the default and the argument. The function takes an interval,
-- so a one-off `select scrub_fbclid(interval '7 days')` is available for a
-- reason, and the scheduled job is what states the policy.
--
-- WHAT SURVIVES A SCRUB, AND WHY THAT IS THE POINT
--
-- `signup_utm_campaign` — the column that actually answers "which campaign
-- produced revenue" — is untouched, on purpose. The report in
-- db/profile-attribution.sql is `select signup_utm_campaign, plan, count(*)
-- from profiles group by 1, 2`, and it does not read the click id at all. The
-- thing that is given up here is the ability to send Meta a rebuilt `_fbc` for
-- a purchase that lands more than a month after the click — which Meta was
-- never going to attribute. lib/purchase.ts already resolves that to nothing on
-- every failure and sends the relay without it, so a scrubbed row is a path it
-- has taken since the day it was written.

begin;

-- Guarded on both sides, because this file can be run before the tables it
-- scrubs exist. db/funnel-events.sql is step 1 of the handoff and
-- db/profile-attribution.sql is step 3; a scheduled job that raises every night
-- because step 3 was skipped is an error nobody reads in a log nobody opens.
-- A missing column is not an error here, it is nothing to scrub.
create or replace function public.scrub_fbclid(older_than interval default interval '30 days')
returns table (funnel_events_cleared bigint, profiles_cleared bigint)
language plpgsql
as $fn$
declare
  cutoff timestamptz := now() - older_than;
  ev bigint := 0;
  pr bigint := 0;
begin
  if to_regclass('public.funnel_events') is not null then
    update funnel_events set fbclid = null
     where fbclid is not null and created_at < cutoff;
    get diagnostics ev = row_count;
  end if;

  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'profiles'
         and column_name in ('signup_fbclid', 'created_at')) = 2 then
    update profiles set signup_fbclid = null
     where signup_fbclid is not null and created_at < cutoff;
    get diagnostics pr = row_count;
  end if;

  return query select ev, pr;
end;
$fn$;

comment on function public.scrub_fbclid(interval) is
  'Clears Meta click ids older than the given interval (default 30 days) from '
  'funnel_events and profiles, leaving every row and every first-party column '
  'in place. Called once a day by the app: app/api/cron/reminders/route.ts via '
  'lib/retention.ts, with the service role. Also scheduled by pg_cron where '
  'that extension is enabled, which is harmless duplication. Not callable from '
  'the browser.';

-- A function in `public` is a PostgREST endpoint. Postgres grants EXECUTE to
-- PUBLIC on every new function, so without these three lines
-- `POST /rest/v1/rpc/scrub_fbclid` is a call any browser holding the
-- publishable key may make — and that key ships inside this app's own
-- JavaScript.
--
-- What it could actually do is smaller than that sounds, and worth writing
-- down rather than overstating. This function is SECURITY INVOKER, so row-level
-- security and column privileges both still apply to whoever called it:
-- `funnel_events` has RLS on with no policies, so the update there matches no
-- rows for anon or authenticated, and after db/profiles-plan-grant.sql a
-- signed-in student may write `signup_fbclid` on their own row and nowhere
-- else. The worst case is somebody clearing their own click id, which is a
-- thing this file does for them anyway.
--
-- It is revoked regardless, for the reason the grant file exists: a privilege
-- nothing needs is one whose blast radius is an argument rather than a fact,
-- and the argument above depends on two other files staying the way they are.
-- Make it SECURITY DEFINER later — which is the obvious change when the scrub
-- has to run somewhere without table ownership — and the fact becomes false
-- while the revoke stays true.
revoke all on function public.scrub_fbclid(interval) from public;
revoke all on function public.scrub_fbclid(interval) from anon;
revoke all on function public.scrub_fbclid(interval) from authenticated;

commit;

-- Once, now, for everything already past the window.
select * from public.scrub_fbclid();

-- And nightly, if pg_cron is installed. A one-off scrub is stale the next
-- morning: the rows written today become the rows that are thirty days old in
-- a month, and a retention policy that has to be remembered is a retention
-- policy that stops.
--
-- On this project it is not installed and cannot be from here: `create
-- extension pg_cron` needs a privilege the SQL editor's session is not given,
-- so it is a toggle in the dashboard by whoever owns the account. Rather than
-- leave the policy resting on somebody pressing that, the repeat was moved into
-- the app — app/api/cron/reminders/route.ts calls this function once a day with
-- the service role, which is the one grantee the revokes above leave standing.
-- See lib/retention.ts. This block is kept anyway: both callers do the same
-- idempotent update, whichever runs first leaves the other nothing to clear,
-- and a database that has the extension should schedule it in the database.
--
-- Dynamic, because `cron` does not exist as a schema when this file is parsed
-- against a project that has not enabled the extension, and a static reference
-- would make the whole file fail to run there rather than the one statement
-- that needs it. 03:20 UTC is off the hour on purpose — Supabase's own
-- maintenance clusters on it.
do $sched$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'scrub-fbclid';
    perform cron.schedule('scrub-fbclid', '20 3 * * *', 'select public.scrub_fbclid()');
    raise notice 'scrub_fbclid scheduled nightly at 03:20 UTC';
  else
    raise notice 'pg_cron is not enabled, so nothing was scheduled here. The scrub still repeats: app/api/cron/reminders/route.ts calls it once a day. Enable the extension under Database -> Extensions and re-run this file if you would rather the database owned the schedule.';
  end if;
end;
$sched$;

-- Check afterwards. The first should return no rows at all; the second should
-- show the job; the third should be empty, which is the revoke holding.
--
--   select count(*) from funnel_events
--    where fbclid is not null and created_at < now() - interval '30 days';
--
--   select jobname, schedule, command from cron.job where jobname = 'scrub-fbclid';
--
--   select grantee, privilege_type from information_schema.routine_privileges
--    where routine_name = 'scrub_fbclid' and grantee in ('anon', 'authenticated', 'PUBLIC');
