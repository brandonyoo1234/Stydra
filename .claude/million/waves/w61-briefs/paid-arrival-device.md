# paid-arrival-device — the receipt's record reaches the tab the Buy button was pressed in

## Problem (verified on main 741cda6f)
- lib/paid-arrival.ts:60-66 `tabStore()` is sessionStorage; every function defaults
  its store to it (:83, :101, :110, :125, :147, :162).
- Outside an in-app browser every Buy anchor opens a new tab
  (components/NewTabLink.tsx:89 `target="_blank"`). The purchase and the receipt's
  button land in tab 2 on `/?upgraded=1`, where app/signed-in-home.tsx:243-246 writes
  the record into tab 2's sessionStorage only.
- Tab 1 (the /upgrade, /settings, /profile or pack page the press was made on) has no
  record: lib/paid-pending.ts:44 answers NOT_PENDING and its checkout links stay live.
  Its only cover is the plan poll, about 29 s (lib/plan-refresh.ts RETRY_DELAYS);
  lib/use-plan-refresh.ts:253-256 names a slower webhook as the open case.
- tests/paid-arrival.test.ts:171-180 pins the tab-only store, written before the
  record gated any Buy button.

## Who and cost
Every desktop and mobile-browser buyer whose webhook is slower than ~29 s and who
returns to the tab they bought from: a Free badge and working Buy links minutes after
being charged. Cost: a second subscription and a refund. Zero today (no payer); it is
the default desktop path for the first one.
Honest limit, keep it in your report: a buyer who never presses the receipt's button
leaves no record anywhere. That stays open.

## Fix
lib/paid-arrival.ts only. Make the DEFAULT store span the device for the same hour:
- a default store that writes the same scoped key to both sessionStorage and
  localStorage, reads whichever holds a standing record (prefer the one that says
  `late`, else the newer stamp), and removes from both. Either storage missing or
  throwing is skipped silently; both missing reads as no record, as now.
- Keep: the per-account scoped key (lib/user-scope.ts), the hour TTL counted from the
  arrival, the `late` flag, never-throws, and every function still taking an explicit
  store (the tests and tests/paid-pending-no-buy.test.ts pass their own, and some
  install only a global sessionStorage: those must pass untouched).
- Rewrite the file header's "sessionStorage ... this tab's" bullet to say what is true now.

## Owned files
lib/paid-arrival.ts, tests/paid-arrival.test.ts
(tests/user-scope.test.ts: only if a test there fails; its comment at :180-183 says
"Per tab" and may be corrected in place, the "PER_USER" value must stay.)

## Reproduce before / measure after
- tsx with two fake "tabs" (two sessionStorage fakes, one shared localStorage fake as
  globals): record in tab 2, read in tab 1. Before: no record. After: standing.
- Browser, local production build, faked Supabase, kill switch, two tabs of one
  profile: tab 1 /upgrade as a free account (2 checkout links); tab 2 loads
  `/?upgraded=1` with the row still free; reload tab 1 and count links. Before 2,
  after 0 with the sentence. Then flip the fake row to pro, let tab 2's home read it,
  reload tab 1: no sentence. (Without the sibling item's listener tab 1 needs a
  re-render; say which you measured.)

## Tests that must fail on main
In tests/paid-arrival.test.ts:
- reverse the pin at :171: with no store named, a second tab (fresh sessionStorage,
  same localStorage) reads the arrival as standing;
- forget from either tab clears it for both; recordWaitedOut from one is `late` in the other;
- another account's id reads nothing from either storage;
- localStorage that throws on access or on write: record still stands in the tab, nothing thrown;
- past the hour it reads as none from both.
- Mutations (shasum backup, restore byte-for-byte): drop the localStorage write; drop
  the localStorage remove in forget. Each must redden.

## Do not change
- components/CheckoutLink.tsx, lib/paid-pending.ts, app/signed-in-home.tsx (sibling
  item buy-press-reasks owns CheckoutLink and adds the `storage` listener).
- The key name, the stored format (`<ms>` or `<ms> late`), the TTL.
- lib/plan-refresh.ts's checkout mark stays tab-scoped; do not move it.
- Owner-visible change to state in your report: for up to an hour after a receipt,
  every tab of that account on that browser shows the pending sentence, and a new
  tab's home starts the long wait, until a read says paid.
