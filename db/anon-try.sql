-- Public "try it without an account" demo (/try → /api/try).
-- Safe to run more than once (idempotent). Reversible: drop the table.
--
-- Why this table exists: /api/try is the ONLY unauthenticated route that spends
-- Anthropic tokens, so it cannot rely on api_usage (which is keyed to a user's
-- JWT). Instead we count anonymous attempts per hashed IP and, crucially, a
-- GLOBAL daily ceiling so a scripted attacker can't drain the API budget.
--
-- IPs are stored as a salted SHA-256 hash, never in the clear.
create table if not exists anon_try_usage (
  id bigserial primary key,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

-- Per-IP window scan and the global daily-ceiling scan.
create index if not exists anon_try_usage_ip_idx
  on anon_try_usage (ip_hash, created_at);
create index if not exists anon_try_usage_created_idx
  on anon_try_usage (created_at);

-- RLS on with NO policies: the anon/publishable key can neither read nor write
-- this table. Only the service role (which bypasses RLS) touches it, from the
-- server. This is deliberate — the table is a spend guard, not user data.
alter table anon_try_usage enable row level security;
