-- Anyone could put themselves on anybody's friends list.
--
-- The `friends` policies were made in the Supabase dashboard and were never in
-- this repo. tests/owned-writes.test.ts has said so in as many words since the
-- day it was written — "what stops them reaching somebody else's row is a
-- policy that isn't in this repo" — and named the two friendship writes as its
-- worst case. They were read back off pg_policies on the live project on
-- 2026-08-20, and the readback is the block below.
--
-- Permissive policies are OR'd, so the loosest one decides. "Users can manage
-- their own friend rows" is `for all`, which includes INSERT, and its
-- with_check accepts any row the signed-in student is *on* — from either side.
-- The publishable key ships inside the client bundle, so:
--
--   POST /rest/v1/friends
--     {"user_id": "<anyone>", "friend_id": "<me>", "status": "accepted"}
--
-- is an accepted friendship with somebody who never agreed to one. Nothing
-- distinguishes it afterwards: a row naming X as `user_id` and me as
-- `friend_id` is exactly the shape a genuine request X sent and I accepted
-- leaves behind, so app/friends/page.tsx draws the forger as a friend and there
-- is no read that could tell it not to. What that buys is /leaderboard, which
-- is a friends-only board: the victim's XP, their pack counts, their username
-- and their avatar, and the victim's name on the forger's own board.
--
-- The same policy's `for all` covers UPDATE with the same either-side
-- with_check, which is two more doors. The sender of a pending request may flip
-- it to accepted — this app's one two-party action, made a one-party one, which
-- is the risk tests/owned-writes.test.ts describes the accept filter as the
-- visible half of. And because a with_check tests the row *after* the update
-- and a policy cannot compare it to the row before, anyone on a row may rewrite
-- the other side of it: a pending row of mine, retargeted from X to Y, is a
-- friendship with Y that Y never saw a request for.
--
-- So: INSERT is narrowed to rows the caller owns, UPDATE to the one person a
-- request is addressed to, and SELECT and DELETE stay two-sided, which is what
-- the friends list and the Remove button need. Retargeting is closed with a
-- column grant rather than a policy, because it is not a question a policy can
-- ask: `grant update (status)` is the only spelling of "you may answer this
-- request, not rewrite whose it is".
--
-- The three policies this file replaces, exactly as pg_policies had them.
-- Quoted so this is reversible, and read by tests/friends-owner.test.ts, which
-- drives both sets over the same rows and fails unless the old ones admit the
-- forged row and the new ones refuse it:
--
--   previous policy "Users can create friend requests" on friends
--     for insert to authenticated
--     with check (auth.uid() = user_id);
--
--   previous policy "Users can manage their own friend rows" on friends
--     for all to authenticated
--     using (auth.uid() = user_id or auth.uid() = friend_id)
--     with check (auth.uid() = user_id or auth.uid() = friend_id);
--
--   previous policy "Users can manage their own friends" on friends
--     for all to authenticated
--     using (auth.uid() = user_id or auth.uid() = friend_id)
--     with check (auth.uid() = user_id);
--
-- lib/friendship.ts is the other half, the way app/api/invite/[token]/route.ts
-- is the other half of db/invite-owner.sql — except that the halves sit the
-- other way up here. An invite is written by a route we control, so the route
-- is what shuts that door and the policy is the layer under it. A friendship is
-- written from the browser with a key anybody can read out of the bundle, so
-- *this file* is what shuts this one, and lib/friendship.ts is the layer above:
-- it is the only place in the app that writes this table, and it refuses to
-- name anybody but the caller as `user_id`, so no deployed code path can
-- produce the row this policy now rejects.
--
-- There is no second file to keep in step with — db/ has never held a friends
-- policy, which is the whole reason the weak one went unread for so long. If
-- one is ever added it has to carry these policies too, the way
-- db/invite-tokens.sql carries db/invite-owner.sql's;
-- tests/friends-owner.test.ts checks every db/*.sql that mentions this table.
--
-- Idempotent. Safe to re-run. Reversible: the previous policies are quoted
-- above, and the grant this replaces is `grant update on friends`.

begin;

-- The permissive one. Dropped rather than narrowed: its INSERT half is the
-- hole, and `for all` is what made one policy answer four questions.
drop policy if exists "Users can manage their own friend rows" on friends;
drop policy if exists "Users can manage their own friends" on friends;
drop policy if exists "Users can create friend requests" on friends;

drop policy if exists "friends: either side reads" on friends;
drop policy if exists "friends: you send your own requests" on friends;
drop policy if exists "friends: the addressee answers" on friends;
drop policy if exists "friends: either side ends it" on friends;

-- A friendship is one row naming two people and either of them may have sent
-- it, so "my friendships" is both sides. Same filter lib/friendship.ts builds.
create policy "friends: either side reads" on friends
  for select to authenticated
  using (auth.uid() = user_id or auth.uid() = friend_id);

-- The hole. A request is sent by the person named as `user_id`, and naming
-- yourself as the `friend_id` of a row you invented is not sending one.
create policy "friends: you send your own requests" on friends
  for insert to authenticated
  with check (auth.uid() = user_id);

-- A request is only the addressee's to answer. The sender accepting their own
-- would make this app's one two-party action a one-party one — which is the
-- filter app/friends/page.tsx already carries, now with something under it.
create policy "friends: the addressee answers" on friends
  for update to authenticated
  using (auth.uid() = friend_id)
  with check (auth.uid() = friend_id);

-- Either side may end a friendship, and either side may decline a request:
-- both are this delete, and the Remove button sends it from whichever side
-- pressed it.
create policy "friends: either side ends it" on friends
  for delete to authenticated
  using (auth.uid() = user_id or auth.uid() = friend_id);

-- What a policy cannot say. A with_check sees only the row the update would
-- leave behind, so "and don't change who is on it" has to be a grant: the
-- addressee may answer a request, and `status` is the whole of what answering
-- one means. Without this, an update that keeps the caller as `friend_id` may
-- still move `user_id` to somebody who never sent anything.
revoke update on friends from authenticated;
grant update (status) on friends to authenticated;

commit;
