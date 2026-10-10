# activation-not-same-day — the one-ever activation mail waits for the day after the pack was made

## Problem (verified on main dd54b93a)
lib/reminder-queue.ts:518-530 `activationPack` returns the pack whenever its created day is inside
the window, with no floor:
`return studiedWithin([dayKey(pack.createdAt)], days, input.today) ? pack : null;`
Its sibling `noPackNudge` in the same file refuses the signup day
(`if (signedUp >= localDateKey(input.today)) return false;`) for the stated reason that mail the same
evening is the product interrupting its own onboarding. The audit's in-process run
(/private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-mail/evidence.mts): a pack created 2026-10-10T13:52Z with `today` 14:00Z returns the pack,
so a pack made 8 minutes before the 14:00 UTC cron is mailed. The send stamps `last_reminder_sent`,
and `if (!pack || lastSent) return null` means the activation mail is never sent again.

## Who and cost
14:00 UTC is 19:30 in Sri Lanka and 23:00 in Korea: the evening study window of the audiences the
locale work targets. A student who has just made a pack and is about to study it gets "your pack is
waiting", and the one send for the life of the account is spent on someone who did not need it.

## Fix
Give `activationPack` the floor its sibling has: return null when the pack's created day is today's
key or later (use the same day-key function for both sides that the window check uses, so "today"
means one thing in this function; say in the docblock which clock it is). A pack made today waits
for tomorrow's run; ACTIVATION_WITHIN_DAYS still covers it. Check that waiting a day cannot push a
pack out of the window (a one-day window would make the mail unreachable; pin that it is not).
Then read the cron's caller of activationPack: if anything else there assumes a same-day pack is
mailed (a count, a log line), report it; do not edit the cron route.

## Owned files
lib/reminder-queue.ts, tests/reminder-activation.test.ts

## Tests that must fail on main
- A pack created 8 minutes before `today` -> null (main: the pack).
- A pack created at 00:05 of today's key -> null.
Controls: the same pack with `today` one day later -> the pack; a pack older than the window ->
null; `lastSent` set -> null; a pack dated in the future -> null.
Existing fixtures in tests/reminder-activation.test.ts that rely on a same-day pack: move their dates
by a day rather than loosening the assertion.
Mutation (shasum backup, byte-for-byte restore): remove the floor -> the first two red.
Run tests/reminder*.test.ts; tsc 0; eslint silent.

## Do not change
`noPackNudge`, ACTIVATION_WITHIN_DAYS, the one-send-ever rule, lib/reminders.ts and the mail's
wording (another item's), the cron route and its schedule. Never trigger the cron or send a mail.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
