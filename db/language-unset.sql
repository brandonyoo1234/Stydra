-- Let "we were never told" stop looking like "they chose English".
-- Safe to run more than once (idempotent). Reversible in two lines, at the
-- bottom of this file — but read what reversing it costs first.
--
-- WHAT WAS WRONG
--
-- db/language.sql created `profiles.language` as `not null default 'en'`, and
-- for its first two months the only thing that ever wrote it was the language
-- picker in app/language-provider.tsx. A visitor who arrives from an advert on
-- `/try?lang=si`, reads every screen in Sinhala and signs up has no reason to
-- open a picker that is already showing them Sinhala — so the column held 'en',
-- put there by the default, on an account made entirely in another language.
--
-- Nothing could tell that apart from a student who opened the picker and chose
-- English, because there is nothing to tell them apart *with*: both are the
-- four characters `en` in a column that cannot be empty. So both got read as a
-- choice, and two things acted on it:
--
--  1. app/api/cron/reminders/route.ts sends every retention email in
--     `profiles.language`. An account made in Sinhala got English.
--  2. Worse, and the reason this is not only an email bug: the provider treats
--     the profile as the cross-device preference and adopts it when it differs
--     from the local one. So a signed-in Sinhala reader who had never touched
--     the picker watched the page flip to English a second after it loaded, on
--     every visit, because a column default was outranking the language they
--     had actually asked for.
--
-- app/onboarding/page.tsx now writes the language on the one row every new
-- account passes through, so accounts created from that deploy onwards say
-- something true. This file is for the ones made before it.
--
-- WHAT THIS DOES
--
-- Makes the column nullable and takes the default off, so an account we have
-- never been told about holds NULL and reads as exactly that. Then clears the
-- rows that cannot be anything but the default.
--
-- The clearing is scoped by date rather than applied to every 'en' row, and the
-- date is the deploy that made onboarding write the column (2026-09-07, commit
-- e9e13dc). Before it, an 'en' is either the default or a deliberate pick made
-- through the picker; after it, an 'en' is evidence. The boundary is a whole
-- day rather than the deploy's own hour because the hour is not written down
-- anywhere this file can check, and the two directions cost very different
-- things: leaving a masquerading 'en' in place is one account whose next signed
-- in page view fixes it, and clearing a real one is a preference destroyed.
--
-- The rows this does clear include the deliberate English picks made before
-- that date, and that is the trade being made knowingly. `en` is also the
-- fallback for a NULL, at every reader of this column, so clearing it changes
-- nothing for anyone whose browser is English; it costs one flip to the browser
-- language for the rarer reader who picked English from a non-English browser,
-- and the provider writes the column again the moment they load a page.

begin;

alter table profiles alter column language drop default;
alter table profiles alter column language drop not null;

update profiles
   set language = null
 where language = 'en'
   and created_at < date '2026-09-07';

comment on column profiles.language is
  'The locale this account reads in, as a code from LOCALES in '
  'lib/i18n/config.ts. NULL means nobody has told us — written at onboarding '
  'and by the language picker, and read by the reminder cron, which falls back '
  'to English. Deliberately nullable: a default of ''en'' here is '
  'indistinguishable from a choice, and was acted on as one. See '
  'db/language-unset.sql.';

commit;

-- Check afterwards. The first says how many accounts are now honest about not
-- having said; the second should be empty, because nothing before the deploy
-- can still be claiming English:
--
--   select language, count(*) from profiles group by 1 order by 2 desc;
--
--   select count(*) from profiles
--    where language = 'en' and created_at < date '2026-09-07';
--
-- REVERSING IT
--
--   update profiles set language = 'en' where language is null;
--   alter table profiles alter column language set default 'en';
--   alter table profiles alter column language set not null;
--
-- That restores the shape and not the information: every NULL becomes an 'en'
-- indistinguishable from a choice again, including the ones written as NULL
-- since. db/language.sql is left as it is and is still safe to re-run — `add
-- column if not exists` does not touch a column that is already there — but it
-- is no longer the description of this column, and says so.
