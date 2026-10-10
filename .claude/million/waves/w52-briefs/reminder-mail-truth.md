# reminder-mail-truth — a reply address on every mail, no "five minutes" over a big backlog, and one card spoken of as one

You are the only w52 owner of lib/reminders.ts and lib/push-send.ts. Four small changes.

## Problem (verified on main dd54b93a)
A. lib/reminders.ts:35 FROM is `Stydra <reminders@stydra.xyz>`; `postEmail`'s body (:647-662) has
   from, to, subject, html, text, headers and no `reply_to`. The audit's `dig +short MX stydra.xyz`
   returned nothing, so a reply to any of the three mails bounces. A monitored address exists:
   `SUPPORT_EMAIL` in lib/support.ts (env override with a fallback).
B. `templateSubject` (:189-193) picks from `SUBJECT_KEYS.plain = ["subjectDue", "subjectForget",
   "subjectReady"]` (:176-179) with no count gate; `subjectDue.other` (en.ts:2408) is "{count} cards
   are due — five minutes to lock them in". The app's own estimate is
   `dueMinutes = max(2, ceil(due/6))` (lib/home-hero-sub.ts:57): 340 due is 57 minutes.
C. lib/push-send.ts:169 sends `body: t("pushDueBody")` ("Five minutes now and they’re locked in.",
   en.ts:2468) under a counted title: at 1 due the push reads "One card is due — a minute to lock it
   in" over a plural five-minute body; at 340 it promises five minutes.
D. lib/reminders.ts:337 counts the label (cardDue / cardsDue) but :340 uses the uncounted `freshLine`
   (en.ts:2435 "Review them now while they’re still fresh..."): "1 card due today. Review them now".
Rendered evidence: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-mail/out/subjects.tsv, /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-mail/shots/sheet-a.png, /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-mail/evidence.mts.

## Who and cost
Every student we mail. A reply ("stop", "I can't log in", "cancel") bounces and the next press is
Spam; the students with the biggest backlog open a session the app labels an hour after a subject
that said five minutes; one due card is the common state the day after a first session.

## Fix
A. `reply_to: SUPPORT_EMAIL` in postEmail's JSON body, for all three mails.
B. Leave `subjectDue` out of the plain pool when `dueMinutes(ctx.due) > 5` (due > 30); import
   dueMinutes, no second constant. The streak and exam subjects are untouched.
C. Make `pushDueBody` counted like `subjectDue` (`one` / `other`, picked with `pickForm`), and above
   30 due use a time-free body: a new key (e.g. `pushDueBodyMany`) in all ten dictionaries.
D. Make `freshLine` counted (`one` / `other`) in emailHtml and emailText. Languages that do not mark
   number repeat the string.
Ten dictionaries change together (LOCALES: en es fr pt de hi zh ja ko si); follow how `subjectDue`'s
forms are typed and resolved, and how tests/i18n.test.ts treats counted keys.

## Owned files
lib/reminders.ts, lib/push-send.ts, tests/reminder-email.test.ts, tests/push-send.test.ts, the ten
lib/i18n/dictionaries/*.ts (reminder keys only)

## Tests that must fail on main (fetch is already stubbed in tests/reminder-email.test.ts ~:116-126)
- The POST body of sendReminderEmail, sendActivationEmail and sendNoPackEmail has
  `reply_to === SUPPORT_EMAIL` (compare to the import; never print the address).
- For due in [31, 340], 300 draws of the plain subject per locale never equal the rendered subjectDue;
  for due 30 it can still appear.
- emailHtml and emailText at due=1, streak=0, en do not match /\bthem\b|they’re/; at due=7 they do.
- The due push at due=1 has the singular body; at due=340 its body has no "five" / "5" in en.
Mutations (shasum backup, byte-for-byte restore): delete reply_to; drop the gate; use `.other` at 1.
Run tests/reminder*.test.ts, tests/push*.test.ts, tests/i18n.test.ts, tests/docs.test.ts; tsc 0.

## Do not change
FROM, the List-Unsubscribe headers, who is mailed and when (lib/reminder-queue.ts is another
item's), the cron route. Never send a mail or a push, never trigger the cron: stubs only. Do not
edit SESSIONS.md; report how many keys you added (1,674 today) for the integrator.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
