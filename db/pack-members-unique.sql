-- One membership row per person per pack, enforced by the database.
-- Safe to run more than once (idempotent). Reversible: drop the index.
--
-- The fourth table in the family db/one-row-per-key.sql covers, and the one it
-- missed. That file collapsed duplicates on exam_dates, study_sessions and
-- card_progress and called them "the three other tables that store one row per
-- key with nothing in the schema saying so". pack_members is a fourth, and
-- nothing in db/ has ever declared its key.
--
-- WHAT DEPENDS ON THIS ALREADY
--
-- app/api/invite/[token]/route.ts joins a pack by inserting here, and treats
-- Postgres error 23505 — the unique violation — as "they were already in, which
-- is a success from here". That is the right way to write it. It just never
-- fires: with no unique index, the second insert succeeds and adds a row. The
-- route has been carrying a recovery path for a constraint that did not exist.
--
-- Four read sites compensate by hand, each de-duplicating on the way out:
-- toMemberList in lib/pack-members.ts, the `alreadyMember` list-read in the
-- invite route, and the `[...new Set(...)]` in app/dashboard/page.tsx and
-- app/profile/page.tsx. That is why nothing is visibly broken today, and also
-- why this is worth doing: four places each remembering to work around a rule
-- the schema could state once is the shape of a bug waiting for a fifth reader.
--
-- The nearest thing to live harm is the roster. toMemberList keeps whichever
-- duplicate PostgREST returned first and there is no ORDER BY on that read, so
-- an owner looking at a shared pack sees a join date picked at random from the
-- duplicates. After this file there is only one row to pick.

begin;

-- 1. Collapse existing duplicates, keeping ONE row per (pack, member).
--
--    Keep the earliest join. created_at is what the owner's roster shows as
--    "joined", and the first row is the one that records when they actually
--    arrived; a later duplicate is a second click or a second tab, not a second
--    joining. A row with no date at all survives only if it is the only one —
--    `nulls last` puts it behind any row that can answer the question.
with ranked as (
  select ctid, row_number() over (
      partition by pack_id, user_id
      order by created_at asc nulls last, ctid
    ) as rn
  from pack_members
)
delete from pack_members m using ranked r where m.ctid = r.ctid and r.rn > 1;

-- 2. Make it impossible to get back into that state.
--    An index rather than a table constraint so the "if not exists" is honest
--    on a re-run; the 23505 the invite route catches is raised either way.
create unique index if not exists pack_members_pack_user_key
  on pack_members (pack_id, user_id);

commit;

-- Check afterwards — this should return no rows:
--
--   select pack_id, user_id, count(*) from pack_members
--     group by pack_id, user_id having count(*) > 1;
