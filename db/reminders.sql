-- Retention reminders: per-user email opt-out + once-per-day send guard.
-- Safe to run more than once (idempotent). Reversible: drop the two columns.
alter table profiles
  add column if not exists reminders_enabled boolean not null default true,
  add column if not exists last_reminder_sent timestamptz;

-- Speeds up the daily "cards due today" scan the cron runs per user.
create index if not exists card_progress_user_due_idx
  on card_progress (user_id, next_review);
