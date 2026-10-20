# w65 · review-finish-offer — one Pro offer on the daily review's finish

## Problem (verified on main f6790d88)
components/ReviewSession.tsx (1254 lines) has no CheckoutLink, no /upgrade
link, no UpgradeNudge and no plan read anywhere (grep). Its finish
(~925-1060) draws streak → Keep studying → tiles → "Next review" (~1001) →
calendar link (~1012) → BrowserHint return (~1041) → PushAsk (~1043) → iOS
hint. app/review/page.tsx reads packs, card_progress and exam dates
(~215-245) and no plan. Every reminder (cron email, push) sends a returning
student to /review, so the one free student who came back for a second
session — the strongest buy signal this app gets, 1 in 7 per Session 74 (0) —
ends it on a screen with no price. The only other offers are the pack
summary's ProOffer (only when cards > PLAN_CARDS.free) and the home's
UpgradeNudge. No session/plan doc records a decision to keep /review
offer-free.

## Fix
- app/review/page.tsx: read the plan for a signed-in user alongside the
  existing reads (in the same `Promise.all`, through `readPlan` in
  lib/profile.ts — never a bare profiles query, never a write). A failed read
  (null) means no offer. Build the offer node there and pass it to
  ReviewSession through a new optional prop (e.g. `finishOffer?: ReactNode`);
  app/weak-spots/page.tsx passes nothing and is unchanged.
- The offer: drawn only when plan === "free", not while a purchase is pending
  (`checkoutPending`, as app/signed-in-home.tsx:291 uses it), and only on
  `clear` from `useOfferVerdict(when)` (lib/use-ai-health.ts:345). One short
  line + `CheckoutLink plan="pro" surface="review_finish"` + `YearlyAlt`
  (same props pattern as components/OnboardingPlans.tsx). Reuse existing keys
  where they are true here (pack.offer.cta / ctaFirst — check which
  OnboardingPlans/ProOffer uses for LAUNCH30); at most ONE new key for the
  line (its numbers from PLAN_CARDS in lib/plan.ts via {cards}, never typed: Pro is 25 cards a pack vs 10 free, plus the tutor with no monthly cap), added
  to all ten dictionaries, no em dash, placeholders matched.
- Count it once, only when on screen and `counted`: `upgrade_shown` with
  refusalCode "review_finish", through an IntersectionObserver with the same
  rootMargin ProOffer uses (app/pack/[id]/page.tsx:232-249, including the
  no-IntersectionObserver fallback). Never on mount off-screen.
- ReviewSession: render `finishOffer` only on a real finish: `ended` (not
  `pausedEarly`/paused), at least one rating landed (`landed.length > 0`),
  and placed **after** the PushAsk and iOS hint, so the date, calendar, way
  back and reminder ask stay exactly where they are. Not drawn in the
  caught-up/empty state.

## Owned files
- components/ReviewSession.tsx
- app/review/page.tsx
- one new key in lib/i18n/dictionaries/*.ts (all ten; shared by rule)
- tests/review-finish-offer.test.ts (new)

## Do not change
Prices, the free allowance, trial code (lib/plan.ts TRIAL_DAYS,
lib/subscription.ts LIVE), CheckoutLink/YearlyAlt/UpgradeNudge internals,
SessionNextSteps.tsx and lib/next-review.ts (other items own them), the
order of any return control on the finish. No extra `auth/v1/user` request:
use the userId the page already has.

## Tests that must fail on main (tests/review-finish-offer.test.ts)
Source-scan in the repo's style (tests/source-scan, strip-comments):
- app/review/page.tsx reads the plan via readPlan and passes `finishOffer`;
  the node is gated on plan === "free", not pending, and `clear`.
- The CheckoutLink carries surface "review_finish"; upgrade_shown uses
  refusalCode "review_finish" and is gated on visibility + `counted`.
- In ReviewSession the `finishOffer` render is after `<PushAsk` and the
  iosHint block, and inside a guard that excludes paused and no-landed.
- weak-spots passes no finishOffer.
Mutation-check: drop the free gate, the pause guard, the verdict gate, move
it above PushAsk — each must fail a test. shasum backup, restore exactly.

## Reproduce before / measure after
Harness per wave rules: stub PostgREST with a free profile and due
card_progress rows, /api/health/ai answered ok by the harness, every
non-local request failed, lemonsqueezy URLs dummy and cancelled. Walk /review
at 360x740, rate every card. Before: 0 checkout hrefs, 0 upgrade_shown.
After: 1 Get Pro href with checkout[custom][user_id] + yearly link,
upgrade_shown:review_finish once only after scrolling it into view. Pro
profile → nothing; health answering down → nothing; Exit mid-queue (paused
summary) → nothing; PushAsk's top is unchanged vs before. One auth/v1/user.

## Checks
tsc, eslint (silent), the new test plus tests/review-*.test.ts and
tests/i18n.test.ts; integrator runs build + suite.
