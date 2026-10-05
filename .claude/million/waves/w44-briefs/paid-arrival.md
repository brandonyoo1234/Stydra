# paid-arrival — "payment received" must survive a reload; no Free badge beside it

## Problem (verified in code)
- app/signed-in-home.tsx:222 `fromCheckout` is read once from window.location.search; :227-234 strips `?upgraded=1`
  on mount. So `pending` (:257, `checkoutPending(fromCheckout, plan)`) is true for that one mount only. A reload, or a
  client navigation away and back to `/`, remounts with fromCheckout=false: the Upgrade button, the plan banner, the
  locked rows' prices and `upgrade_shown` all return for an account whose receipt says it paid. The code's own comment
  (:251-256) calls that "a second subscription or a refund waiting to happen", yet en.ts:747 `upgradeLate` says
  "Still not unlocked? Reload this page, or email us:": the instruction that ends the protection.
- While pending, the desktop badge (:819-823) renders "Free": `isPlan(plan) && ...` has no `!pending`.
- If sessionStorage throws, markUpgradeStarted (lib/plan-refresh.ts:87-93) writes nothing, shouldStartSchedule never
  fires (lib/use-plan-refresh.ts:236), no read schedule runs, onExhausted never arrives: "can take a minute" stands forever.
- Session 48 (d)4 seam list; not landed in Sessions 49-53.

## Who / cost
A buyer whose webhook lands after the page and who reloads (as told) is shown Free and live buy buttons minutes after
paying: a double subscription, refund or chargeback on one of the first sales. Insurance, not a lift.

## Fix
- New pure module lib/paid-arrival.ts (storage and clock handed in): on a `?upgraded=1` arrival write a sessionStorage
  record `{at, uid}` (scopedKey per account; TTL = the mark's MARK_TTL_MS or the length of CHECKOUT_RETURN_DELAYS,
  whichever the code makes natural: say which); `recordStands(uid, now)`; cleared when a read says paid (where
  forgetCheckoutOrigin runs), for another uid, and at sign-out if there is a hook for it. Also record that the long
  wait already ran out, so a reload shows the late line with the email at once, not "a minute" again.
- app/signed-in-home.tsx: `fromCheckout = arrivedFromCheckout(search) || recordStands(uid)`: note userId may not be
  known in the initializer; do not flash prices before it is. A remount inside the window keeps `pending` (no prices,
  no upgrade_shown) and restarts the wait.
- Badge: `isPlan(plan) && !pending`.
- Storage throws: start the schedule from home directly for a fromCheckout arrival (a flag to the hook so it starts
  once without a mark), so the wait still ends in the late line.
- No dictionary change. No new copy.

## Owned files
app/signed-in-home.tsx, lib/paid-arrival.ts (new), lib/plan-refresh.ts, lib/use-plan-refresh.ts,
tests/paid-arrival.test.ts (new), tests/checkout-pending.test.ts, tests/paid-return.test.ts
(app/landing-page.tsx belongs to landing-nav-overflow; lib/paid-return-signed-out.ts: read only. usePlanRefresh is used on
many screens (w32, w38): every other caller's behaviour and request count must be unchanged; run
tests/plan-refresh*.test.ts and tests/checkout-*.test.ts.)

## Before / after (harness; never a real checkout, Lemon Squeezy untouched)
Fake answers profiles.plan="free". Load `/?upgraded=1` signed in at 1280 px. Before: the nav shows the "Free" pill
beside the pending line; reload -> `a[href="/upgrade"]` and the plan banner are drawn. After: no pill; reload ->
neither, the pending (or late) line stands. Flip the fake to plan="pro" -> "You're on Pro" and a further reload is an
ordinary paid home with the record gone. A different uid in the same tab: ordinary Free home. An ordinary visit with
no record: byte-identical requests to main.

## Tests that must fail on main
Unit: the record stands across a simulated reload for the same uid, not for another uid, not past the TTL, gone after a
paid read, tolerant of a throwing storage. Source pins: the badge's `!pending`; fromCheckout reads the record.
Mutants: drop `!pending`; drop the uid check; drop the TTL.

## Do not change
CHECKOUT_RETURN_DELAYS, the dictionary lines, the signed-out strip, checkout links, the webhook.

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
