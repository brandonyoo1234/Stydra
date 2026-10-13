# paid-pending-no-buy — a student who has just paid must not be shown a live Buy button while the webhook is on its way

## Problem (auditor reproduced locally; planner verified the cause in source)
Arrive on /?upgraded=1 with profiles.plan still free: the home shows "Payment received — unlocking your plan…" and hides its offers (app/signed-in-home.tsx:235 `fromCheckout = arrived || paidArrivalStands(userId)`, line at :1070). But the record (lib/paid-arrival.ts, sessionStorage `stydra-paid-arrival`, per account, 1 h) is read by the home ONLY (grep paidArrivalStands: one caller). Tap the Upgrade tab: /upgrade draws working Lemon Squeezy links with the same user_id; /settings (:1146-1153), /profile (:709-716), the dashboard nudge, the pack page and the walls do too. Every buy button renders through components/CheckoutLink.tsx (`if (userId) { const href = checkoutUrl(…)` at :250; CopyCheckoutLink at :347/:398), which never consults the record. Auditor screenshots: scratchpad/shots/ret-pending-en-390.png, ret-pending-upgrade-en-390.png.

## Who and cost
Every first payer whose webhook is slower than a tap on another tab, and all of them while the webhook is failing/retrying. Charged, sees "Free" and Buy, pays again: a second live subscription on one account, then a refund or chargeback from the first customer.

## Fix
In CheckoutLink (signed-in branch) and CopyCheckoutLink: when `paidArrivalStands(userId)` is true, render the existing sentence `t("home.upgradePending")` (or `home.upgradeLate` when `paidArrivalWaitedOut`; both in all ten dictionaries) as inert text with role="status" instead of the anchor/copy button. Read the store after mount (useSyncExternalStore with a false server snapshot, or an effect) so the first render matches the server HTML. No href to lemonsqueezy may exist in the DOM in that state, and the signed-out button branch's lazy session path (:~225-240) must refuse the same way before `window.location.href = checkoutUrl(…)`.
Check two things and handle them inside your files:
- Surfaces that draw two CheckoutLinks side by side (Pro and Max) must not print the sentence twice in a broken row: one may render the sentence and the sibling null, or keep both short; look at /upgrade, /settings, /profile at 320 px.
- The record is forgotten only by the home (signed-in-home.tsx:301). CheckoutLink is only drawn for free accounts today (/upgrade:697 `plan === "free"`; paying accounts use the portal), so a stale record should not block a real sale; confirm by grep over the 11 call sites and say what you found. If the plan can flip to paid on another screen and a CheckoutLink is still drawn there, say so rather than editing those screens.

## Owned files
components/CheckoutLink.tsx, tests/paid-pending-no-buy.test.ts (new), and app/upgrade/page.tsx ONLY if its two-button row needs a wrapper change. You may add cases to tests/paid-arrival.test.ts. Not lib/paid-arrival.ts's semantics, not app/signed-in-home.tsx, app/settings/page.tsx, app/profile/page.tsx, app/pack/[id]/page.tsx (other items own them).

## Before / after (local build, fake Supabase with a free profile row, canned locally-signed webhook to the LOCAL route only, headless Chrome)
Before: load /?upgraded=1, then in-app to /upgrade, /settings, /profile, /dashboard: `document.querySelectorAll('a[href*=lemonsqueezy]')` non-empty on each. After: empty on each, the pending sentence shown, 390x844 and 1280x720 in en and ko, 320x568 in de, scrollWidth == clientWidth; a free account with no record gets every Buy link exactly as on main (diff the hrefs); after the plan reads paid and the home forgets the record, nothing of this remains. No hydration warning on /upgrade.

## Tests that must fail on main
The module imports paidArrivalStands; with a stood arrival in a fake store the component's decision function (extract a pure `buyBlocked(userId, now, store)` or similar) is true, false for another account's record, false past the hour, false with none. Source pin that all three checkout paths (anchor, copy link, lazy-session redirect) sit behind it. Mutation: remove the check, red.

## Do not change
checkoutUrl and its meta, the press handler's marks (markUpgradeStarted, recordCheckout, rememberCheckoutOrigin), the webview same-tab branch, any dictionary, the webhook route.

## Rules for every w60 implementer
- Work only in your worktree; never push. Iterate with `npx tsc --noEmit`, `npx eslint` on your files and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the whole gate.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and fails every non-local request before Chrome starts. Never call /api/generate or /api/try for real (intercept), never load a production page in a browser, no live Anthropic call, no mail/push/cron, no Lemon Squeezy/Meta/Vercel/DDL.
- Mutation-test your new tests: shasum the file, mutate, see red, restore byte for byte.
- Read `node_modules/next/dist/docs/` before using a Next API you have not just seen used in this repo. ESLint baseline is silence.
