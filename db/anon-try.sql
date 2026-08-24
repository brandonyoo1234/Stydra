-- Public "try it without an account" demo (/try → /api/try).
-- Safe to run more than once (idempotent). Reversible: drop the table.
--
-- Why this table exists: /api/try is the ONLY unauthenticated route that spends
-- Anthropic tokens, so it cannot rely on api_usage (which is keyed to a user's
-- JWT). Instead we count anonymous attempts per hashed IP — ONE demo per IP,
-- ever — and, crucially, a GLOBAL daily ceiling so a scripted attacker can't
-- drain the API budget.
--
-- IPs are stored as a salted SHA-256 hash, never in the clear.
--
-- `claimed_by` is set once the visitor signs up: their first generation folds
-- the demo into api_usage so it counts toward the free plan's monthly quota
-- (see claimAnonPack in lib/anon-quota.ts), and this column is what makes that
-- fold happen exactly once. Deliberately NOT `references auth.users`: a
-- cascade would delete the row when the account goes (handing the IP a fresh
-- demo for the price of a delete), and `on delete set null` would free it to
-- be claimed by — and charged to — the next stranger who signs up behind the
-- same NAT. A claimed row stays claimed; once the account is deleted the uuid
-- left behind identifies nobody.
create table if not exists anon_try_usage (
  id bigserial primary key,
  ip_hash text not null,
  created_at timestamptz not null default now(),
  claimed_by uuid
);

-- Idempotent upgrade for a table created before the column existed.
alter table anon_try_usage add column if not exists claimed_by uuid;

-- Per-IP scan (the cap, and the unclaimed-row lookup at claim time), the
-- global daily-ceiling scan, and the already-claimed-by-this-user lookup that
-- runs ahead of every generation.
create index if not exists anon_try_usage_ip_idx
  on anon_try_usage (ip_hash, created_at);
create index if not exists anon_try_usage_created_idx
  on anon_try_usage (created_at);
create index if not exists anon_try_usage_claimed_by_idx
  on anon_try_usage (claimed_by);

-- RLS on with NO policies: the anon/publishable key can neither read nor write
-- this table. Only the service role (which bypasses RLS) touches it, from the
-- server. This is deliberate — the table is a spend guard, not user data.
alter table anon_try_usage enable row level security;
