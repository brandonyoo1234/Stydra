-- The index the fair-use limiter counts against. Safe to run more than once.
-- Reversible: drop index if exists public.api_usage_user_route_time_idx;
--
-- Every metered request in this app asks `api_usage` the same question, more
-- than once. lib/rate-limit.ts asks it for the last minute and for the month;
-- lib/usage-month.ts asks it again for the plan quota, and again for the meter a
-- student sees on /upload and /podcast before they spend anything. Three
-- predicates every time:
--
--   where user_id = $1 and route = $2 and created_at >= $3
--
-- and PostgREST's `count: "exact"` is a real COUNT, not an estimate.
--
-- There is no index for that. `api_usage` gains a row per API call and nothing
-- ever removes one, so the table only grows, and a count with nothing to stand
-- on is a sequential scan of all of it — before any of the work starts, on every
-- request, getting slower for the life of the product.
--
-- Which would be an ordinary performance note except for how the limiter fails.
-- enforceRateLimit fails OPEN, deliberately: a limiter that breaks must not stop
-- a paying customer working. So the day those counts get slow enough to hit a
-- statement timeout, the limiter does not begin refusing people — it stops
-- limiting, quietly, for as long as the condition lasts, and keeps answering
-- "under the limit". Nothing in the product looks wrong. The Anthropic invoice
-- is the first sign. That is the same failure lib/rate-limit.ts was already
-- written to make loud; this is the half of it that is in the database.
--
-- One index answers all of it, and the column order is the whole of it. The two
-- equality columns come first and the time column last, because that is the only
-- order a btree can use all three in: with `created_at` ahead of `route`, the
-- scan starts at a moment and every row after it has to be checked for the route
-- by hand, which on this table is most of them.
--
-- refundRateLimit reads the same three predicates and then takes the newest row
-- (`order created_at desc limit 1`). The same index serves it read backwards,
-- which Postgres does at the same speed, so there is no second index here and no
-- `desc` to declare.
--
-- Cost: one btree over three narrow columns, and the time it takes to add one
-- entry to it on each insert. That is the trade every index makes, and it is not
-- close to the scan it removes.
--
-- Lock: `create index` without `concurrently` holds a SHARE lock, so inserts
-- into api_usage wait for it — milliseconds on a table this size. If it has
-- grown enough for that to matter, `create index concurrently` avoids the wait,
-- but it cannot run inside a transaction block and Supabase's SQL editor wraps
-- what you paste in one, so that form has to be sent on its own.

do $$
begin
  -- The table is not created by anything in this directory — it predates it.
  -- Saying so is better than a syntax-level failure on a name, because the two
  -- read the same in the editor and only one of them means "run the other file
  -- first".
  if to_regclass('public.api_usage') is null then
    raise notice 'public.api_usage does not exist — nothing to index';
    return;
  end if;

  create index if not exists api_usage_user_route_time_idx
    on public.api_usage (user_id, route, created_at);

  raise notice 'public.api_usage_user_route_time_idx is in place';
end $$;

-- Check afterwards — the plan for the count the limiter runs on every metered
-- request should name the index rather than the table:
--
--   explain analyze
--   select count(*) from public.api_usage
--   where user_id = '00000000-0000-0000-0000-000000000000'
--     and route = 'generate'
--     and created_at >= date_trunc('month', now() at time zone 'utc');
--
-- "Index Only Scan using api_usage_user_route_time_idx" is the answer. "Seq
-- Scan" means this file has not run, or has run against a different table.

-- Nothing here deletes anything, and this file should not: those rows are the
-- counter. But the longest window any read asks for is the current month — the
-- burst count asks for a minute, the refund for fifteen — so a row from before
-- the start of the previous month is provably read by nothing. If the table ever
-- grows enough to want trimming, that is the shape, and it stays commented out
-- because it is the one statement in this directory that destroys data:
--
--   delete from public.api_usage
--   where created_at < date_trunc('month', now() at time zone 'utc') - interval '1 month';
--
-- Count the rows first, run it by hand, and don't schedule it without deciding
-- that one month of history is all this table is for. Deleting a row a count is
-- still reading gives somebody back an attempt they already spent.
