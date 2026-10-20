# w64 / onboarding-plans-step — a one-time full-screen plans step after a new account saves its name, with a small "Continue with Free" at the bottom

Owner's own request this session ("a large pop up screen when you make the account listing the paid plans,
then a small button on the bottom that allows you to just stay free"). No price, quota, limit or trial change.

## Problem (verified on main 56336719)
- app/onboarding/page.tsx:352-356, the end of runSaveUsername: `if (next) { router.replace(next); return; } setStep(2);`
  goes straight from the username save to the pack or to step 2. No price or plan appears anywhere on onboarding
  (grep for upgrade/CheckoutLink/plan in that file finds nothing about plans).
- The offers that exist fire past the point where students stop. The home's Upgrade waits for packsCount > 0
  (app/signed-in-home.tsx ~912), /upload hides its offer on the first free pack (app/upload/page.tsx ~1009
  `!firstFreePack`), the pack page counts its offer only once it scrolls into view, and PLAN_PACK_QUOTA.free = 3
  (lib/plan.ts:173) while 33 of 51 account-months stop at 1 pack.
- Prod: upgrade_shown reached 13 people in 30 days, initiate_checkout 2, purchase 0. About 12 signups a month.
  The signed-in-home comment (~902-905) records 4 of September's 13 signups opening /upgrade within a minute of signing up.
  Who hits it: every new account. What it costs: most never see a price on a screen built to show one.

## Fix
1. New `components/OnboardingPlans.tsx` (client), loaded with next/dynamic from onboarding only once step === "plans".
   It is a full-screen panel: a heading and one sub line (new keys), three compact cards, Free (current) / Pro (recommended) / Max.
   - Feature lines come from the existing `pricing.freeF*`, `pricing.proF*`, `pricing.maxF*` keys. Use a short subset, e.g. 3 per card.
     `pricing.freeFirstPack` (with {cards} = PLAN_CARDS.pro) goes under Free, so staying free never reads as a loss.
   - Prices come from lib/launch-price (launchPriceLabel/priceLabel, firstPaymentOf as /upgrade does). Never type a figure.
   - Buy buttons: `CheckoutLink` for Pro and Max with the uid and email onboarding already holds, `surface="onboarding_plans"`,
     and `YearlyAlt` when YEARLY_AVAILABLE, opening on the billing /upgrade opens on (lib/checkout.ts openingBilling).
     Add `CheckoutTrust` under them. Hide the buy buttons (not the cards or Continue) when useAiDown / the offer verdict
     says so, the same way the home does.
   - At the bottom is a small but plainly labelled text button, "Continue with Free" (new key onboarding.plansStayFree).
     It needs a 44px tap target and must be fully on screen at 360x740 in en and in the longest locale. It calls onContinue.
   - Fire `useFunnelOnce('upgrade_shown', shown, { userId, email, refusalCode: 'onboarding_plans' })` once.
2. app/onboarding/page.tsx: hold `next` in a ref or state. Replace the tail at 352-356 with `setStep("plans")`.
   onContinue does exactly what the old tail did: `next ? router.replace(next) : setStep(2)`. Widen the step state type
   (line 77, `useState(1)`) to `1 | "plans" | 2`, or keep it numeric with a named constant. Do not change the
   named-account route (lines ~165-192). It already never reaches the save, so the step shows once per account
   without new storage. Skip the step (continue straight on) if the plan read says the account is already not free (comp/paid).
3. New keys in all ten dictionaries: onboarding.plansHeading, onboarding.plansSub, onboarding.plansStayFree
   (use "Continue with Free" in en). Add more only if needed, and write real translations, not English copies.
4. tests/onboarding-plans.test.ts (new). It must fail on main: (a) the save tail in onboarding/page.tsx goes to the plans step
   and not straight to router.replace(next)/setStep(2); (b) Continue restores both outcomes (next and step 2);
   (c) every CheckoutLink in OnboardingPlans.tsx receives userId; (d) the panel source contains no price figure
   (no /\$\d|\d+\.\d\d/) and the existing price-truth/pricing-truth scans include the new file;
   (e) the upgrade_shown refusal code is 'onboarding_plans'. Source-reading tests are fine, following existing patterns.

## Owned files
components/OnboardingPlans.tsx (new), app/onboarding/page.tsx, tests/onboarding-plans.test.ts (new), the ten
lib/i18n/dictionaries/*.ts (keys only). If a price-truth scan has a file list, add the new file there and nothing more.

## Reproduce before / measure after (harness per the wave's hard rules: fake Supabase, kill switch, intercept /api/generate and /api/try)
Before: sign up by email, save the name, and the next screen is step 2 with 0 lemonsqueezy hrefs.
After: the plans panel shows ≥2 checkout hrefs on stydra.lemonsqueezy.com, each with checkout[custom][user_id]=<uid>
(target '' in a TikTok/Instagram UA, _blank in Chrome), and there is exactly one upgrade_shown POST with refusal_code onboarding_plans.
Continue with Free lands on step 2, or on /pack/<id> via ?next= (the /claim path). A named account reloading /onboarding never sees it.
360x740 en + si: no horizontal scroll, and Continue is on screen without scrolling (or with the panel scrolling and Continue reachable).
Pressing Get Pro fires initiate_checkout (intercepted, never followed). Run tsc, the single test file, and tests/i18n*.

## Do not change
lib/plan.ts, lib/subscription.ts, lib/checkout.ts, components/CheckoutLink.tsx, any price, quota, trial or TRIAL_DAYS,
the complete_registration block above line 352, app/upgrade/*, or /upgrade's first-load budget (it does not cover /onboarding).
