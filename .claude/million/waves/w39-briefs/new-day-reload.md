# new-day-reload — home, dashboard and /review re-read when the day changes under an open tab (S)

## Problem (verified at bb11c0e)
The three return screens read once, from effects keyed only on a reload key:
app/review/page.tsx:93-221 (deps `[reloadKey]`), app/signed-in-home.tsx:376-544
(`[userId, reloadKey]`), app/dashboard/page.tsx:~583 (`[reloadKey, router]`).
None listens for visibilitychange/pageshow/focus (only lib/use-plan-refresh.ts:272-287
does, for the plan). So a tab or installed PWA left open overnight resumes on
yesterday: "Nothing is due" / "all caught up" / yesterday's date in the
greeting, with "+ New pack" as the bright button, while a reload would show
"12 cards ready". The due push makes it worse: its URL has no date
(lib/push-send.ts:168, lib/reminders.ts:276-296) and public/sw.js:273-274
`client.url === href` -> `client.focus()` focuses yesterday's tab without a
reload. Auditor reproduced all three on a local build with a faked clock
(21:00 -> 08:30 next day, then visibilitychange/pageshow/focus: 0 re-reads).
Who: the most engaged returners — PWA installs, kept desktop tabs, push tappers.
Cost: told nothing is due on day 2 -> no session -> streak breaks; the return
wall is the known wall.

## Fix
1. New lib/use-new-day.ts: pure `isNewDay(loadedKey, nowKey)` and a hook
   `useNewDay(onNewDay)` that records `localDateKey()` (lib/dates.ts) at mount;
   on visibilitychange (visible), pageshow and window focus compares it with
   `localDateKey()`; if changed, stores the new key and calls the latest
   `onNewDay` (keep it in a ref so the listener is not re-bound per render).
   Same-day events do nothing. Listener cleanup on unmount.
2. app/signed-in-home.tsx: `useNewDay(retry)` (retry at :550 keeps the screen
   while it re-reads).
3. app/dashboard/page.tsx: `useNewDay(() => setReloadKey((k) => k + 1))` — no
   skeleton flash; do not reset `packTotal` (that is Retry's job).
4. app/review/page.tsx: `useNewDay(retry)` so the empty state/summary becomes
   today's queue. Ratings are saved per card, so a re-deal loses nothing.

Do NOT change public/sw.js (focusing the tab now fires the check; navigating a
tab would reload a session in progress). Do NOT touch components/ReviewSession.tsx
or tests/review-keep-going.test.ts (another item owns them), nor any page the
shared-user sweep owns.

## Owned files
lib/use-new-day.ts (new), app/signed-in-home.tsx, app/dashboard/page.tsx,
app/review/page.tsx, tests/new-day-reload.test.ts (new).

## Tests (must fail on main)
tests/new-day-reload.test.ts: `isNewDay` unit cases (same day false, next day
true, a clock moved backwards across midnight true); drive the hook's handler
logic with a fake clock if it can be lifted without React; source pins that all
three screens call `useNewDay(` with a function that bumps their reload key /
retry, and that lib/use-new-day.ts listens to all three events.
Existing tests touching these screens (dashboard-*, home-*, review-load,
review-keep-going) must stay green unchanged.

## Reproduce / measure
Harness: local prod build on your fake Supabase, kill switch, stored session,
one 12-card pack all due tomorrow. `page.clock.install` at 21:00, load, then
`setSystemTime` 08:30 next day and dispatch visibilitychange, pageshow, focus.
Before: text unchanged, 0 packs/card_progress reads after resume on /review,
/?utm_source=pwa, /dashboard. After: >=1 re-read each; "12 cards ready for
review", "Daily Review · 12", "1 / 12". Same-day visibilitychange -> 0 re-reads,
and a session in progress on the same day is untouched. Full gate after.
