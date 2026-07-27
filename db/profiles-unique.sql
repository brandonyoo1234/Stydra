-- One profile row per user, enforced by the database.
-- Safe to run more than once (idempotent). Reversible: drop the index.
--
-- WHY THIS MATTERS MORE THAN IT LOOKS
--
-- Four places create a profile — the Lemon Squeezy webhook, the username save,
-- the avatar save and the settings page — and every one of them did the same
-- check-then-insert: select the row, insert if nothing came back. Two of those
-- overlapping is enough to leave a user with two rows, and buying Pro with the
-- profile page open does exactly that. Nothing in the schema stopped it.
--
-- A duplicate row is not cosmetic. Every plan read in the app is .single() or
-- .maybeSingle(), and PostgREST answers those with 406 / PGRST116 when more
-- than one row matches. So a second row means, all at once:
--
--   * the Lemon Squeezy webhook's profile lookup fails, it returns 500, Lemon
--     Squeezy retries, the retry fails the same way — the purchase is never
--     applied;
--   * lib/rate-limit.ts reads PGRST116 as "no profile, so free" and refuses
--     paid features on the server;
--   * every page's plan read comes back null and renders the paywall.
--
-- A paying customer gets nothing, on every surface, permanently — and there is
-- no error anywhere that says why.
--
-- The application code was made race-safe alongside this (lib/profile.ts), but
-- that code closes the race by relying on the unique violation this index
-- raises. Until the index exists, two writers can still both insert.

begin;

-- 1. Collapse existing duplicates, keeping ONE row per user.
--
--    Which row survives is the whole point: rank the paid plan first, so a
--    merge can never demote someone who paid. Among rows on the same plan,
--    prefer the one that actually has profile data, then the oldest — the
--    oldest is the row every other table's history was written alongside.
--
--    This deliberately picks a winning row rather than merging fields across
--    rows: profiles has grown columns over time (language, reminders_enabled,
--    last_reminder_sent) and a field-by-field merge would silently drop any
--    column added after this file was written.
with ranked as (
  select
    id,
    row_number() over (
      partition by user_id
      order by
        case plan when 'max' then 0 when 'pro' then 1 else 2 end,
        (username is not null and username <> '') desc,
        (avatar_url is not null and avatar_url <> '') desc,
        (customer_portal_url is not null) desc,
        created_at asc,
        id asc
    ) as rn
  from profiles
)
delete from profiles p
using ranked r
where p.id = r.id
  and r.rn > 1;

-- 2. Make it impossible to get back into that state.
--    An index rather than a table constraint so the "if not exists" is honest
--    on a re-run; ON CONFLICT (user_id) resolves against it either way.
create unique index if not exists profiles_user_id_key on profiles (user_id);

commit;

-- Check afterwards — this should return no rows:
--
--   select user_id, count(*) from profiles group by user_id having count(*) > 1;
