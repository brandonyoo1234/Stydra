### market#2 [sev 4, effort M, OWNER] No annual plan: monthly-only, while comparable apps take ~80% of buyers on annual

EVIDENCE: lib/checkout.ts:20-22 defines exactly two checkout URLs (pro, max), both monthly. lib/plan.ts:363-366 statePrice hardcodes '/ month'. rg for annual/yearly across app/lib/components finds no plan. Comps: Coconote 'around 80% of people subscribe to the annual tier' ($99→$129/yr vs $19.99/mo; Sub Club link). Quizlet $35.99/yr vs $7.99/mo (https://www.itechguides.com/how-to-get-quizlet-plus-for-free-as-a-student-legitimate-options-in-2026/). Knowt Ultra $149.99/yr vs $24.99/mo (https://knowt.com/plans). Photomath $69.99/yr vs $9.99/mo (https://www.myengineeringbuddy.com/blog/photomath-reviews-alternatives-pricing-offerings/). StudyFetch Premium $99.99/yr (https://dupple.com/reviews/study-fetch). Cal AI $29/yr (https://getlatka.com/blog/how-cal-ai-achieved-35-million-revenue-in-just-one-year). RevenueCat Education 2026: annual plans dominate category revenue, median yearly $44.99 (https://www.revenuecat.com/state-of-subscription-apps-2026-education). Fees: Lemon Squeezy charges 5% + 50¢, plus 1.5% international and 0.5% subscription (https://docs.lemonsqueezy.com/help/getting-started/fees). A non-US $7.99 monthly charge loses ~$1.06 (13%) each month; a $59.99 annual charge loses ~$4.70 (7.8%) once. Students also churn at summer break, and annual billing covers that gap.

SUGGESTED FIX: In Lemon Squeezy, add a yearly variant to the Pro product (e.g. $59.99/yr ≈ $5/mo) with 'Pro' in its variant name, so the webhook's planFromVariant maps it with no code change (lib/subscription.ts:45-49). Add a third CHECKOUT_BASE entry for it in lib/checkout.ts. On /upgrade and in the pack-page offer, show Pro annual (per-month equivalent) as the highlighted option next to Pro monthly.

### monetization#1 [sev 4, effort M, OWNER] No annual plan and no weekly or student price anchor

EVIDENCE: rg for annual|yearly|semester|weekly|student across app/lib/components: no billing hits. lib/plan.ts:352 PRICE_USD pro 7.99 / max 24.99 only; BILLING_TERMS (lib/plan.ts:491) says monthly. Live LS checkout JSON: the Pro variant 799 and Max variant 2499 are both monthly. The only anchors are en.ts:1153 'less than one hour with a tutor' and 'First month 30% off'. Benchmark: RevenueCat SOSA 2026 Education, annual median $44.99, 59-66% of subscribers choose annual, annual drives most category revenue. Quizlet Plus is $35.99/yr against $7.99/mo (quizlet.com/upgrade).

SUGGESTED FIX: Owner creates an LS variant 'Stydra Pro Yearly' at $39.99/yr; the name contains 'pro', so planFromVariant in lib/subscription.ts already maps it. Add a pro_yearly buy URL to CHECKOUT_BASE (lib/checkout.ts:20), make it the primary Pro button on /upgrade with '$3.33/mo, billed $39.99/yr (save 58%)', and show $7.99 monthly beside it as the anchor. No student tier.

### live#5 [sev 3, effort S] Signed-out /upgrade shows a generic 'Welcome back' sign-in with no plans or prices

EVIDENCE: https://stydra.xyz/upgrade on mobile and desktop: the server sends title 'Upgrade your plan', then the client redirects to /auth?redirect=%2Fupgrade, which reads 'Welcome back / Sign in or create an account to start studying'. On desktop it's a small card on an empty dark screen. /upgrade is in lib/protected-routes.ts.

SUGGESTED FIX: When redirect=/upgrade, have app/auth/page.tsx show a plan-aware heading ('Create a free account to upgrade to Pro — $7.99/mo, 30% off your first month') and default to signup mode rather than sign-in.

### live#24 [sev 1, effort S] Signup screen is titled 'Sign in · Stydra' and shows 'Forgot password?'

EVIDENCE: https://stydra.xyz/auth?mode=signup&redirect=/claim has the document title 'Sign in · Stydra', and the signup form shows a 'Forgot password?' link. The first load took 940ms (cold start), then 121ms.

SUGGESTED FIX: In app/auth/page.tsx set the title from mode ('Create account · Stydra') and render 'Forgot password?' only when mode !== 'signup'.

### activation#5 [sev 3, effort S] In Instagram's in-app browser the signup page leads with "Open this in your browser" and has no Google button

EVIDENCE: app/auth/page.tsx:507 renders <BrowserHint /> above the "Create account" heading for anyone not mid-claim. Its copy (en.ts growth.webview) says "Open this in your browser ... Open it there now and it stays signed in." app/auth/page.tsx:133-134 sets showGoogle = GOOGLE_AUTH_ENABLED && !inAppBrowser, leaving email plus a typed password (:571-630). Paid traffic was 77% IG Reels, and every landing CTA feeds this page.

SUGGESTED FIX: Once the landing CTA points to /try, this matters less. For /auth, move BrowserHint below the form (as /try already does at app/try/page.tsx:2342-2346) and shorten it to one line, so an in-app visitor can sign up in place first.

### monetization#7 [sev 2, effort S] LAUNCH30 is hidden in small print and has no deadline

EVIDENCE: lib/checkout.ts:192 and :276 append checkout[discount_code]=LAUNCH30 to every checkout. The live LS JSON shows discount_total 240, total 559, recurring 799. The CTAs still read 'Upgrade to Pro — $7.99/mo' (UpgradeNudge) and 'Get Pro — {price} a month' (ProOffer); the 30% appears only in CheckoutTrust and /upgrade secondary lines. On a monthly plan with a 7-day refund, a one-time 30% off the first month adds no urgency and no commitment.

SUGGESTED FIX: Now: put the discounted price on the primary CTA ('Get Pro — $5.59 first month'). Once yearly exists, restrict LAUNCH30 to the yearly variant in LS ($27.99 first year).

### market#8 [sev 2, effort S, OWNER] Pro is priced at the bottom of the AI-study market, and the discount only covers the first payment

EVIDENCE: PRICE_USD.pro = 7.99 (lib/plan.ts:352-356); LAUNCH30 = 30% off the first payment (lib/checkout.ts:192), so the first charge is $5.59, of which ~$0.89 (16%) goes to Lemon Squeezy fees. Comps: Turbo ~$20/mo (TechCrunch link above), App Store IAP $9.99/week and a '$7.49/mo, 50% off forever' promo (https://makeanapplike.com/product/turbolearn-ai). Coconote $19.99/mo, and raising its price increased both users and revenue (Sub Club link). Knowt Ultra $24.99/mo. RevenueCat Education median monthly $9.99. RevenueCat 2025: higher-priced apps have a higher median download-to-paid (2.66% vs 1.49%) (https://www.revenuecat.com/state-of-subscription-apps-2025).

SUGGESTED FIX: Don't lower the monthly price or deepen LAUNCH30. Put the 'cheap' number in the annual plan (≈$5/mo billed yearly). Point the launch discount at annual, or retire it once annual ships.

### monetization#11 [sev 1, effort S] The pack-quota wall doesn't say when the quota resets

EVIDENCE: lib/rate-limit.ts:635: 'You've used all ${quota} free packs this month. Upgrade to Pro for unlimited packs…' has no reset date, while the podcast quota message at :654 says 'Resets on the 1st.' The quota is calendar-month (lib/usage-month monthStartIso).

SUGGESTED FIX: Append 'Resets on the 1st.' to the pack-quota message and its i18n key in all 10 dictionaries, so waiting is a visible, honest alternative next to the Pro button.

### monetization#8 [sev 2, effort S, OWNER] After purchase: unedited LS confirmation page, no route back, no welcome

EVIDENCE: Live LS checkout JSON: product.confirmationTitle, confirmationMessage and confirmationButtonText are all ''. components/CheckoutLink.tsx: in in-app browsers (useInAppBrowser) checkout opens in the same tab, so 77%-IG-Reels traffic ends on lemonsqueezy.com with no link back to Stydra. lib/use-plan-refresh.ts updates the plan silently; rg for a 'welcome to Pro' or 'You're on Pro' toast finds nothing outside the settings billing line (en.ts:897).

SUGGESTED FIX: LS dashboard, product, confirmation modal: title 'You're on Stydra Pro', button text 'Start using Pro', button link https://stydra.xyz/dashboard. Optionally show a one-line toast 'You're on Pro — packs are now unlimited' when usePlanRefresh sees the plan change.

### retention#3 [sev 4, effort S] Signups inside the Instagram webview have no way back: install prompt hidden, browser hint suppressed, password-only login

EVIDENCE: lib/install-boot.ts:94-99: canOfferInstall returns false for any in-app browser, so no install prompt, and with it no future push on iOS. <BrowserHint/> is rendered only in app/auth/page.tsx:507, app/try/page.tsx:2344 and app/voice-tutor/page.tsx:1188, and on /auth it is deliberately hidden for anyone mid-claim (`!midClaim && !holdsStash`). That is exactly the /try → 'Save my cards' path paid visitors take. No signed-in screen (signed-in-home, pack, review) renders it. app/auth/page.tsx offers only signInWithOAuth (303; Google is blocked in the webview) and signInWithPassword (385), with no email-code/magic-link login. So the account's session lives in Instagram's cookie jar, and returning tomorrow in Safari means remembering a password typed inside Instagram. Per the brief, 77% of paid traffic was Instagram Reels.

SUGGESTED FIX: After sign-in, render the existing <BrowserHint/> (gated by lib/use-in-app-browser.ts useInAppBrowser()) at the top of app/signed-in-home.tsx and on both session-complete screens. Change the growth.webview copy for signed-in users to 'Open stydra.xyz in Safari/Chrome and sign in with {email} — your cards will be waiting'. Its copy-link button already carries the full URL.
