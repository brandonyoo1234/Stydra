# account-language: a failed profile read is never taken as "no profile", and a password sign-in applies the account's language

## Problem A (evidence, verified in code)
- app/language-provider.tsx:214-215 takes only `{ row }` from readProfile (lib/profile.ts:139-157
  returns `{ row: null, error }` on failure). `remote` is then undefined and the `!isLocale(remote)`
  branch at :244 `saveProfile`s this device's guess over the stored language (:258).
- app/onboarding/page.tsx:136-139 likewise drops `error`; a failed read falls through (:167-171)
  to setUserId + freeNameFor: the username form with a suggested name. Continue then writes
  {username, language} (replacing the handle) and fires track("complete_registration") (:306-307)
  on a device without the per-device mark. The comment at :131-133 accepted this as "one
  skippable screen"; the auditor showed it rewrites the username and language.
- Auditor repro (fake Supabase, one profiles GET stalled 16.5 s past the 15 s deadline, which is
  not retried; or 9+ 503s): /onboarding?next=%2Fdashboard showed "We picked a name for you";
  PATCH profiles {"language":"en"} over si with no press; /dashboard did the same.

## Problem B (evidence)
The provider's sync runs once, in the mount effect (`[]` deps, :124-287), and returns at :201
when `authHint() === "out"`, i.e. every signed-out /auth visitor. app/auth/page.tsx:581-592 signs in
with signInWithPassword then `router.push` (client navigation), so the provider never re-reads.
Auditor: en-US browser, account language=si -> /dashboard and /upload stay English, /api/generate
body carried "language":"en" until a hard reload.

## Who / cost
A: any signed-in student whose first profile read times out (slow mobile data, every Google
sign-in passes /onboarding): silent permanent language overwrite (reminder mails follow
profiles.language), lost username, a duplicate complete_registration (Meta optimises on it).
B: every returning student signing in with a password on a device in another language: whole
session (and any pack generated, which spends quota) in the wrong language.

## Fix
- Provider: take `{ row, error }`; on `error`, return without writing (local choice stands).
- Onboarding: on `error`, do not fall through to the username step: retry the read (small
  `lookupAttempt` state / bounded retry) and/or show the existing retry panel; only a confirmed
  empty row (error null and no username) gets the form. Update the :131-133 comment.
- B without touching app/auth/page.tsx (another item owns it): factor the profile-language part
  of the mount effect into a function guarded the same way (asked / picked / followed), and run it
  once more when the auth hint flips from "out" (at mount) to "in" on a later navigation. The
  `HtmlLanguage` component (:427-440) already hears every navigation via usePathname and calls a
  context callback (`followLink`); add a sibling callback the same way. Do not add a global
  onAuthStateChange; a signed-out visitor must still never load the supabase chunk.

## Owned files
app/language-provider.tsx, app/onboarding/page.tsx, new tests/profile-read-error.test.ts,
new tests/account-language-on-sign-in.test.ts (tests/account-language.test.ts may be extended).

## Reproduce / measure (fake Supabase, kill switch, heavy steps under flock)
A: stall the first profiles GET 16.5 s (or 503 x10). Before: username form + PATCH {language:'en'}.
After: zero profiles writes, onboarding reaches /dashboard in Sinhala once the read answers, no
complete_registration POST. Control (no stall) unchanged.
B: en-US Chrome, empty storage, profiles.language='si'; log in on /auth; sample <html lang> and the
/dashboard h1 at 1.5/3/6 s. Before en/en/en. After si by ~1.5 s; /api/generate (intercepted) body
"language":"si". A language picked on /auth before login and a ?lang= link still win; a signed-out
visit to / downloads no supabase chunk; one auth/v1/user per hard load stays true.

## Tests that must fail on main
Provider: an erroring readProfile leads to no saveProfile. Onboarding: an erroring read never
reaches setUserId/freeNameFor. Sign-in: the out->in flip triggers exactly one sync. Mutants:
removing either error check, or the flip trigger, fails a test (shasum backup, restore exactly).

## Must not change
languageForEmptyProfile, saveProfile usage rules (AGENTS.md "Profiles"), the `asked`/`picked`/
`followed` precedence, app/auth/page.tsx, lib/auth-hint.ts behaviour.
