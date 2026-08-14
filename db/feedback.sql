-- The feedback box (/feedback).
-- Safe to run more than once (idempotent). Reversible: drop the policies.
--
-- Why this file exists: the table is already in the database but was never
-- written down here, so nothing in the repo says what shape it is or who is
-- allowed to write to it. That matters more here than anywhere else — this is
-- the only channel a student has when something else in the app breaks, and a
-- wrong policy fails silently from their side. Running this makes the write
-- path explicit and gives the table a definition to check against.
--
-- `create table if not exists` will NOT alter a table that already exists. If
-- yours is already there, treat the columns below as what the app writes and
-- compare them yourself.
create table if not exists feedback (
  id bigserial primary key,
  -- Null for a signed-out visitor.
  --
  -- `on delete set null` rather than a cascade: deleting an account should
  -- anonymise a bug report, not destroy it. The report is ours — it may be the
  -- only record of a bug several other people are also hitting — but the link
  -- to a person is theirs, so app/api/delete-account/route.ts keeps the row
  -- rather than deleting it.
  --
  -- This key clears exactly one column, which is not the same as anonymising
  -- the row: `email` below named the author just as well and outlived every
  -- account that gave one. The route blanks it explicitly now — see ANONYMISED
  -- in lib/account-delete.ts — while `user_id` is still there to find the rows
  -- by, which is why it runs before the account is deleted rather than after.
  --
  -- If your existing table has no such constraint, adding one is a separate
  -- job: it fails while any row points at a user who is already gone.
  user_id uuid references auth.users (id) on delete set null,
  -- Whatever address they gave, or the one on their account. Optional, and the
  -- only way to reply to a signed-out report.
  email text,
  -- 'idea' | 'bug' | 'love' | 'other'.
  type text not null,
  message text not null,
  created_at timestamptz not null default now()
);

create index if not exists feedback_created_idx on feedback (created_at desc);

alter table feedback enable row level security;

-- Insert-only, for anyone. A signed-out visitor who hits a bug on the landing
-- page has to be able to report it, and /feedback is a public page.
drop policy if exists "anyone can send feedback" on feedback;
create policy "anyone can send feedback"
  on feedback for insert
  to anon, authenticated
  with check (true);

-- Deliberately no select, update or delete policy. Nothing reads this table
-- through the publishable key — you read it in the Supabase dashboard, which
-- uses the service role and bypasses RLS. A select policy here would make one
-- person's bug report, which can quote anything they were working on, readable
-- by every visitor.
