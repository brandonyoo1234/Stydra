-- Invite tokens are secrets. Close the table that was handing them out.
--
-- Found by querying the live project with the publishable key that ships inside
-- the client bundle:
--
--   GET /rest/v1/pack_invites?select=*  ->  every row, tokens included
--   GET /rest/v1/packs?select=*         ->  [] (correctly locked down)
--
-- So anyone could list every invite token in the project and walk into any pack
-- that had ever been shared, without ever being sent a link. The same read also
-- proved the invite page was broken in the other direction: the embedded
-- `packs(...)` came back null for exactly the audience an invite is for, since a
-- pack is readable by its owner and its members and an invitee is neither yet.
--
-- Both are fixed by moving the read to the server: app/api/invite/[token]/route.ts
-- resolves the token with the service role, hands back a title and a card count,
-- and inserts the membership itself after checking the token. Nothing below is
-- needed by the app any more — it only takes away what the browser can reach.
--
-- RUN THIS AFTER DEPLOYING that route. A browser still running the old bundle
-- reads pack_invites directly, and after this it will say "invalid link"
-- instead. (It was already showing a broken page, so nothing working regresses.)
--
-- Idempotent. Safe to re-run. Reversible: the policies are named below.

begin;

-- pack_invites: only the person who created an invite can see it.
------------------------------------------------------------------

alter table pack_invites enable row level security;

-- Drop whatever is currently on the table without needing to know its names.
do $$
declare pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'pack_invites'
  loop
    execute format('drop policy %I on public.pack_invites', pol.policyname);
  end loop;
end $$;

-- The owner reads back the token they just created, to build the link.
create policy "invites: creator reads" on pack_invites
  for select using (created_by = auth.uid());

-- The pack page creates invites from the browser; created_by can only be you.
create policy "invites: creator creates" on pack_invites
  for insert with check (created_by = auth.uid());

-- Revoking a link you sent by mistake.
create policy "invites: creator deletes" on pack_invites
  for delete using (created_by = auth.uid());

-- Redeeming is a server job now: the service role bypasses RLS entirely, so an
-- invitee never needs to read this table and no policy grants them that.

-- pack_members: the server decides who joins.
----------------------------------------------

alter table pack_members enable row level security;

-- The invite page used to insert the membership row itself, from the browser.
-- Which meant the token was decoration: the insert named a pack_id and a
-- user_id, and nothing in the database asked where the invite had come from.
-- Anyone could join any pack by posting a row with the id they wanted.
--
-- Every read of this table stays exactly as it is (the dashboard, the profile
-- count and the pack's member count all still work); only the write goes.
-- A policy written `for all` covers reads too, so those are re-created as
-- select-only using the condition they already carried, rather than dropped.
do $$
declare pol record;
begin
  for pol in
    select policyname, cmd, qual from pg_policies
    where schemaname = 'public' and tablename = 'pack_members'
      and cmd in ('INSERT', 'ALL')
  loop
    if pol.cmd = 'ALL' and pol.qual is not null then
      execute format(
        'create policy %I on public.pack_members for select using (%s)',
        left(pol.policyname, 55) || ' (read)', pol.qual
      );
    end if;
    execute format('drop policy %I on public.pack_members', pol.policyname);
  end loop;
end $$;

commit;

-- Verify. The first should list only the three "invites:" policies above; the
-- second should come back empty — no way in from the browser.
--
--   select policyname, cmd from pg_policies
--   where tablename = 'pack_invites';
--
--   select policyname, cmd from pg_policies
--   where tablename = 'pack_members' and cmd in ('INSERT', 'ALL');
--
-- And from a shell, with the publishable key — this should now be []:
--
--   curl -s "$SUPABASE_URL/rest/v1/pack_invites?select=token" \
--     -H "apikey: $PUBLISHABLE_KEY" -H "Authorization: Bearer $PUBLISHABLE_KEY"
