# pack-offer-counted — the pack page's ProOffer counts upgrade_shown only when health has answered

## Problem (verified in source on main)
app/pack/[id]/page.tsx:217 `const clear = useOfferClear(true)`; :219-243 the IntersectionObserver effect calls `onSeen` whenever `clear` is true (deps `[onSeen, clear]`); onSeen -> `offerSeen` -> `useFunnelOnce("upgrade_shown", offerSeen, …)` at ~:3774. lib/use-ai-health.ts:331-334 `offerVerdict`: `clear` is true when the 2.5 s patience runs out or on a remembered answer; `counted` only on a settled one. Home (app/signed-in-home.tsx:885) and components/UpgradeNudge.tsx:170 already report on `counted`; `useOfferClear` (:356) has this one caller. Session 69 (d) 3 names it as dropped by the w59 planner.

## Who and cost
While the provider is down (production now) and health answers slower than 2.5 s, each free owner opening a pack with the panel in view writes an impression for an offer that is then withdrawn. At ~33 visitors a week a few false rows move the shown->checkout rate the price is judged by. No revenue by itself.

## Fix
In ProOffer take `const { clear, counted } = useOfferVerdict(true)`, keep drawing on `clear`, and gate the observer effect on `counted` (in the guard and the deps). The effect must re-run when `counted` turns true after the panel is already on screen (a fresh observer fires at once for an intersecting element: confirm in the harness). Delete `useOfferClear` from lib/use-ai-health.ts if no caller is left and fix its comment at :58.

## Owned files
app/pack/[id]/page.tsx, lib/use-ai-health.ts, tests/pack-offer-counted.test.ts (new). Existing pins that name `useOfferClear` must move with you: tests/ai-down-notice.test.ts (:451-492), tests/ai-health-last-known.test.ts (:518-523), tests/pack-grade-outage.test.ts (:129). Edit only those lines.

## Before / after (harness as w59's offers walk: local build, fake Supabase, free owner, /pack/<id> scrolled to the panel, /api/health/ai canned)
Before: health 503 at 3 s -> one upgrade_shown POST to /api/events at ~2.5 s, then the panel is withdrawn. After: 0 rows. Health ok at 3 s: exactly one row at ~3 s. Health ok at 200 ms: one row when the panel scrolls in. One health GET each. The panel is drawn at the same moment as before in every case.

## Tests that must fail on main
Source pin: the ProOffer block reads `useOfferVerdict(true)`, its observer effect's guard and deps contain `counted`, and the page has no `useOfferClear`. Mutation: swap `counted` back to `clear` in the guard, see red.

## Do not change
When the offer is drawn (owner's call, Session 68 (c)); the checkout-tap-inside-2.5-s case (leave it); the rootMargin and the no-IntersectionObserver fallback (still gated on `counted`); `offerVerdict`'s logic; components/CheckoutLink.tsx (another item owns it).

## Rules for every w60 implementer
- Work only in your worktree; never push. Iterate with `npx tsc --noEmit`, `npx eslint` on your files and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the whole gate.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and fails every non-local request before Chrome starts. Never call /api/generate or /api/try for real (intercept), never load a production page in a browser, no live Anthropic call, no mail/push/cron, no Lemon Squeezy/Meta/Vercel/DDL.
- Mutation-test your new tests: shasum the file, mutate, see red, restore byte for byte.
- Read `node_modules/next/dist/docs/` before using a Next API you have not just seen used in this repo. ESLint baseline is silence.
