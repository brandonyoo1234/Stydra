-- Per-user UI + content language preference.
-- Safe to run more than once (idempotent). Reversible: drop the column.
-- Values are locale codes from lib/i18n/config.ts (currently 'en', 'si').
alter table profiles
  add column if not exists language text not null default 'en';
