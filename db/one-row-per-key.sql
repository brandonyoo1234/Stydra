-- Hardening, not a fix. Safe to run more than once. Reversible: drop the indexes.
--
-- Companion to db/profiles-unique.sql, which is the urgent one — run that
-- first if you haven't. This file does the same thing for the two smaller
-- tables that also store "one row per key" with nothing in the schema saying
-- so: exam dates and study-session days.
--
-- The application code no longer creates duplicates on its own (lib/upsert.ts
-- updates first and only inserts when nothing matched), so the remaining
-- window is two tabs racing each other within the same instant. These indexes
-- are what close that last gap: they turn the losing insert into a unique
-- violation, which the code already knows how to recover from by applying its
-- fields to the row that won.
--
-- Why a duplicate matters at all: reads use .single(), and PostgREST answers
-- that with 406 / PGRST116 when MORE than one row matches, exactly as it does
-- when none do. So a second row makes the value read as missing — the exam
-- countdown and the study plan both disappear from a pack whose date was set.

begin;

-- ── exam_dates: one date per user per pack ────────────────────────────────
--
-- Tie-break note: this table has no "written at" column, so when two rows
-- exist there is no record of which the user set last. Keeping the later exam
-- date is a heuristic, chosen because moving an exam back is the common reason
-- to set one twice. Duplicates should be rare to non-existent; if the check at
-- the bottom finds any, it is worth looking at them before running this.
with ranked as (
  select ctid, row_number() over (
      partition by user_id, pack_id
      order by exam_date desc nulls last, ctid
    ) as rn
  from exam_dates
)
delete from exam_dates e using ranked r where e.ctid = r.ctid and r.rn > 1;

create unique index if not exists exam_dates_user_pack_key
  on exam_dates (user_id, pack_id);

-- ── study_sessions: one row per user per day ──────────────────────────────
--
-- No heuristic needed here: duplicate rows for the same day are identical, so
-- any survivor is the right one. streakFromDays already de-duplicates when it
-- walks, so this is about the table not growing a row per tab rather than
-- about a wrong streak.
with ranked as (
  select ctid, row_number() over (
      partition by user_id, studied_at
      order by ctid
    ) as rn
  from study_sessions
)
delete from study_sessions s using ranked r where s.ctid = r.ctid and r.rn > 1;

create unique index if not exists study_sessions_user_day_key
  on study_sessions (user_id, studied_at);

commit;

-- Check afterwards — both of these should return no rows:
--
--   select user_id, pack_id, count(*) from exam_dates
--     group by user_id, pack_id having count(*) > 1;
--   select user_id, studied_at, count(*) from study_sessions
--     group by user_id, studied_at having count(*) > 1;
