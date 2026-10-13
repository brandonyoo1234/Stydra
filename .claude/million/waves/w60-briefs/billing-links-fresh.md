# billing-links-fresh — Manage billing and Switch to Max must carry the signed portal URL the moment the purchase is noticed (plus two small riders on the same files)

## Problem 1 (auditor reproduced locally; planner verified in source)
Home open in the pending state, webhook lands (it stores customer_portal_url), the poll flips the page to paid ~4 s later, but the billing links still resolve to https://app.lemonsqueezy.com/my-orders with the "enter the email you paid with" hint until a reload. Cause: lib/use-plan-refresh.ts `read()` (~:209-241) calls `readPlan(client, id)` (lib/profile.ts:427, selects "plan" only) and hands back the plan; app/signed-in-home.tsx:272, app/settings/page.tsx:156 and app/profile/page.tsx:83 pass `setPlan` only, while `portalUrl` is set once in each page's mount read (home ~:492, settings ~:262, profile ~:161). Screenshot: scratchpad/shots/ret-paid-en-390.png.
Cost: every new payer in the session they pay in, exactly when they look for a receipt or try "Switch to Max — prorated" (the only expansion path): a form that mails a sign-in link, useless to someone who paid with a different email.

## Fix 1
Have the hook's read select `plan, customer_portal_url` (a second reader beside readPlan in lib/profile.ts, or widen the hook's own read through `readProfile`; keep `readPlan`'s signature for its other callers) and pass the URL to an optional `options.onPortalUrl(url: string | null)` whenever a read succeeds with a non-empty URL. Wire `setPortalUrl` at the three call sites. A failed read or a null URL must never clear a URL the page already holds. Keep the callback in a ref like onPlan so the effect does not restart.

## Rider A — /settings, lapsed payer (planner verified app/settings/page.tsx ~:1140-1204)
The billing section draws Manage billing only in the paid branch; a payer whose plan ended (expired, unpaid, paused, refunded: lib/subscription.ts maps to free, the row keeps customer_portal_url) gets no route to the card-update page from /settings, while /profile:751-757 always shows one. In the free branch, when `portalUrl` is set, add one quiet line under the two Buy links: `<NewTabLink href={managePlanUrl(portalUrl)}>{t("settings.manageBilling")}</NewTabLink>` + BillingHint, as /profile does. Existing keys only; a never-paid account (no portal URL) sees nothing new. No "your plan has ended" sentence: that needs ten locales and was dropped.

## Rider B — pt /profile header at 360 (auditor measured on a build of main)
app/profile/page.tsx:446 `flex flex-wrap items-center justify-end gap-2 sm:gap-3` with the links at :447/:449 (`px-3 sm:px-4`): in pt at 360x740 the pair needs 274.3 px of ~272, so "Meus pacotes" wraps, the header is 144 px instead of 92 and everything sits 52 px lower. Take >= 3 px out below 640 px on this row only (`gap-1.5 sm:gap-3` or `px-2.5 sm:px-4`), keep the 44 px tap height and whitespace-nowrap, update the comment above it.

## Owned files
lib/use-plan-refresh.ts, lib/profile.ts (additive only), app/signed-in-home.tsx, app/settings/page.tsx, app/profile/page.tsx, tests/billing-links-fresh.test.ts (new), tests/profile-header-fits.test.ts. Existing plan-refresh tests (plan-refresh*.test.ts, checkout-plan-refresh.test.ts, narrow-reads.test.ts, read-profile.test.ts) may pin the select string or the call shape: move only those pins.

## Before / after (local build, fake Supabase, signed subscription_created with urls.customer_portal posted to the LOCAL route or the fake's row flipped)
Before: no reload after the paid banner -> manage and Switch-to-Max hrefs are /my-orders and the hint shows. After: they carry the stored URL and the hint is gone without a reload on home, /settings and /profile; each still makes one `auth/v1/user` read per hard load. Rider A: free row with a portal URL -> /settings has the link; free row without -> no link. Rider B: pt 360x740 header 92 px, both links at one y and 44 px tall, scrollWidth 360; de at 360 and si at 320 unchanged from w59's 15 rows; nothing overlaps the logo.

## Tests that must fail on main
The hook's read includes customer_portal_url and calls onPortalUrl with it (drive it with tests/plan-refresh-stub.ts); a null URL does not call it; the three pages pass setPortalUrl; settings' free branch renders managePlanUrl(portalUrl) behind `portalUrl`; the profile row's class. Mutate each, see red.

## Do not change
The mark/leftWith logic and the schedule in the hook, when onPlan fires, paid-arrival handling on the home, components/CheckoutLink.tsx (another item owns it and will replace Buy links with a pending sentence there), any dictionary, saveProfile rules (reads only here).

## Rules for every w60 implementer
- Work only in your worktree; never push. Iterate with `npx tsc --noEmit`, `npx eslint` on your files and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the whole gate.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and fails every non-local request before Chrome starts. Never call /api/generate or /api/try for real (intercept), never load a production page in a browser, no live Anthropic call, no mail/push/cron, no Lemon Squeezy/Meta/Vercel/DDL.
- Mutation-test your new tests: shasum the file, mutate, see red, restore byte for byte.
- Read `node_modules/next/dist/docs/` before using a Next API you have not just seen used in this repo. ESLint baseline is silence.
