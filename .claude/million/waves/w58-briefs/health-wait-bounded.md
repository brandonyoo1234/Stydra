# health-wait-bounded — offers stop waiting 20 s on the health check, and /upgrade stops opening scrolled

Size M. Base: main 112a1b29.

## Problem (verified on main)
- `lib/use-ai-health.ts:41` `DEADLINE_MS = 20_000`. `useAiVerdict` (:193)
  starts null and hears only through `useEffect` -> `watchAiHealth`, so even
  an answer already in sessionStorage (kept 120 s, `AI_HEALTH_TTL_MS`, :86)
  arrives after first paint. `offerClear` (:219) is false while null, so the
  dashboard nudge (components/UpgradeNudge.tsx) and the pack page's Pro
  offers (`app/pack/[id]/page.tsx:215`) draw nothing until the route
  answers: up to 20 s on a slow or hung check, on a healthy day. Session 67
  (c) lists this as an owner call.
- `lib/hold-still.ts:66-79` `useHeldStill`: whenever `want` turns on it
  records `was` and scrolls by the line's height, including when the line is
  wanted on the hook's very first layout pass. With /upgrade's
  `useAiDown(true)` (app/upgrade/page.tsx:250-254) every load during an
  outage ends scrolled 66-134 px with the heading pushed off the top
  (Session 67 (c)).

## Who and cost
Once credit is back, the one card that asks a free student with packs to pay
depends on a public route that may take 20 s. During the outage every visit
to the pricing page moves under the visitor a beat after it paints.

## Fix
`lib/use-ai-health.ts`:
1. `lastKnown(now)`: the stored verdict read past the 120 s lifetime up to a
   longer staleness (about 6 h), for seeding only. Seed `useAiVerdict` from
   it in a `useLayoutEffect` (state still starts null, so hydration
   matches), then let `watchAiHealth` revalidate and overwrite. `aiHealth()`
   and its 120 s memo keep their meaning: a seed is never a reason to skip
   the request.
2. Give `useOfferClear` its own patience (about 2.5 s): past it an
   unanswered question counts as "unknown", which draws. A late "down" still
   takes the offer back. `useAiDown` is unchanged: it is true only for a
   heard or seeded "down".
`lib/hold-still.ts`: when `want` is already true on the hook's first layout
pass, set `on` without recording `was`, so nothing is scrolled; keep the
correction for a line that arrives after a paint, and for the line leaving.

## Owned files
- lib/use-ai-health.ts
- lib/hold-still.ts
- tests/ai-down-notice.test.ts
- tests/ai-health-last-known.test.ts (new)
- tests/motion-safe-scroll.test.ts and tests/user-scope.test.ts only if a
  pin on these two modules has to move (keep the storage key if you can)

## Reproduce before / measure after
Unit, fake timers: a fetcher that never resolves -> the offer verdict is
clear after the patience and not before; stored `{v:"down", at: now-10min}`
-> first verdict "down" with no fetch awaited, then replaced by the fetched
answer; stored "ok" -> clear at once; stored 7 h old -> ignored.
Harness (local build, fake Supabase, health intercepted in the page):
- /upgrade loaded twice in one tab, health 503: before, the second load ends
  at scrollY 66-134; after, `scrollY === 0` at first paint with
  `[data-ai-down]` present and the Get Pro button's top steady across frames.
- /upgrade, first ever load, health 503 arriving 1 s late: the correction
  still happens (cards stay under the thumb), as w57 shipped it.
- /dashboard, health held open 30 s: before no nudge for 20 s; after drawn
  at about 2.5 s. Health 503 after a stored "down": the nudge is never
  painted (MutationObserver sees 0 insertions).

## Tests that must fail on main
tests/ai-health-last-known.test.ts: the seed, its staleness bound, the
patience (clear after, not before; late "down" withdraws), and
`useHeldStill` not scrolling when wanted on first pass. Mutations: remove
the patience; record `was` on the first pass. Each must fail; restore by
shasum.

## Do not change
- app/upgrade/page.tsx, components/UpgradeNudge.tsx, app/pack/[id]/page.tsx,
  app/signed-in-home.tsx (other items own the last two and call
  `useOfferClear` / `useAiDown` with today's signatures: keep the exported
  names and argument shapes).
- tests/ai-down-screens.test.ts (owned by outage-screens-rest); keep it green.
- `behavior: "instant"` in hold-still (tests/motion-safe-scroll.test.ts).
- The health route and lib/ai-health.ts. No live Anthropic call.
- Hard rules as in the wave prompt: fake Supabase only, kill switch, no
  production browser.
