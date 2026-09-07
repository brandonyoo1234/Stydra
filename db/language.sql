-- Per-user UI + content language preference.
-- Safe to run more than once (idempotent). Reversible: drop the column.
-- Values are locale codes from lib/i18n/config.ts.
--
-- SUPERSEDED IN PART by db/language-unset.sql, which drops the `not null` and
-- the `'en'` default below. Keep running this one first — it is what creates
-- the column — but the shape it creates is not the shape the app now wants: a
-- default of 'en' is indistinguishable from a student choosing English, and
-- both the reminder cron and the language provider read it as a choice. The
-- `if not exists` means re-running this file after that one changes nothing.
alter table profiles
  add column if not exists language text not null default 'en';
