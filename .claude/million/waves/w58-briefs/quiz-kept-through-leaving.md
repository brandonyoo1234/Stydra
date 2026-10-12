# quiz-kept-through-leaving — a quiz that arrives after the student stepped away is kept, and See plans appears when the plan read lands

Size M. Base: main 112a1b29. Dropped by the w57 planner for room, and
Session 67 (d) 4 names the plan half.

## Problem (verified on main, `app/quiz/[id]/page.tsx`)
1. :489 the start POST carries `signal: leaveSignal()`. A tap on any nav
   item during the 10-25 s wait aborts it. The route forwards `req.signal`
   (app/api/quiz/route.ts:159); an abort after the provider was reached is
   `mayHaveBilled` -> `voidRateLimit` (:182-184): the attempt stays on the
   burst and fair-use meters, tokens may be spent, nothing is delivered. The
   run is written only by the mounted effect (:457-465), so there is nothing
   to resume, though the Quiz tab now shows Resume for a stored run (w57).
2. :66-73 `planFor` races the plan read against `PLAN_READ_MS` (3 s) and
   resolves null; :501 awaits it once. `lib/quiz-failed-start.ts:69-72`
   offers plans only when `plan === "free"`, so a free account whose read
   took over 3 s sees a month-limit refusal with no See plans and no retry.
3. :655-658 a failed explain puts `errors.aiUnavailable` in the explanation
   slot with nothing saying it is on our side.

## Who and cost
A phone student who checks something else while the quiz is written comes
back to Start quiz and pays the wait and an attempt again. At the free month
limit, the one screen whose job is to offer the plans can be a dead end.

## Fix (this page only)
1. Send the start without the leave signal; keep a `mounted` ref. When the
   answer lands after the screen has gone, write it straight to storage with
   `saveQuizRun(userId, packId, { questions, answers: all null, current: 0,
   at: Date.now(), ... })` in the same shape the mounted effect writes (read
   lib/quiz-run-store.ts), replacing any kept run, and set no state. A real
   tab close still ends the socket and the route's void stands. Put the
   decision in a small pure function so it can be unit-tested. Capture
   `userId` and `packId` at the press, so a late answer cannot be written
   under another account or pack.
2. After the 3 s race is lost, let the late plan land:
   `void readPlan(...).then((p) => p && setPlan(p))` guarded by the mounted
   ref and by the failure still being the one on screen.
3. Explain slot: when `r.code` is an outage code, show the existing
   `errors.aiDownShort` line through the page's existing `useAiDown` (:175;
   widen its condition rather than adding a second health reader). If this
   third part fights an existing pin, leave it and say so.
No route change, no new dictionary key.

## Owned files
- app/quiz/[id]/page.tsx
- tests/quiz-kept-through-leaving.test.ts (new)
- tests/leave-signal.test.ts only if its scan ("every request a screen makes
  for itself stops when that screen goes", :148) has to learn this one
  exception; read :123-147 first, it already separates kinds of request

## Reproduce before / measure after
Harness, /api/quiz answered inside the page after 8 s (never by a server):
press Start, client-navigate to /dashboard at 2 s. Before: the request is
canceled, localStorage has no run, the Quiz tab row says Start quiz. After:
the request completes, the row says Resume and opens on question 1 with the
same questions, and exactly one POST was made. Staying on the page behaves
as before. With a `rate_month` reply and the profiles read delayed 5 s on a
free account: before no See plans ever; after it appears when the read
lands; a paid account still gets only Back to pack.

## Tests that must fail on main
The new file: the off-screen save as a pure function (saved when unmounted,
not saved for another user or pack, not saved for a failed reply); the start
fetch no longer carries `leaveSignal()`; the late plan read sets the plan.
Mutation: drop the save, the test fails; restore by shasum.

## Do not change
- app/api/quiz/route.ts, lib/quiz-failed-start.ts, lib/quiz-run-store.ts,
  lib/use-ai-health.ts, the dictionaries.
- w57's failed-start behaviour (Back to your results, no retry at the month
  limit) and the integrator's `readPlan` / `usePlanRefresh` / PLAN_AWARE
  wiring: run tests/quiz-failed-start*.test.ts, tests/pricing-truth*.test.ts,
  tests/explain-turn.test.ts, tests/status-announced.test.ts.
- Hard rules: fake Supabase, kill switch, no live model call.
