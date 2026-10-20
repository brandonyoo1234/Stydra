# upgrade-nav-and-first-paint-buy — /upgrade: no 8 px nav jump on touch, a stranger's buy links in the server HTML, the twin comment

Two commits, in this order. (a) is required; (b) ships only if every guard below holds — otherwise drop it and say why.

## (a) Reserve the nav's 44 px on touch + correct the `twin` comment (verified)
`app/upgrade/page.tsx:735` nav `items-center ... py-4`; the only server-rendered child is the brand Link whose inner box is
`h-[36px]` (:736-741). "My packs" (:751-755) and the signed-out Sign in / Sign up pair (:770-779) are `btn-ghost`, which
app/globals.css:517-524 floors at min-height 44px under `(pointer: coarse)`, and they appear only after the effect (:170+)
settles signedOut/userId. So on every phone the nav grows 36 -> 44 after hydration and #main moves 8 px (68 -> 76 at 360;
68 -> 83.6 at 320 en where "Sign up free" wraps). Fix: add `pointer-coarse:min-h-11` (Tailwind 4.3.0 is installed) to the
brand Link. Fine pointers unchanged (34.8 px buttons < 36).
Comment above `twin` (:311-319) says the session read lands "always after the store has answered" without saying why:
rewrite it to say the billing store is read during render (useSyncExternalStore) and the session in an effect's async
callback, so hook order guarantees it. Comment only.
Also (test-only, Session 72 (d) 4): tests/nav-logo-first-paint.test.ts asserts style keys one by one, so a `display:none`
mutant on components/NavLogo.tsx survives. Parse the style attribute and assert the exact key list
[width,height,background-image,background-size,background-position,background-repeat,print-color-adjust] per size.
Do NOT edit components/NavLogo.tsx.

## (b) Signed-out buy links pressable at first paint
Today every prerendered byte draws `skeleton` (:472-477, non-interactive) for Pro (:690-691) and Max (:708), and `buy()`'s
signup Link (:392-404) only after hydration; implementer-measured Get Pro at ~4.5-5.2 s median throttled cold (Session 72
(a)) against FCP ~0.6-1.0 s. app/layout.tsx:311 stamps `html[data-auth]` "out"/"in" before first paint (try/catch: attribute
absent when storage throws); app/share/[share_id]/first-paint.ts:24 and app/invite/[token]/InviteView.tsx:453-458 already
use the `[html[data-auth=in]_&]:hidden` guess pattern.
Fix: on the unread pass (`!signedOut && plan === null && !planFailed`) draw both the skeleton and the signup Link per paid
card (keeping the twin's yearly/monthly `data-billing-view` copies, and the href's `billing` matching each view). Link gets
`[html[data-auth=in]_&]:hidden [html:not([data-auth])_&]:hidden [html[data-auth-pending]_&]:hidden`; skeleton gets the
inverse so exactly one shows. An inline pre-paint script (extend app/upgrade/billing-prepaint.ts, but it must run even
when YEARLY_AVAILABLE is false) sets `data-auth-pending` when the address carries a sign-in (same rule as
lib/auth-hint.ts addressCarriesSignIn; interpolate, don't duplicate). Same treatment for the nav's Sign in / Sign up pair.
Once the effect settles, the existing branches take over unchanged. CheckoutLink path untouched; a pre-hydration press
navigates to signup without checkout_intent (accepted). No hydration mismatch warnings.

## Owned files
app/upgrade/page.tsx, app/upgrade/billing-prepaint.ts, tests/nav-logo-first-paint.test.ts, tests/upgrade-stranger-no-sdk.test.ts
(+ a new test file). Run all tests/upgrade-*.test.ts, public-exits, nav-hit-area, public-phone-overflow, pricing-truth.

## Measure
Local build, fake Supabase, kill switch before Chrome starts, own --user-data-dir, touch emulation (pointer:coarse).
(a) 360x740 and 320x568, signed out and signed in free: layout-shift entries + #main top before/after hydration.
Before: a shift naming #main, 8 px at 360. After: none at 360 in en/de/es; desktop 1280 nav height unchanged.
(b) curl local /upgrade: signup hrefs in the cards (before 0). Throttled (CPU 4x, 560 ms/request) cold, signed out, 3 runs:
time to a visible Get Pro anchor, before ~4.5-5.2 s, after ~FCP. With a Pro token in storage, and separately with ?code= in
the address: a MutationObserver + getComputedStyle sampler from first paint never sees a signup link visible.
`?billing=monthly`: only the monthly link visible from first paint.

## Tests that must fail on main
(a) brand Link carries pointer-coarse:min-h-11; NavLogo exact-key pin kills the display:none mutant.
(b) server render of the unread pass contains the signup links with the in-hidden/no-attr-hidden/pending-hidden classes;
mutants: drop the in-hidden class; drop the pending check. Shasum-backup every mutated file, restore byte-for-byte.

## Do not change
known-stranger.ts, CheckoutLink, app/layout.tsx's auth script, the /upgrade first-load budget (232,700 gz, 653 B spare —
measure it), any copy or dictionary key.
