# review-run-and-streak: the daily review counts a run of cards you knew, and its finish names the streak in days

## Problem (verified in source on ad9affb0)
- `StreakBadge` (components/study-fx/StreakBadge.tsx:18, props `{ run, live }`, label `quiz.inARow` = "{count} in a row") is rendered only at app/quiz/[id]/page.tsx:707. components/ReviewSession.tsx has none: measured, no badge after any rating across a 6-card /review session, while the quiz shows 2/3/4 in a row with the burst at 3, 5, 10. lib/study-fx.ts already has `correctRun`, RUN_MILESTONES, `isRunMilestone`, `showsRun`. Session 54's addendum names this gap.
- ReviewSession.tsx:680 finish line is `review.streakSafe` = "Your streak is safe. 🔥" with no number; the quiz finish says the count (quiz.streakSafe, after awaiting the day's write and reading the streak, app/quiz/[id]/page.tsx ~:466-498 and :870). The home shows "3 day streak" the same day, so the number exists and is not said where it was earned.
Who: everyone doing a daily review, the session reminders point at. The streak is the only return mechanic besides reminders (0 push subscribers of 107 accounts). Effect on return is unproven and unmeasurable now; the owner asked for a livelier loop.

## Fix
- lib/study-fx.ts: a pure `ratingRun(ratings)` = consecutive Got it / Easy ratings from the end of this session's ratings; Forgot or Hard resets to 0 (use the session's own rating names: read ReviewSession's `rate("hard" | "medium" | "easy")` and how Forgot is represented).
- StreakBadge: an optional label-key prop defaulting to `quiz.inARow` (the quiz page is not edited). New key `review.inARow` = "{count} in a row" in all ten dictionaries.
- ReviewSession: render the badge inside the card area's relative wrapper so it cannot cover Exit (:842), the progress header or the card text, and adds no layout shift; `live` only for a rating made now, not a restored session. Under reduced motion the count shows and sparks do not, as on the quiz.
- Finish: after the day's write has resolved (`dayRecorded`), read the streak the way the quiz does and show a counted line under a new key `review.streakDays` = "🔥 {count} day streak. Today is locked in." (no dash; translate into all ten). Read null or failed: keep today's `review.streakSafe`; day not saved: `review.dayNotSaved` as now. Null is never shown as zero. Reserve the line's height so nothing shifts when the read lands. The streak read must honour queued days (see `streakWithQueuedDays` in lib/rating-outbox.ts as the dashboard uses it) and add at most one request to the finish.
- Confirm the ten file names against LOCALES in lib/i18n/config.ts. Placeholders must match (`npm test` checks).

## Owned files
components/ReviewSession.tsx, components/study-fx/StreakBadge.tsx, lib/study-fx.ts, tests/study-fx.test.ts, tests/review-finish-streak.test.ts (new), the ten lib/i18n/dictionaries/*.ts (two new keys only)

## Measure (harness, 390x844 and 375x667; en, ko, si)
Got it x3 on /review: badge "3 in a row" with the burst; Forgot resets; badge rect intersects neither Exit, the progress bar nor the card text; zero layout-shift entries when it appears. Finish with the fake returning 3 consecutive study days: the 3-day sentence; study_sessions insert answered 500: the not-saved line, no number; streak read failing: the uncounted line; zero shift between first paint of the finish and the line resolving; no text outside its box at 320 px. Request count for a whole session: main vs branch.

## Tests that must fail on main
ratingRun unit cases (run, reset, empty); StreakBadge accepts the label key; source pins that ReviewSession renders the badge and the counted line only when the day was recorded and the read is a number; i18n parity for the two keys. Mutant: make Hard count toward the run; show the count when the day was not saved.

## Do not change
app/quiz/[id]/page.tsx, app/pack/[id]/page.tsx, app/review/page.tsx (other items own them), the rating/outbox/flush logic, Confetti, Keep going, the calendar and install offers on the finish, existing dictionary strings.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
