# checkout-return-origin — after paying, one link back to what the buyer was buying

Size M. Stage: post-purchase, first minute as Pro (inside the 14-day refund window).

## Problem (verified in code; no harness run yet)
- components/CheckoutLink.tsx: inside an in-app browser the buy link navigates in THIS tab (`if (inApp)` branch, ~:275; markUpgradeStarted at
  :226/:255); elsewhere it opens a new tab. Lemon Squeezy's confirmation button brings the buyer to `/?upgraded=1` (lib/plan-refresh.ts:273-289).
- app/signed-in-home.tsx:868-873: on that arrival, once the plan reads paid, one line `home.upgradedToPro`/`upgradedToMax` and no link to anything.
- Nothing records where the press came from: markUpgradeStarted stores a timestamp (lib/plan-refresh.ts:87-93); UPGRADE_FROM_KEY
  (lib/use-plan-refresh.ts:36) stores the old plan. The home's own comment (:840-845) says three quarters of paid traffic is in Instagram's browser.
Who/cost: every in-app buyer from /solve's wall, the tutor meter, /upload's quota box (whose notes w34 keeps), the podcast/Max wall, a pack's ProOffer
lands on a generic home and must find the feature again. A desktop buyer still has the original tab (usePlanRefresh unlocks it) — mostly the in-app case.

## Fix
1. New lib/checkout-origin.ts (pure + storage wrappers, never throw): `rememberCheckoutOrigin(path, now)` and `takeCheckoutOrigin(now)`.
   Store in localStorage (NOT sessionStorage: the confirmation button may open a new tab, which has an empty sessionStorage) under e.g.
   "stydra-checkout-origin" as `${now} ${path}`, TTL ~2 h. Accept only a same-origin relative path via lib/safe-path's existing validator;
   reject "/", "/?..." home, /auth, /upgrade (there is nothing to resume there — decide and document), stale or malformed values.
2. components/CheckoutLink.tsx: on every press path (anchor same-tab, new-tab, and `go()`), call rememberCheckoutOrigin(hereNow()) beside markUpgradeStarted.
3. app/signed-in-home.tsx: only when `fromCheckout && isPlan(plan) && planRank(plan) > planRank("free")` (the line at :868), read the origin once;
   if present, draw a btn-glow 44px Link under the line, `home.backToWhereYouWere` ("Pick up where you left off"), to that path, and clear the record
   (on read is fine; a reload then shows just the line). Nothing while pending, on Free, or with no record.
4. New key in en.ts and the nine other dictionaries.

## Owned files
lib/checkout-origin.ts (new), components/CheckoutLink.tsx, app/signed-in-home.tsx, tests/checkout-origin.test.ts (new), the ten dictionaries (shared).
Not lib/plan-refresh.ts or lib/use-plan-refresh.ts (no change needed there).

## Tests (must fail on main)
Unit: remember/take round trip; rejects off-origin ("//evil", "https://x"), "/", stale (> TTL), garbage; take clears it. Source pins: CheckoutLink calls
rememberCheckoutOrigin on each press branch; the home draws the link only inside the paid-from-checkout condition. Existing checkout-plan-refresh and
plan-refresh-surfaces tests stay green.

## Reproduce / measure
Local prod build, fake Supabase, kill switch (never Lemon Squeezy: intercept and abort the LS URL). In an IG UA, free user at 5/5 solves on /solve,
press the wall's Pro button (abort the navigation to LS), then load `/?upgraded=1` with the fake profile now `pro`: after = a link to /solve under
"You're on Pro"; before = none. No link while the profile is still free (pending), and none on a plain `/`.
Mutant (shasum backup/restore): skip the write in CheckoutLink -> test fails.

## Do not change
The checkout URL, funnel events, markUpgradeStarted semantics, the pending/paid strip wording, the plan-refresh poll.
Four AGENTS.md checks; heavy steps behind the flock.
