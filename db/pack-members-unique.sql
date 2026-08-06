-- One membership row per person per pack.
-- Safe to run more than once (idempotent). Reversible: drop the constraint.
--
-- READ THIS BEFORE ASSUMING IT ADDS ANYTHING
--
-- On the live database it doesn't. pack_members was created in the Supabase
-- dashboard with `unique (pack_id, user_id)` already on it, and that constraint
-- — pack_members_pack_id_user_id_key — has been enforcing this the whole time.
--
-- The first version of this file did not know that, and created a *second*
-- unique index on the same two columns. It enforced nothing the first one
-- didn't and cost a B-tree write on every join. The `drop index` at the bottom
-- removes it; that is the only statement here that changes this database.
--
-- WHY THE FILE STAYS, GIVEN THAT
--
-- Because nothing in db/ said the key existed, and db/ is where this repo
-- writes down the schema it depends on. Absence read as absence: the 23505
-- branch in app/api/invite/[token]/route.ts looked exactly like a recovery path
-- for a constraint nobody had declared. It isn't. It fires, and it always has.
-- Reading a table's DDL out of a dashboard is not something a test can do, so
-- an undeclared key is a rule the app obeys and the repo can't check.
--
-- tests/db-unique-indexes.test.ts reads this file back against the app: right
-- table, columns the app actually filters and writes. That is the part that was
-- worth keeping.
--
-- WHAT DEPENDS ON IT
--
-- The join handler treats Postgres error 23505 as "they were already in the
-- pack, which is a success from here", which is the right way to write it.
--
-- Four read sites also de-duplicate on the way out: toMemberList in
-- lib/pack-members.ts, the `alreadyMember` list-read in the invite route, and
-- the `[...new Set(...)]` in app/dashboard/page.tsx and app/profile/page.tsx.
-- Those are belt-and-braces rather than the workarounds they looked like — the
-- constraint means they can never have anything to do.

begin;

-- 1. Declare the key, if this database is one that somehow lacks it — a fresh
--    project stood up from db/ alone rather than from the dashboard. On the
--    live database the constraint is already there and this does nothing.
--
--    By name rather than by column list: the name is what the error message
--    and every later `drop constraint` refer to, so two databases disagreeing
--    about it is its own kind of drift.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.pack_members'::regclass
      and conname = 'pack_members_pack_id_user_id_key'
  ) then
    alter table pack_members
      add constraint pack_members_pack_id_user_id_key unique (pack_id, user_id);
  end if;
end $$;

-- 2. Remove the duplicate index the first version of this file created.
--    `if exists` so this is a no-op on a database that never ran that version.
drop index if exists pack_members_pack_user_key;

commit;

-- Check afterwards — this should return exactly one row, the constraint-backed
-- index, and not a second one beside it:
--
--   select indexname from pg_indexes
--     where tablename = 'pack_members' and indexdef like '%pack_id, user_id%';
