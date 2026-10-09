# reminder-truth — a student holding only the free sample is told "your cards are waiting" as if it were their own pack; a student who studied today is mailed about saving a streak they already saved

Never run the cron, never send. Everything is proven with the route and the pure functions against stubs.

## Problem A: sample-only accounts (verified in source)
app/api/cron/reminders/route.ts reads packs as "id, user_id, title, created_at" (:129) and treats any row as holding a pack (starters :150, holders :160-163). lib/reminder-queue.ts startersByUser (:452-472) picks a starter pack without looking at the title; lib/push-send.ts pushKindFor (:80-88) the same. isSamplePackTitle (lib/demo-packs/titles.ts) is imported by lib/own-pack-count.ts, lib/owns-pack.ts and the pack page only, none of the reminder files. Since w30 every signup can take the prewritten sample free, and 3 of 4 new packs in a 14-day window were samples: those accounts get "your pack / your cards" reminders about a deck they did not make, and never the no-pack nudge that asks for their own notes (the activation wall).

## Problem B: studied today (verified in source)
lib/push-send.ts:352 computes studiedToday for the push; the mail path does not have it. lib/reminders.ts templateSubject (:165-169) draws from the streak pool whenever hasStreak, so a student who studied this morning can get an evening mail about keeping the streak alive.

## Fix
A. One rule, "own pack = an owned row whose title is not a sample title in any of the ten locales, or a joined pack", computed once in the route (or a small helper in lib/reminder-queue.ts) and used for: who gets the no-pack nudge (sample-only counts as no pack, inside the existing no-pack cap and cadence, so no additional sends beyond what that cap already allows), startersByUser (skip sample titles), and push holdsPack. Due-card reminders for a sample-only student who really has due sample cards may still go, but must not say "your pack"; if the copy cannot be made true with existing strings, send the no-pack nudge instead and say so.
B. Pass studiedToday (same rule as push-send.ts:352, one definition shared) into the mail context: when true, subject and first line come from the plain pool, never the streak pool, and the due push drops streak wording. studiedToday false must render byte-identical to main (assert on fixtures).
Prefer no new strings. If one is unavoidable: ten locales, HANDOFF count.

## Owned files
app/api/cron/reminders/route.ts, lib/reminder-queue.ts, lib/push-send.ts, lib/reminders.ts, tests/reminder-queue.test.ts, tests/reminder-nopack*.test.ts, tests/reminder-activation*.test.ts, tests/reminder-email*.test.ts, tests/reminder-due*.test.ts, tests/push-send*.test.ts (ls tests/ for the exact names; new cases may go in tests/reminder-truth.test.ts). Read-only: lib/demo-packs/titles.ts, lib/own-pack-count.ts.

## Before / after (stubbed route run, the way the existing reminder tests drive it; print the planned sends, send nothing)
Fixture users: (1) sample only, never studied; (2) sample only with due sample cards; (3) own pack + sample; (4) own pack, streak 5, studied today; (5) own pack, streak 5, not studied today; each in en and ko with the localized sample title. Before: 1-2 are planned a "your pack" starter/due message; 4 gets a streak subject. After: 1 gets the no-pack nudge (subject to its cap), 2 gets nothing that says "your pack", 3 unchanged with the starter pointing at the own pack, 4 gets a plain subject and no streak line, 5 byte-identical to main. Total planned sends over the fixture set must not rise.

## Tests that must fail on main
The five fixtures above as assertions; all ten localized sample titles recognised; studiedToday false snapshot equals main. Mutants: drop the title filter in startersByUser -> red; pass studiedToday as false always -> red.
Run every tests/reminder*.test.ts and tests/push*.test.ts.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
