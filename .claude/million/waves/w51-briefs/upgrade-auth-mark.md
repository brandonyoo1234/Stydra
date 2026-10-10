# upgrade-auth-mark — /upgrade holds the payer line's room for the visitor who just signed in to pay

## Problem (read on main; Session 60 (d)4 names it open)
app/globals.css:924-925 gives `.payer-reserve` room only under `html[data-auth="in"]`. That
attribute is written once per document by the inline script in app/layout.tsx:303 and
re-written only by the home (app/landing-page.tsx:791, authAttrFor). /auth leaves by client
navigation (router.replace/push with the redirect, app/auth/page.tsx ~:491, :633, :687; /claim
likewise). So a visitor who opened /upgrade or /auth signed out keeps data-auth="out" after
signing in, lands on /upgrade with plan === null, the reserve is display:none, and when the
profile read answers the copy-link block appears and the refund line moves 403 -> 520
(shift ~0.057 at 390 px, as w50 measured before its fix).

## Who / cost
The buyer's exact path: signed-out /upgrade -> create an account -> /auth -> back to /upgrade
by router. Get Pro and the refund promise move under the thumb on the one page that takes money.

## Fix (app/upgrade/page.tsx)
A mount-only useLayoutEffect (useLayoutEffect is already imported, :4, :151) that does
`document.documentElement.setAttribute("data-auth", authAttrFor(null))` with authAttrFor from
lib/auth-hint.ts:135 (null re-asks the stored-session keys, the rule the home uses). A hard
load is a no-op; a stale "out" after sign-in becomes "in"; a stale "in" after sign-out becomes
"out". Wrap storage access so a throwing/partitioned store leaves the attribute alone. Check
authAttrFor(null) in a webview with a null store does not flip a correct "in" to "out".

## Owned files
app/upgrade/page.tsx, tests/upgrade-payer-reserve.test.ts

## Reproduce before / measure after
Local build, faked Supabase, plan read delayed 1.5 s: load /auth?redirect=%2Fupgrade signed
out, sign in through the fake, land on /upgrade by router. Before: refund paragraph top
403 -> 520, one layout-shift entry. After: 520 -> 520, no entry (en 390; ko 320: 539 -> 539).
Signed-out hard load: reserve display:none, button block at 240 as today. Signed-in hard load:
unchanged. No hydration warning.

## Tests that must fail on main
A pin in tests/upgrade-payer-reserve.test.ts that the page re-asks storage for data-auth in a
layout effect via authAttrFor. Mutation: remove the effect -> red.

## Do not change
The `!planFailed` gate (tests/upgrade-payer-reserve.test.ts:~107, a pinned trade-off),
app/layout.tsx's inline script, app/globals.css, lib/auth-hint.ts, prices or checkout links.

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
