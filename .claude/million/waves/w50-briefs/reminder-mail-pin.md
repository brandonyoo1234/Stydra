# reminder-mail-pin — pin the real reminder mail call (tests only, S)

## Problem (verified on main b99ccc1d)
- app/api/cron/reminders/route.ts:694 is the only real `sendReminderEmail({ ... examDays, studiedToday })`; the subject is built apart at :680 (`buildSubject({ ..., studiedToday })`).
- `studiedToday` is optional (lib/reminders.ts:55), so deleting it from :694 passes tsc. The auditor did exactly that: all tests/reminder-*.test.ts and tests/push-*.test.ts stayed fail 0.
- Why: tests/reminder-truth.test.ts:179 drives the route only with `?preview=1`, which `continue`s at route.ts:682-688 before the send; the source pin at :348-357 checks the push call carries `studiedToday` but for the cron only that `studiedTodayOn(` appears.
- Second survivor (Session 59 (d)4): route.ts:453 `studyDaysFor(admin, [...new Set([...due.keys(), ...dueRead.packUsers])])` can be narrowed back to `due.keys()` with the suite green.

## Who / cost
No student today. If the argument is lost, a student who studied this morning gets a mail whose subject says the streak is safe and whose body (lib/reminders.ts:171 streakAtStake) says do not break it. Reminder mail is the only return channel.

## Fix
tests/reminder-truth.test.ts only. Beside the push pin, on the comment-stripped cron source:
1. slice from `await sendReminderEmail(` to its closing `})` and assert `\bstudiedToday\b`;
2. the same for the `buildSubject(` call;
3. assert the `studyDaysFor(admin,` argument contains both `due.keys()` and `dueRead.packUsers`.
No route change.

## Owned files
- tests/reminder-truth.test.ts

## Reproduce before / measure after
Before: remove `, studiedToday` from :694 (shasum backup) -> `npx tsx --test tests/reminder-truth.test.ts` is fail 0. After: that mutation fails a new test by name; removing it from the buildSubject call fails; narrowing :453 to `due.keys()` fails; restore, shasum equal, git status shows only the test file.

## Tests that must fail on main
None fail on unmutated main (this is a guard); each of the three mutations above must fail after.

## Do not change
The route, lib/reminders.ts, lib/push-send.ts. tests/reminder-queue.test.ts and tests/reminder-nopack.test.ts belong to item gate-clock-tests. Keep the integrator repair a2b32638 (local-day "signed up today").

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
