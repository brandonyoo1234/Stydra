-- Hardening, not a fix. Safe to run more than once. Reversible: drop the indexes.
--
-- Companion to db/profiles-unique.sql, which is the urgent one — run that
-- first if you haven't. This file does the same thing for the three other
-- tables that store "one row per key" with nothing in the schema saying so:
-- exam dates, study-session days, and card progress.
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
--
-- card_progress is read as a list rather than with .single(), so it fails the
-- other way: a duplicate is one card counted twice on the dashboard's "due"
-- badge and asked twice in the session that badge opens. lib/review-queue.ts
-- now de-duplicates on the way out, so this index is what stops the second row
-- being created rather than what stops it being seen.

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

-- ── card_progress: one row per user per card ──────────────────────────────
--
-- The table written on every single rating, and so the one with the widest
-- race window — the daily review draws from every pack, so a pack page and the
-- review can hold the same card open at once.
--
-- Tie-break note: keep the row that brings the card back soonest, and among
-- equal dates the one claiming the least progress. Showing a card a few days
-- early costs a few seconds; showing it late is the thing spaced repetition
-- exists to prevent, so the error is taken in the recoverable direction. A row
-- with no date at all only survives if it is the only one.
with ranked as (
  select ctid, row_number() over (
      partition by user_id, pack_id, card_index
      order by next_review asc nulls last, review_count asc nulls first, ctid
    ) as rn
  from card_progress
)
delete from card_progress c using ranked r where c.ctid = r.ctid and r.rn > 1;

create unique index if not exists card_progress_user_pack_card_key
  on card_progress (user_id, pack_id, card_index);

commit;

-- Check afterwards — both of these should return no rows:
--
--   select user_id, pack_id, count(*) from exam_dates
--     group by user_id, pack_id having count(*) > 1;
--   select user_id, studied_at, count(*) from study_sessions
--     group by user_id, studied_at having count(*) > 1;
--   select user_id, pack_id, card_index, count(*) from card_progress
--     group by user_id, pack_id, card_index having count(*) > 1;
