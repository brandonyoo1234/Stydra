# ai-spend-report — a read-only command that says what spent the AI credit

## Problem (verified on main)
- Token usage goes to console only (lib/ai-usage.ts:~111-123, `[usage] route=…`);
  Vercel keeps that about an hour.
- api_usage is a durable ledger of the calls that reached the provider: a
  refused call is refunded (row deleted, lib/rate-limit.ts:749) and a
  billed-but-undelivered one is kept as `<route>:void` (:787, `VOID_SUFFIX` :84).
  anon_try_usage holds the demo's rows the same way.
- scripts/ has only card-repair-eval.ts, indexnow.ts, landing-ink.ts. Nothing
  reads the ledger. Session 65: "Who sent those three chats is not known", and
  the balance is empty.

## Who and cost
The owner is about to top up without knowing whether a student, a script or the
shared local key emptied it. If it was an account, it empties the next top-up.

## Fix
1. lib/ai-spend.ts (new, pure, no I/O): an exported per-route cost table with a
   typical and an at-the-caps dollar figure per call (generate, extract, podcast,
   solve, deepdive, quiz, quiz-explain, study-plan, chat, grade; doc, youtube,
   handoff = $0; demo row = a generate-sized demo), each with a one-line comment
   on how it was derived from the route's MAX_* caps and model price (Haiku 4.5
   $1/$5, Sonnet 4.6 $3/$15 per MTok, 3.67 chars/token as lib/rate-limit.ts:~152).
   The auditor's arithmetic is in scratchpad/w56-credit/free-account-spend.test.ts;
   read it, do not import it. A `:void` row is priced as its route. Plus
   `summarise(rows, anonRows, { days })` -> per day and per route: calls, low/high
   dollars; top ten user ids by high estimate with first and last call time; any
   day whose rows stop abruptly, with its last hour by route.
2. scripts/ai-spend.ts + `"ai-spend": "tsx scripts/ai-spend.ts"` in package.json:
   paged read-only selects (user_id, route, created_at from api_usage; created_at
   from anon_try_usage) for the last N days (default 30, `--days`), through the
   service-role client, printed as plain text. It prints user ids, never emails,
   never an env value. It states what it cannot see: local experiments on the
   shared key write no row, so a gap against the Anthropic console is that.
3. .claude/million/OWNER-DO-THIS.md: one new section with the command and the
   equivalent SQL for the Supabase SQL editor (`select date_trunc('day',created_at) d,
   route, user_id, count(*) from api_usage where created_at > now() - interval
   '30 days' group by 1,2,3 order by 4 desc;`), and these owner steps: Anthropic
   console auto-reload and low-balance email; a separate workspace/key with its own
   spend limit for local work; Supabase confirm-email on, anonymous sign-ins off,
   sign-up rate limit, CAPTCHA. Add only; change no existing line.

## Owned files
- lib/ai-spend.ts (new)
- scripts/ai-spend.ts (new)
- package.json (the one script line; no dependency change, no lockfile change)
- tests/ai-spend.test.ts (new)
- .claude/million/OWNER-DO-THIS.md

## Must not change / must not do
- DO NOT RUN the script: .env.local is production. It is run by the owner only.
  Prove it with the pure summariser and, if you want an end-to-end, against your
  own fake PostgREST URL.
- No write of any kind: no insert/update/delete/upsert/rpc in either new file.
- lib/rate-limit.ts and lib/ai-budget.ts belong to item ai-day-budget; import
  `VOID_SUFFIX` if useful, edit nothing there.

## Tests that must fail on main (tests/ai-spend.test.ts; the files do not exist yet)
- fixed rows (40 quiz-explain + 3 generate:void for user A on one day, 2 chat for
  user B, 5 doc for user C): per-route counts; the void rows priced as generate;
  doc costs $0; A ranks first, C last; low <= high everywhere; the day totals add up.
- every RouteName in `LIMITS` has a table entry (so a new route cannot be unpriced).
- neither new file contains insert(/update(/delete(/upsert(/rpc( (the pattern
  tests/owned-writes.test.ts uses), and scripts/ai-spend.ts prints no `process.env` value.
Mutation: price a void at $0; the test fails. shasum backup, restore.
Run: tsc, `npx tsx --test tests/ai-spend.test.ts tests/docs.test.ts`, eslint (scripts/ and tests/ are in the sweep; baseline is silence).
