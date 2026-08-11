-- An invite can only be created for a pack you own.
--
-- db/invite-tokens.sql took the join out of the browser because "anyone could
-- join any pack by posting a row with the id they wanted". It closed that on
-- `pack_members` and left the identical shape one table over. The policy it
-- wrote for creating an invite is:
--
--   create policy "invites: creator creates" on pack_invites
--     for insert with check (created_by = auth.uid());
--
-- which constrains who is named as the creator and says nothing whatsoever
-- about which pack. The publishable key ships inside the client bundle and
-- pack ids are small positive integers, so a signed-in student could:
--
--   POST /rest/v1/pack_invites  {"pack_id": <someone else's>, "created_by": <them>}
--   GET  /rest/v1/pack_invites?select=token   -- their own row, via "creator reads"
--
-- and then walk that token through /invite/<token> and press Join. Membership
-- is what `packs` grants read on, so the prize is every flashcard, the study
-- guide and quiz mode in a pack they were never sent. The owner could not take
-- it back either: `revokeInvites` filters on `created_by`, so the Cancel this
-- link button in their own invite panel does not match the intruder's row.
--
-- app/api/invite/[token]/route.ts now refuses any token whose `created_by` is
-- not the pack's `user_id`, and since that route is the only thing that can
-- write `pack_members`, the door is already shut in the deployed code. This
-- shuts it one layer earlier, so the forged row cannot be written at all.
--
-- Not urgent the way invite-tokens.sql was — nothing is exploitable once the
-- route is deployed — but worth running: a policy that permits a row no code
-- path should ever produce is a hole waiting for the next caller.
--
-- db/invite-tokens.sql now carries the same policy, so a project set up from
-- scratch never has the weak one. This file exists for the project that already
-- ran it. The two have to stay identical: that file drops every policy on this
-- table before recreating them, so a re-run with the old spelling would undo
-- this. tests/pack-invite.test.ts fails if either drifts.
--
-- Idempotent. Safe to re-run. Reversible: the previous policy is quoted above.

begin;

drop policy if exists "invites: creator creates" on pack_invites;

create policy "invites: creator creates" on pack_invites
  for insert with check (
    created_by = auth.uid()
    and exists (
      select 1 from packs
      where packs.id = pack_invites.pack_id
        and packs.user_id = auth.uid()
    )
  );

commit;
