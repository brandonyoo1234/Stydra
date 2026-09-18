### activation#0 [sev 5, effort S] Every primary CTA on "/" sends cold visitors to the signup wall, not the no-account demo

EVIDENCE: app/landing-page.tsx:520 nav "Get started" -> signupPath(); :544-549 hero primary "Start free" -> signupPath(); :551 "Try it free - no account" -> /try is only the ghost secondary button; the final CTA repeats this at :950/:956. The live HTML at https://stydra.xyz shows href="/auth?mode=signup" on Start free, Get started and Get Pro. Owner data: 27/27 paid visitors to "/" did nothing; organic 4/22 vs paid 1/50.

SUGGESTED FIX: Point the hero primary CTA and the nav "Get started" at /try, keep "Log in" going to /auth, and make the signup link the secondary text link. Better still, render the /try paste box plus "Try the sample" button directly in the hero so the first tap produces cards.

### live#0 [sev 4, effort S] Hero primary CTA is an account wall; the no-account demo is the ghost button

EVIDENCE: app/landing-page.tsx:545 filled 'Start free' -> signupPath() (/auth?mode=signup); :551 '/try' uses btn-ghost. Same pattern repeated at :950/:956. Business data: 27/27 paid visitors to / did nothing, while /try on mobile got me to 6 cards with zero friction.

SUGGESTED FIX: Swap the two classes at :545/:551 and :950/:956: make the /try link the btn-glow primary labelled 'Paste notes → get 6 flashcards (no account)' and demote 'Start free' to btn-ghost.

### live#2 [sev 4, effort S] 'Log in' is hidden in the mobile header; returning users only find it in the footer

EVIDENCE: app/landing-page.tsx:515 className='relative tap hidden px-3 py-2 text-sm font-medium sm:block'. At 375px the header shows logo icon, globe, an unlabelled green dot and 'Get started'. The only visible Log in link was in the footer at y≈12211 of a 12,680px page. Return is the biggest leak (25/37 pack-makers built one pack and never came back).

SUGGESTED FIX: Change 'hidden ... sm:block' to always visible at :515 (e.g. 'px-2 py-2 text-sm'), and if space is tight hide the ThemePicker below sm instead.

### live#4 [sev 3, effort S] Get Pro / Get Max drop purchase intent and route to onboarding

EVIDENCE: app/landing-page.tsx:344 (Pro) and :361 (Max) use href: signupPath() with no redirect, the same as Free at :325. lib/safe-path.ts:97-101 signupDestination() goes to '/onboarding' when there is no redirect.

SUGGESTED FIX: At :344 and :361 use signupPath('/upgrade') (optionally '/upgrade?plan=pro|max'), so a visitor who clicked a paid plan lands on checkout after signup.

### live#6 [sev 3, effort S] Headline doesn't say what the product is within 3 seconds

EVIDENCE: H1 on https://stydra.xyz is 'Stop re-reading. Start remembering.' 'AI flashcards from your notes' only appears in a 6-line subhead on a 375px screen, and the brand name is hidden below 420px (landing-page.tsx:492), so a phone visitor sees neither a product name nor a product category above the fold.

SUGGESTED FIX: Keep the H1 and add a one-line eyebrow above it in en.ts hero copy: 'Paste your notes → flashcards + a quiz in seconds'. Or rewrite the H1 to 'Turn your notes into flashcards that quiz you.'

### live#8 [sev 3, effort S] /vs pages still say the AI tutor is Pro-only, contradicting the free plan's 10 tutor replies

EVIDENCE: app/vs/turbolearn/page.tsx:88 'The AI tutor — typed or spoken — and deep-dive articles are on Pro'; app/vs/anki/page.tsx:106 and app/vs/solvely/page.tsx:100 say the same. lib/plan.ts:183 gives free 10 tutor replies, and en.ts:1717 (/try planNote) advertises them. The landing Free card (en.ts:321 freeF1–F6) doesn't mention them.

SUGGESTED FIX: Edit the three FAQ lines to 'Free includes 10 AI tutor replies a month; unlimited is on Pro; audio recap is on Max', and add 'freeF7: 10 AI tutor replies a month' to the landing Free card in en.ts and all locales.

### live#14 [sev 2, effort S] LAUNCH30 is invisible on public pricing

EVIDENCE: lib/checkout.ts:192 DISCOUNT_CODE defaults to 'LAUNCH30'. The discount percent is only shown in app/upgrade/page.tsx:260 and components/CheckoutTrust.tsx, both behind sign-in. The landing Pro card shows $7.99 with no launch price.

SUGGESTED FIX: On the landing Pro/Max cards add a one-line badge from DISCOUNT_PERCENT: '30% off your first month — $5.59' (also usable in ad copy).

### live#21 [sev 1, effort S] Brand name hidden on phones narrower than 420px

EVIDENCE: app/landing-page.tsx:492 '<span className="font-display hidden text-lg font-bold min-[420px]:block">Stydra</span>'. At 375px the header is only an icon.

SUGGESTED FIX: Remove 'hidden' and 'min-[420px]:block' at :492 (drop the unlabelled theme button on mobile if space is tight).

### live#22 [sev 1, effort S] Above-the-fold logo is lazy-loaded and rendered blank at first paint

EVIDENCE: The header logo is <img loading="lazy">. In the first mobile screenshot of https://stydra.xyz the logo slot was empty.

SUGGESTED FIX: Set loading="eager" (or priority on next/image) for the header logo in app/landing-page.tsx.

### live#23 [sev 1, effort S] Unlabelled green-dot theme button in the mobile header

EVIDENCE: At 375px the header shows a green dot whose accessible name is 'Switch theme: Forest'. It has no visible label and takes the space where 'Log in' should be.

SUGGESTED FIX: Hide <ThemePicker/> below sm in the header (keep it in settings/footer).

### live#24 [sev 1, effort S] Signup screen is titled 'Sign in · Stydra' and shows 'Forgot password?'

EVIDENCE: https://stydra.xyz/auth?mode=signup&redirect=/claim has the document title 'Sign in · Stydra', and the signup form shows a 'Forgot password?' link. The first load took 940ms (cold start), then 121ms.

SUGGESTED FIX: In app/auth/page.tsx set the title from mode ('Create account · Stydra') and render 'Forgot password?' only when mode !== 'signup'.

### live#25 [sev 1, effort S] Desktop nav links hidden below 1280px

EVIDENCE: app/landing-page.tsx:496 'ml-6 hidden items-center gap-6 ... xl:flex'. At 1024px the desktop header shows only globe, 'Themes', Log in and Get started, with no Pricing link.

SUGGESTED FIX: Change xl:flex to lg:flex at :496, or at least keep a 'Pricing' anchor visible from md.

### monetization#3 [sev 3, effort S] Landing-page 'Get Pro' and 'Get Max' buttons drop purchase intent at signup

EVIDENCE: app/landing-page.tsx:325, :344, :361: the Free, Pro and Max plan cards all use href signupPath() with no redirect, so after signup the user lands on /dashboard (landingFor in lib/safe-path.ts falls back to /dashboard, via /onboarding). components/LocalizedLanding.tsx:399 signUpHref = signupPath('/upload') is used for all three plan CTAs in the 9 localized landings. Someone who tapped 'Get Pro' has to find Upgrade again: 14+ interactions instead of about 7.

SUGGESTED FIX: Use signupPath('/upgrade') for the Pro and Max cards in app/landing-page.tsx and components/LocalizedLanding.tsx. /upgrade is already in PROTECTED_ROUTES (lib/protected-routes.ts:35), so the sign-in redirect round-trips; confirm /onboarding forwards the redirect.

### activation#9 [sev 2, effort S] Contradictory speed promises on the landing hero

EVIDENCE: lib/i18n/dictionaries/en.ts: the landing reassurance says "First pack in ~2 minutes", badges.generate says "~8s to generate", and how.step2Desc says "generated in about eight seconds". Real generation uses claude-sonnet-4-6 with max_tokens 8000 and a 120s deadline (lib/ai-error.ts:60, AI_GENERATE_DEADLINE_MS=120_000). A visitor who expects 8 seconds and waits much longer reads it as broken.

SUGGESTED FIX: Pick one honest number measured from production logs (e.g. "cards appear in seconds, full pack in under a minute") and use it in all three strings across the locales.

### live#9 [sev 2, effort S] Speed claims contradict each other and the measured result

EVIDENCE: Hero 'in seconds'; microcopy 'First pack in ~2 minutes'; step 02 'about eight seconds'; mock '~8s to generate'; /pdf-to-flashcards title 'free, in about a minute'. Measured on /try: first card after 5.9s, /api/try total 9044ms.

SUGGESTED FIX: Pick one claim, 'about 10 seconds', and replace the other strings in lib/i18n/dictionaries/en.ts (and the /pdf-to-flashcards metadata title).

### growth#14 [sev 1, effort S] Homepage links to only 3 of the 8 intent/comparison pages

EVIDENCE: The live HTML of https://stydra.xyz/ links to /pdf-to-flashcards, /youtube-to-notes and /vs/turbolearn. It has no links to /free-flashcard-maker, /powerpoint-to-flashcards, /handwritten-notes-to-flashcards, /vs/anki or /vs/solvely, so the site's strongest page passes them no link authority.

SUGGESTED FIX: Add the five missing links to the landing page footer's link list (app/landing-page.tsx), next to the three already there.

### activation#16 [sev 1, effort S] The 38-word hero subtitle is long for a phone-sized first screen

EVIDENCE: en.ts landing hero subtitle is 210 characters / 38 words under "Stop re-reading. / Start remembering." On a ~375px screen it pushes the CTA pair further down on IG Reels traffic.

SUGGESTED FIX: Cut it to one line of 12 words or fewer, e.g. "Paste your notes. Get flashcards and a quiz in seconds."

### product#17 [sev 1, effort S] Anki/Quizlet export already exists but isn't mentioned in any sales copy

EVIDENCE: lib/export.ts:76 cardsToCsv and app/pack/[id]/page.tsx:1656 already export CSV with a BOM, readable by Anki and Quizlet import. The Pro offer copy (en.ts:1520) and the pack offer don't mention it. Students coming from Quizlet look for exactly this.

SUGGESTED FIX: Don't build .apkg. Add 'Export to Anki or Quizlet' as a line on the free plan's feature list and landing page. It lowers the lock-in fear that keeps people from investing in a pack.

### activation#12 [sev 2, effort S] No social proof anywhere on the landing page

EVIDENCE: app/landing-page.tsx:809-810 comment: "Stydra has no real users to quote yet". The page has no testimonials, counts or reviews, which cold IG Reels visitors rely on before handing over an email.

SUGGESTED FIX: Don't invent quotes. Add an honest live number (e.g. "59 study packs built" from a cached count of packs) near the hero CTA, or rely on the embedded demo as proof.

### live#18 [sev 2, effort S] Pro description leads with browser caveats

EVIDENCE: en.ts:323 Pro feature 'Unlimited AI tutor replies — ... text anywhere, live voice in Safari or Chrome'. The pricing card reads as a list of limitations to an Instagram-webview visitor.

SUGGESTED FIX: Shorten to 'Unlimited AI tutor — type or talk' and move the browser note to the FAQ.
