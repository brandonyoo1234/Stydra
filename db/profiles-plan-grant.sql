-- Any signed-in student could give themselves Max.
-- Safe to run more than once (idempotent). Reversible: `grant update on
-- profiles to authenticated` puts it back exactly as it was.
--
-- WHAT IS OPEN UNTIL THIS RUNS
--
-- `profiles` carries the paywall. `plan` is what lib/plan.ts reads to decide
-- how many packs a month, how many cards a pack, and which screens unlock;
-- `plan_subscription_id`, `plan_updated_at` and `customer_portal_url` are the
-- Lemon Squeezy webhook's record of what was actually bought. Every one of
-- them is written by the webhook, running as the service role, and by nothing
-- else in this repo.
--
-- The database does not know that. Supabase grants `authenticated` UPDATE on
-- every column of every table by default, and the publishable key that carries
-- that role ships inside the client bundle — it is in the JavaScript of every
-- page. So whatever the row-level policy says about *which* row a student may
-- write, the columns are all of them:
--
--   PATCH /rest/v1/profiles?user_id=eq.<my own id>
--     {"plan": "max"}
--
-- is a request the student is entitled to make against their own row, and it
-- is a Max subscription. Nothing downstream notices: the row is theirs, the
-- value is one the app expects, and the webhook is the only other writer, so
-- there is no reconciliation to disagree with it. It stays until somebody
-- reads the table by hand.
--
-- WHY THIS IS A GRANT AND NOT A POLICY
--
-- The same reason db/friends-owner.sql ends in one. A policy's `with_check`
-- sees the row an update would leave behind, and nothing of the row it started
-- from — so "you may edit your profile, but not the part of it you paid for"
-- is not a sentence a policy can say. It is exactly a column privilege:
--
--   revoke update on profiles from authenticated;
--   grant update (<the columns a student edits>) on profiles to authenticated;
--
-- and everything left out is, from the browser, read-only.
--
-- WHERE THE LIST COMES FROM
--
-- Not from a list of columns to protect — that list goes stale the moment a
-- column is added, and it goes stale in the dangerous direction. It is the
-- other way round: the columns the *client* writes, which are the arguments of
-- every `saveProfile` call made with the browser's own supabase client.
--
--   app/settings/page.tsx      username, avatar_url, reminders_enabled
--   app/profile/page.tsx       username, avatar_url
--   app/language-provider.tsx  language
--   app/onboarding/page.tsx    username, language, + attributionFields(...)
--   app/claim/page.tsx         attributionFields(...)
--
-- `attributionFields` (lib/attribution.ts) prefixes every key with `signup_`,
-- and db/profile-attribution.sql is the eight columns it can produce. Those
-- are here because the browser is the only thing that has ever seen the ad
-- click: the student's own page is what records which campaign they came from.
--
-- `user_id` is deliberately NOT in the list. `saveProfile` goes through
-- `updateOrInsert`, where it is the *filter* — `.update(fields).eq("user_id",
-- …)` — and never a value being set. Filtering needs SELECT, not UPDATE. It is
-- also the column that must not move: a row retargeted at somebody else's
-- user_id is their plan, rewritten by its new owner.
--
-- tests/profiles-plan-grant.test.ts reads this file and the call sites above
-- and fails if the two lists stop matching, in either direction — a column
-- granted that nothing writes, or a save that would be refused in production
-- and works fine in every test because tests do not have grants.
--
-- WHAT THIS DOES NOT CLOSE
--
--   * Nothing, for the browser's two verbs. INSERT is closed below, in the
--     same transaction. It had to be: `updateOrInsert` (lib/upsert.ts:108)
--     inserts from the browser whenever the UPDATE matched no row, which for a
--     brand-new account is the ordinary case right up until onboarding saves a
--     username — so a locked UPDATE and an open INSERT is
--     `POST /rest/v1/profiles {"user_id": "<mine>", "plan": "max"}`, which is
--     the same Max subscription by the other verb, and a green test board
--     either way. The risk really is asymmetric, and it is why the INSERT list
--     is derived rather than typed: get UPDATE wrong and a settings save 403s;
--     get INSERT wrong and nobody can finish signing up.
--   * The service role. `revoke … from authenticated` says nothing about
--     `service_role`, which is what the Lemon Squeezy webhook and the reminder
--     cron sign with. They keep writing `plan` exactly as before.
--   * `anon`. Unauthenticated PostgREST calls arrive as `anon`, which has no
--     `auth.uid()` and so matches no owner policy on this table. Left alone
--     here rather than widened into: this file is about the role the app
--     actually hands to the browser.

begin;

-- Table-level first, then the columns back. Column privileges are additive and
-- a table-level grant outranks any of them, so the revoke is what makes the
-- grant mean anything. Both are idempotent: revoking a privilege that is not
-- held and granting one that is are each a no-op.
revoke update on profiles from authenticated;

grant update (
  -- The profile a student edits, on /settings and /profile.
  username,
  avatar_url,
  language,
  reminders_enabled,
  -- Where they came from, recorded by their own browser at sign-up and at
  -- /claim. See lib/attribution.ts and db/profile-attribution.sql.
  signup_utm_source,
  signup_utm_medium,
  signup_utm_campaign,
  signup_utm_content,
  signup_utm_term,
  signup_fbclid,
  signup_landing_path,
  signup_first_seen
) on profiles to authenticated;

-- And the same again for INSERT, which is the other half of the same hole.
--
-- The list is the UPDATE list plus `user_id`, and the difference is not an
-- oversight. On an UPDATE, `user_id` is the *filter* — `.eq("user_id", …)` —
-- and granting it would let a student retarget their row at somebody else's
-- account. On an INSERT it is a *value*, and the row cannot exist without it:
-- `updateOrInsert` sends `{ ...match, ...fields }` (lib/upsert.ts:108) where
-- `match` is `{ user_id }`. Leave it out and every new account's first save
-- fails, which is the whole of onboarding.
--
-- What a student may put on the row they create is therefore exactly what they
-- may later change about it, plus the fact that it is theirs. `plan` and the
-- three Lemon Squeezy columns are absent from both lists, so the row is born
-- on the free plan and only the service role can move it.
revoke insert on profiles from authenticated;

grant insert (
  -- The row cannot exist without its owner. See above for why this is here and
  -- deliberately absent from the UPDATE grant.
  user_id,
  -- Everything below is the UPDATE list, unchanged.
  username,
  avatar_url,
  language,
  reminders_enabled,
  signup_utm_source,
  signup_utm_medium,
  signup_utm_campaign,
  signup_utm_content,
  signup_utm_term,
  signup_fbclid,
  signup_landing_path,
  signup_first_seen
) on profiles to authenticated;

commit;

-- Check afterwards. UPDATE should list exactly the twelve columns above and
-- must not contain `plan`, `plan_updated_at`, `plan_subscription_id`,
-- `customer_portal_url` or `user_id`:
--
--   select column_name, privilege_type
--   from information_schema.column_privileges
--   where table_name = 'profiles'
--     and grantee = 'authenticated'
--     and privilege_type in ('UPDATE', 'INSERT')
--   order by privilege_type, column_name;
--
-- And the negative, which is the one that actually proves it. Signed in as any
-- student, against their own row:
--
--   PATCH /rest/v1/profiles?user_id=eq.<their id>  {"plan": "max"}
--
-- must come back 403 with `42501` — "permission denied for column plan" —
-- rather than 204. Signed in as a student with no profile row yet, the other
-- verb must fail the same way:
--
--   POST /rest/v1/profiles  {"user_id": "<their id>", "plan": "max"}
--
-- and the same request without `plan` must still succeed, because that one is
-- onboarding. Run the INSERT half of this check on a throwaway account: the
-- success case leaves a real row behind.
