# buy-press-reasks — a Buy link already on screen re-asks the paid record

## Problem (verified on main 741cda6f)
w60's paid-pending-no-buy replaces every Buy button with "Payment received" while
the arrival record stands. The signed-in anchor, the branch every screen that
knows its viewer draws, only asks at render:
- components/CheckoutLink.tsx:60-62 `noSubscription` is a no-op and :86-88
  `usePaidPending` is `useSyncExternalStore(noSubscription, ...)`. The comment at
  :80-83 assumes "every screen that draws a button mounts after the write". A page
  restored from the back/forward cache, or a tab left open, never re-renders.
- :326-330 `press` calls markUpgradeStarted / recordCheckout / rememberCheckoutOrigin
  and never `buyBlocked`; the href is in the markup (:350, :357). The other two
  branches do ask on the press (:281 `if (buyBlocked(user.id))`, :456 in the copy).
- lib/use-plan-refresh.ts listens to `pageshow` but calls onPlan only when the plan
  changed (:249), so a still-free row gives no re-render.
- :98 `lazy(() => import("@/components/PaidPendingLine")...)` has no catch and :307
  has Suspense only: a rejected chunk (tab older than a deploy, dropped connection)
  throws to the route's crash screen on every selling page, in the minutes after paying.
- components/NewTabLink.tsx:72 `onClick?: () => void` hides the event from the caller.

## Who and cost
A student who has just paid, webhook not landed, on a page drawn before the receipt
(Instagram's browser: Back through the receipt to a restored /upgrade). Cost: a second
live subscription on one account (lib/profile.ts ownsOrRaises lets it take over the
row), a refund, a doubled Purchase event. Nobody has paid yet; this is for the first one.

## Fix
components/CheckoutLink.tsx only, plus the NewTabLink type:
1. `press` takes the MouseEvent and starts with
   `if (buyBlocked(userId)) { e.preventDefault(); <re-render into the sentence>; return; }`
   before any mark or report. The re-render can be a one-line state bump; the
   render's own `paid !== NOT_PENDING` return then draws the sentence.
2. usePaidPending gets a real subscribe (the cookie snapshot keeps `noSubscription`):
   window `pageshow`, `focus`, `storage`; document `visibilitychange`. Middle-click
   and cmd-click fire no onClick, so the press check alone is not enough.
3. `.catch(() => ({ default: () => null }))` on the lazy import: a failed chunk draws
   nothing, which the comment at :94-96 already calls the safe half.
4. NewTabLink: `onClick?: (e: MouseEvent<HTMLAnchorElement>) => void`. Nothing else there.

## Owned files
components/CheckoutLink.tsx, components/NewTabLink.tsx, tests/paid-pending-no-buy.test.ts

## Reproduce before / measure after
- tsx: render CheckoutLink with a userId, then write the record into the fake
  sessionStorage, call the anchor's onClick with `{ preventDefault }`. Before: not
  called, marks and `initiate_checkout` fire. After: called, nothing marked or tracked.
- Browser, local production build, faked Supabase, kill switch: /upgrade as a free
  account (2 checkout links); write the record from the console; dispatch
  `new PageTransitionEvent("pageshow", { persisted: true })`. Before 2 links, after 0
  and the sentence. Repeat with a `storage` event. en 390x844 and one desktop width.
- Block the PaidPendingLine chunk in the harness with a record standing: /upgrade
  still draws, no Buy link, no error screen.

## Tests that must fail on main
In tests/paid-pending-no-buy.test.ts:
- executed: anchor onClick after a record is written calls preventDefault and tracks
  nothing (both the in-app `<a>` and the NewTabLink branch).
- executed or pinned: the pending snapshot's subscribe adds the four listeners and
  removes them on cleanup.
- the lazy expression carries the catch. Update the two source pins that quote the
  refusal line (:317) and the lazy expression (:341) to the new text; keep their intent.
- Mutations (shasum backup, byte-for-byte restore): delete the buyBlocked line in
  `press`; swap the subscribe back to `noSubscription`; remove the catch. Each must redden.

## Do not change
- lib/paid-arrival.ts and lib/paid-pending.ts (sibling item paid-arrival-device owns the
  store; your `storage` listener is what makes its record reach an open tab at once.
  Work with either default store).
- The server/first-client render: still the button (`serverPaidPending`), no hydration warning.
- The static imports of CheckoutLink (tests/first-load-budget.test.ts; /upgrade's
  budget). No new static import; keep PaidPendingLine lazy.
- The count of `checkoutUrl(` calls (3) and the copy/button branches' behaviour.
- No dictionary key. Never touch Lemon Squeezy; no real checkout.
