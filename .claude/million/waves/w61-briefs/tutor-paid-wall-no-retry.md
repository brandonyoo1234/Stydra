# tutor-paid-wall-no-retry — a paid account at the fair-use wall gets no Try again that cannot work

## Problem (verified on main 741cda6f; a w60 regression, Session 70 (d) 4)
app/ai-tutor-chrome.tsx:535-543:
```
usePlanRefresh(userId, usage ? "free" : null, (next) => {
  if (!isPaid(next)) return;
  setUsage(null);
  if (!planWallCode(failCode)) return;
  const open = withWallLifted(messages); ...
```
- `usage` is null on every paid plan (:511-513), so a paid account hands the hook
  plan `null`. lib/use-plan-refresh.ts:249 `if (next === planRef.current) return false`
  then never matches, and every stale tab-return read (:285-286) calls the callback
  with "pro" or "max".
- For a payer a plan wall is `rate_month` or a `*_required` code (lib/tutor-turn.ts:70
  planWallCode). The callback marks the last wall retryable (withWallLifted, :171),
  Try again appears, the route refuses with the same code, a new non-retryable wall is
  appended (:724 sets failCode again), and the next tab return lifts that one too.
  Nothing bounds it.

## Who and cost
A Pro or Max subscriber at the month's fair-use ceiling, the heaviest user the product
has: on each return to the tab a button that cannot work, under a sentence saying the
month is spent. No payer today; one guard removes the regression.

## Fix
Lift the wall only when a count was on screen, which is the free plan: the callback
returns before `withWallLifted` unless `usage` (the closure's value before the set)
was non-null. Preferred shape: move the decision into lib/tutor-turn.ts as a pure
function, e.g. `liftsWall({ meterShown, code, turns })` returning the lifted turns or
the same array, and call it from the chrome, so it can be tested executed.
`setUsage(null)` still runs for any paid plan.

## Owned files
app/ai-tutor-chrome.tsx, lib/tutor-turn.ts, tests/tutor-wall-after-buy.test.ts

## Reproduce before / measure after
Local production build, faked Supabase, kill switch, /api/chat answered in the page
(never a live model call), en 390x844 and one desktop width:
1. Row pro; /api/chat answers 429 `rate_month`. Ask once; hide and show the tab past
   the staleness window (or move the clock and dispatch visibilitychange).
   Before: Try again appears under the wall and comes back after each refused press.
   After: no button, ever; count /api/chat calls stays at 1.
2. Control, the path w60 built and Session 70 (b) says was never walked without a
   reload: row free at 10/10, /api/chat answers `quota_chat`; flip the row to pro;
   return to the tab. Try again appears once, sends the same question with the
   history the first attempt had, and the wall is not in the kept thread after a reload.
3. Free, refused, plan stays free: no button.

## Tests that must fail on main
In tests/tutor-wall-after-buy.test.ts:
- executed: no meter shown + `rate_month` + a thread ending on a wall returns the
  same array (fails on main once the helper exists only if the guard is missing; write
  it against the helper and prove it by mutation);
- executed: meter shown + `quota_chat` returns the last turn retryable;
- source pin: the chrome's callback goes through the helper with the meter's value,
  and `withWallLifted(` is called nowhere else in the chrome (the existing pin at :253
  counts one call in the chrome: update the count to where the call now lives).
- Mutation (shasum backup, byte-for-byte restore): remove the meter guard; the new
  executed test must redden.

## Do not change
- `withoutWalls`, `withWallLifted`'s own behaviour, what saveTutor writes (one call).
- lib/use-plan-refresh.ts (shared by every screen).
- The free-to-paid path's copy and order; no dictionary key.
- Not in scope: restoring `failCode` across a reload; the first refusal's sentence
  staying above a retried answer when refused twice. Mention them, do not build them.
