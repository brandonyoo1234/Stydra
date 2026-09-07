export const meta = {
  name: 'boss-loop-round-5-fixes',
  description: 'Round 5: one strings fixer owns all ten dictionaries, then three surface fixers in parallel over disjoint files, then a gatekeeper that runs the four gates',
  phases: [
    { title: 'Strings', detail: 'one agent owns lib/i18n/dictionaries/* so ten-locale edits cannot collide' },
    { title: 'Surfaces', detail: 'three fixers over disjoint file sets, consuming the keys stage 1 wrote' },
    { title: 'Gate', detail: 'tsc, build 75/75, eslint silence, npm test fail 0' },
  ],
}

const W = '/Users/brandon/memora/.claude/worktrees/funnel-boss-loop'
const SCRATCH = '/private/tmp/claude-501/-Users-brandon-memora/494a909b-e8a0-4c1d-b33e-053046f6394a/scratchpad'

const RULES = `
You are a FIXER on Stydra, an AI study app about to spend $100 on Instagram ads.
Work ONLY in the git worktree at ${W}. /Users/brandon/memora belongs to another
live session: never read it, never write it, never cd into it. Use absolute
paths - the shell's cwd does not reliably persist between calls.

COMMIT NOTHING. PUSH NOTHING. STASH NOTHING. Leave every change on disk.

THE FUNNEL YOU ARE FIXING. An Instagram ad, vertical video, ~100% mobile, opens
in the Instagram in-app webview with a usable viewport near 375x600, and lands
on /try?lang=en&utm_source=meta. Paste notes, six flashcards stream with no
signup, then a signup panel, /auth, /claim, /onboarding, /dashboard, /upgrade.
Pro is $7.99/mo and Max $24.99/mo through Lemon Squeezy. LAUNCH30 takes 30% off
the first payment and is applied automatically. The campaign optimises on the
"lead" event, which is a completed anonymous demo.

RULES THAT OVERRIDE ANY FIX YOU ARE GIVEN.
1. There is NO free trial. Never write the word "trial" into user-facing copy.
   Supabase "Confirm email" is OFF (META-ADS-RUNBOOK.md:86), so never write copy
   implying an email round trip either.
2. No dark patterns, ever. No fake urgency, no fake scarcity, no invented
   testimonials, no countdowns. Every claim must be literally true of the
   product as it is today.
3. Every number in copy comes from lib/plan.ts or lib/checkout.ts. An
   unsourced number is a defect even when it sounds harmless.
4. NEVER weaken a test to make it pass. If a test's premise has genuinely gone
   stale, update the premise and write a comment saying why it changed. If a
   test is right and your change breaks it, your change is wrong.
5. Stay inside YOUR FILES, listed below. Read anything; write nothing else.
   Another fixer owns the files you were not given, and you will clobber it.

THE FOUR GATES, from ${W}:
  npx tsc --noEmit                                # 0 errors
  npm run build                                   # 75/75 static pages
  npx eslint app components lib scripts tests     # silence IS the baseline
  npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u
The boss ran all four immediately before this launch and they were green: tsc 0
errors, build 75/75, eslint zero bytes, npm test fail 0 / pass 4648. So every
failure you see is this launch's, and "it was already broken" is not available
to you as an explanation. Run tsc and the tests that touch your files before
you finish; you do not need to run the full build.

TOKEN ECONOMY, and it is not optional - a previous wave died to a usage limit
and landed nothing. grep -n first, then read at most 200 lines around the hit.
Never cat a large file: app/try/page.tsx and app/pack/[id]/page.tsx are both
over 1500 lines, and lib/i18n/dictionaries/en.ts is over 1700.

PROGRESS NOTE. Append one line to your note file after EVERY item, saying what
you changed and whether it typechecks. A killed copy of you is resumed from
that file rather than restarted, so a note written only at the end is worth
nothing.

WHEN YOU FINISH, return JSON matching the schema: what you changed per item,
what you deliberately did not change and why, and anything you noticed that was
not in your list.
`

const FIX_SCHEMA = {
  type: 'object',
  required: ['items', 'gates', 'noticed'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'status', 'what_changed'],
        properties: {
          id: { type: 'string' },
          status: { type: 'string', enum: ['done', 'partial', 'refused', 'already-correct'] },
          what_changed: { type: 'string', description: 'file:line and the substance of the edit' },
          why_not: { type: 'string', description: 'required when status is refused or partial' },
        },
      },
    },
    gates: { type: 'string', description: 'exact output of tsc and of the tests you ran' },
    noticed: { type: 'string', description: 'defects you saw that were not on your list - do NOT fix them, report them' },
  },
}

const groups = [
 {
  "key": "strings",
  "stage": 1,
  "files": "lib/i18n/dictionaries/*.ts  (all ten - you are the only agent running right now, so you own them outright)\napp/upgrade/page.tsx        (the pricing screen, so a computed price can reach a placeholder)\ntests/price-truth.test.ts and tests/pricing-truth.test.ts  (you may ADD assertions; removing or loosening one is forbidden)\nEverything else in the tree is read-only to you. In particular do NOT touch app/try/page.tsx, app/pack/[id]/page.tsx, app/settings/page.tsx, app/profile/page.tsx, app/terms/page.tsx, components/CheckoutLink.tsx or components/CheckoutTrust.tsx.",
  "items": [
   {
    "id": "S1-KEYS",
    "severity": 4,
    "title": "Write the ten-locale copy for the offer that will be added to /pack/[id], the terminal screen of the paid funnel",
    "evidence": "app/claim/page.tsx:314 lands every claimed ad signup on /pack/<id>. app/pack/[id]/page.tsx:578-605 renders the recall summary - the payoff. There is no offer after it: that file imports no CheckoutLink, no UpgradeWall and no UpgradeNudge, and its only paid mention is a Pro padlock at :2066 inside the `speechSupported` branch, which never renders in the Instagram webview. A second fixer is adding the offer block this round and needs the strings to already exist in all ten locales.",
    "fix": "Add a new nested group under `pack:` in lib/i18n/dictionaries/en.ts (the group starts at en.ts:1364; the recall-summary keys are at :1471-1476, put the new group near them) and then in all ten locales. Required key paths, exactly these names:\n  pack.offer.title      - a short honest line. NOT hype, NOT urgency.\n  pack.offer.body       - what Pro adds over free. MUST use placeholders {packs} and {price}; never type a number into the string.\n  pack.offer.cta        - the button that goes to checkout. May use {price}.\n  pack.offer.compare    - the quieter link to /upgrade for the full comparison.\nThe substance must come from lib/plan.ts: PLAN_PACK_QUOTA for {packs}, PLAN_CONTRACT for what Pro actually adds over free, and lib/checkout.ts for {price}. Do not promise the AI tutor to a free account - FEATURE_PLAN.tutor is 'pro'. Read tests/free-promise.test.ts and tests/no-trial.test.ts first: both will run against what you write.",
    "boss_note": "This is the highest-revenue item in the whole round, so write it as if it were the only thing you do. Ten locales, placeholders checked by npm test, no invented numbers, no urgency, no scarcity, and never the word trial in any language - Chinese and Portuguese were both caught selling one this week. Add the group to en.ts FIRST and typecheck, because Dictionary is derived from en and the other nine will not compile until it is there."
   },
   {
    "id": "A12",
    "severity": 2,
    "title": "\"Cancel in one click\" is stated three times on the money screens and is not literally true — and the link that would fulfil it opens with target=\"_blank\", the exact thing CheckoutLink refuses to do in Meta's webview",
    "evidence": "lib/i18n/dictionaries/en.ts:318 `riskBody: \"… Cancel any time in one click.\"` (rendered under every buy button via `objections`, app/upgrade/page.tsx), :1149 `subtitle: \"One click to upgrade, one click to cancel — everything you've built stays.\"`, :1152 `trustShort: \"7-day refund on your first payment. Cancel in one click.\"` (rendered by components/CheckoutTrust.tsx:48 under every wall, nudge and prompt), and :339 `a4: \"Anytime, in one click, no questions asked…\"`. The actual path: app/upgrade/page.tsx:379 `<NewTabLink href={managePlanUrl(portalUrl)} …>` → the Lemon Squeezy portal → find Cancel → confirm. Three taps minimum, and the first one is a new tab: components/CheckoutLink.tsx's own docblock says `target=\"_blank\"` inside Instagram's browser \"opens a second webview with no address bar and no way back to this one, or it is ignored outright, or it hands the visitor to the system browser\" — which is why the checkout branch drops it on `useInAppBrowser()`. Every manage/cancel link in the app is a plain NewTabLink and gets no such treatment (app/upgrade/page.tsx:282,379; app/settings/page.tsx:918,1015; app/profile/page.tsx:647,656; components/UpgradeWall.tsx:83; components/UpgradePrompt.tsx:66).",
    "fix": "Two lines. (1) Reword to what is true and still reassuring — \"Cancel any time from your account; your plan runs to the end of the period you've paid for\" — which is exactly what /terms already says (app/terms/page.tsx:112), and update the same key in all ten dictionaries. (2) Give the manage/cancel links the treatment CheckoutLink already wrote: read `useInAppBrowser()` and render a same-tab `<a>` in Meta's webview instead of NewTabLink.",
    "boss_note": "COPY ONLY. components/CheckoutLink.tsx, components/CheckoutTrust.tsx, components/UpgradePrompt.tsx, app/settings/page.tsx, app/profile/page.tsx and app/terms/page.tsx are not yours this round - do not open them to edit. Your job is that 'Cancel in one click' stops being a sentence the product cannot back. Replace it, in all ten locales, with what the student actually does in the Lemon Squeezy customer portal. Plain and true beats reassuring and false; the critic found the claim made three times on the money screens."
   },
   {
    "id": "A14",
    "severity": 3,
    "title": "\"About 20 seconds\" is a number from nowhere, and the only signup path the ad audience can reach is an email round trip",
    "evidence": "lib/i18n/dictionaries/en.ts:1651 `saveReassure: \"Free account. No card. About 20 seconds.\"`, rendered at app/try/page.tsx:1506 directly under the save button. Google is deliberately unavailable to this audience — app/auth/page.tsx:109 `const showGoogle = GOOGLE_AUTH_ENABLED && !inAppBrowser;` — so every ad visitor gets email + password, and app/auth/page.tsx:403-404 `if (signUpData.user && !signUpData.user.email_confirmed_at) { setMessage(t(\"auth.checkEmail\")); }` ends the session on \"Check your email to confirm your account.\" The project's own record treats that as the live path: HANDOFF-CONVERSION.md:143 describes the visitor who \"signed up and waited out an email confirmation\". The comment at app/auth/page.tsx:386-390 goes further — the confirmation link \"can be opened on a different device, where localStorage holds nothing\" — and the pack the button promises to save lives in exactly that localStorage (lib/pending-pack.ts:24 `const KEY = \"stydra-pending-pack\";`, :81 `localStorage.setItem(KEY, raw)`). No test pins the 20.",
    "fix": "Delete the unverifiable number and say what actually happens, which is no weaker: `saveReassure: \"Free account. No card — just an email and a password.\"` If the owner has confirmations switched off in Supabase and wants to keep a speed claim, then the honest form is conditional on that being true, and the branch at app/auth/page.tsx:403 should be the thing a test asserts is unreachable before any timing claim is allowed on /try.",
    "boss_note": "Two separate defects in one item. (1) 'About 20 seconds' is a number with no source - either delete it or replace it with one you can point at in lib/plan.ts or lib/checkout.ts. (2) Supabase 'Confirm email' is OFF for paid traffic (META-ADS-RUNBOOK.md:86, decided 2026-08-25), so any copy telling the student to go and check their inbox is now false. Fix both in all ten locales. app/auth/page.tsx and app/try/page.tsx are not yours - if the false sentence is hardcoded in one of them rather than in a dictionary, report it in `noticed` and do not edit the file."
   },
   {
    "id": "A16",
    "severity": 2,
    "title": "Max's headline exclusive is the phone's own text-to-speech, and the card that charges $24.99 is the one place that doesn't say so",
    "evidence": "app/upgrade/page.tsx:263-264 renders `landing.pricing.maxDesc` (en.ts:323, \"Every feature, with our highest limits — including 7 audio recaps a month.\") and `maxF3` (en.ts:324, \"Audio recaps (exclusive)\"). The implementation is the browser's own voice: app/podcast/page.tsx:383 `if (typeof window === \"undefined\" || !window.speechSynthesis) return;`. The disclosure exists and is translated — en.ts:998 `betaVoiceChip: \"🎧 Beta voice\"`, en.ts:1000 `betaBody: \"Right now recaps use your device's built-in voice…\"`, and even en.ts:984 `wallDesc` carries \"with premium human-like voice coming soon\" — but every one of those is shown after the wall or after the purchase, never on the pricing card. en.ts:1005 `noVoice` concedes the harder case: \"Your browser has no voice for this language, so the recap can't be read aloud.\"",
    "fix": "Move a string that already exists onto the card: `maxF3: \"Audio recaps — beta voice (exclusive)\"`, or render `t(\"podcast.betaVoiceChip\")` beside the maxF3 row on app/upgrade/page.tsx. Same disclosure the /podcast wall already makes, made before the charge instead of after it.",
    "boss_note": "Copy, not code, except that you may change WHICH key app/upgrade/page.tsx renders. Max charges $24.99 and its headline exclusive is the phone's own text-to-speech. Say what Max actually buys over Pro, sourced from PLAN_CONTRACT in lib/plan.ts. You may not add a feature and you may not remove one - if the honest answer is that Max's advantage is quota, then say quota."
   },
   {
    "id": "A3",
    "severity": 3,
    "title": "Live voice is sold on /upgrade, and Live Notes is offered as a free feature, to the Instagram webview — the one browser both need and neither has",
    "evidence": "app/upgrade/page.tsx:244 renders `t(\"landing.pricing.proF5\")` = en.ts:322 `\"AI tutor on every page — text or live voice\"`, and :320 renders `t(\"upgrade.anchor\")` = en.ts:1151 `\"Pro is unlimited study packs, {cards} flashcards each, plus the AI tutor and Voice Tutor — {price} a month…\"`. Neither carries a browser caveat. The app already owns the caveat in two places: en.ts:951 `needsBrowserBody: \"This browser can't do live speech recognition. Open Stydra in Safari or Chrome to talk to your tutor.\"` and en.ts:1402 `tutorNeedsBrowser: \"Needs Safari or Chrome\"`. The same defect sits one screen earlier and free: app/signed-in-home.tsx:310 lists Live Notes as `{ href: \"/notes\", … access: \"free\" }` with `home.tkNotesDesc` (en.ts:579) \"Record a lecture, get flashcards back.\" and no caveat, while app/notes/page.tsx:137/368 drives it entirely off `SpeechRecognitionLike` and en.ts:1012 admits `\"Live Notes requires Chrome or Edge.\"` The app can already tell: lib/webview.ts:66 `isInAppBrowser` matches `Instagram`/`FBAN`/`FB_IAB`, and app/auth/page.tsx:109 `const showGoogle = GOOGLE_AUTH_ENABLED && !inAppBrowser;` proves the pattern is wired and trusted for exactly this browser.",
    "fix": "Reuse the strings and the detector that already exist. On app/upgrade/page.tsx, when `isInAppBrowser(navigator.userAgent)`, append `t(\"pack.tutorNeedsBrowser\")` as a caveat on the proF5 row and drop \"and Voice Tutor\" from `upgrade.anchor` (a second key, `upgrade.anchorNoVoice`, keeps the sentence grammatical in ten languages). On app/signed-in-home.tsx, give the Live Notes toolkit entry the same caveat chip when `isInAppBrowser`. No claim is weakened for a browser that can run these — only the ones that cannot stop being sold them.",
    "boss_note": "Copy fix. Do NOT add a webview conditional and do not touch lib/webview.ts, app/notes/page.tsx or app/signed-in-home.tsx - other fixers own those surfaces. Write copy that is true in every browser. If a feature genuinely needs a real browser rather than Instagram's in-app one, saying so plainly is an honest fix and a better one than deleting the feature from the page."
   },
   {
    "id": "B8",
    "severity": 2,
    "title": "The launch discount is stated as a percentage the buyer has to compute; the real first-month price ($5.59) is never printed anywhere in the product",
    "evidence": "lib/i18n/dictionaries/en.ts:1154 `discountLine: \"First month {percent}% off — applied automatically at checkout.\"`, rendered at app/upgrade/page.tsx:214 with `{ percent: DISCOUNT_PERCENT }`. The discount is real and unconditional — lib/checkout.ts:114 `DISCOUNT_CODE = … ?? \"LAUNCH30\"`, lib/checkout.ts:122-124 `DISCOUNT_PERCENT = … ?? \"30\"`, lib/checkout.ts:144 `params.set(\"checkout[discount_code]\", DISCOUNT_CODE)` — so 30% off $7.99 is $5.59 and off $24.99 is $17.49, both derivable from `PRICE_USD` (lib/plan.ts:320) at build time. What the phone actually shows is `$7.99` in `font-display text-4xl font-bold` (app/upgrade/page.tsx:349) and, in 12px under it, a percentage. The single strongest true price sentence this product owns — \"$5.59 for your first month\" — is not on the card, not on the button, not in `upgrade.anchor` (en.ts:1151, which quotes the full $7.99), and not in `upgradeWall.upgradePro` (en.ts:1140, \"Upgrade to Pro — $7.99/mo\").",
    "fix": "Add a `firstMonth` key alongside `discountLine` (en.ts:1154, ten locales) reading \"First month {first} — {percent}% off, applied automatically. {price}/month after.\" and compute `first` in app/upgrade/page.tsx from `PRICE_USD[plan] * (1 - DISCOUNT_PERCENT / 100)` via the existing `statePrice` helper, guarded by the same `DISCOUNT_PERCENT > 0` that already gates line 213. Extend tests/price-truth.test.ts to hold the computed value to PRICE_USD so the two cannot drift.",
    "boss_note": "$5.59 must be COMPUTED from lib/checkout.ts and lib/plan.ts and reach the string through a placeholder. A literal 5.59 typed into a dictionary is a defect even though it is currently correct, because the next price change makes it a lie in ten languages at once. app/upgrade/page.tsx is yours, so fill the placeholder there. If tests/price-truth.test.ts has no assertion that the printed first payment matches the discount in lib/checkout.ts, add one."
   }
  ]
 },
 {
  "key": "offer",
  "stage": 2,
  "files": "app/pack/[id]/page.tsx\napp/claim/page.tsx\napp/upload/page.tsx\napp/signed-in-home.tsx\ncomponents/UpgradeNudge.tsx\nlib/upgrade-nudge.ts\ntests/*.ts covering the above\nlib/i18n/dictionaries/*.ts BUT ONLY keys under `pack` and `upload` and `home`.\nDICTIONARY RULE, and breaking it loses another fixer's work: you may edit lib/i18n/dictionaries/*.ts ONLY with targeted, anchored edits (the Edit tool on a unique surrounding string, or a `sed` on an exact anchor). NEVER write a dictionary file wholesale - another fixer is editing a different region of the same ten files at the same moment and a whole-file write silently deletes its work. Stay inside the key namespaces named above; a key outside them belongs to somebody else.",
  "items": [
   {
    "id": "B6",
    "severity": 4,
    "title": "The ad funnel's terminal screen is /pack/[id], and the one moment the product proves it beats Quizlet — the AI-graded recall summary — is followed by no offer, no price, and no plan at all",
    "evidence": "app/claim/page.tsx:314 `const username = await land(userId, \\`/pack/${packId}\\`);` — every claimed ad signup ends the session on /pack/[id], not /dashboard. In that file, app/pack/[id]/page.tsx:578-605 renders the payoff — `t(\"pack.recallComplete\")`, `t(\"pack.recalledFromMemory\", { correct, total })`, `t(\"pack.cardsToRevisit\")` — after /api/grade (line 489) has marked answers the student typed from memory. /api/grade is in no `enforcePlanFeature` call (the only three are app/api/chat/route.ts:48, app/api/deepdive/route.ts:23, app/api/podcast/route.ts:31), so the free ad signup genuinely feels the differentiator. Nothing follows it: `grep -rln \"UpgradePrompt|UpgradeWall|UpgradeNudge|CheckoutLink\" app` returns eleven files and app/pack/[id]/page.tsx is not one of them. The screen's single mention of a paid tier is a padlock — app/pack/[id]/page.tsx:2066 `<Icon name=\"lock\" .../> Pro` — on the voice tutor, the one feature the Instagram webview cannot run. Meanwhile both surfaces built to make the ceiling felt are structurally off for this cohort: lib/upgrade-nudge.ts:22 `return plan === \"free\" && packsCount >= threshold` with the deployed threshold 2 (RESUME.md:100), and lib/upgrade-nudge.ts:112-113 `const remaining = quota - used; return remaining === 1` — an account holding exactly one claimed pack satisfies neither.",
    "fix": "Under the recall summary at app/pack/[id]/page.tsx:605, for `plan === \"free\"` only and only after a session where cards were actually graded, render one honest line plus a `CheckoutLink plan=\"pro\"` and fire `upgrade_shown`: numbers straight from lib/plan.ts — \"That grading is the whole system. Free gives you {PLAN_PACK_QUOTA.free} packs a month at {PLAN_CARDS.free} cards each; Pro is unlimited packs at {PLAN_CARDS.pro} — {PRICE_USD.pro}/mo.\" No deadline, no scarcity, dismissible, once per session.",
    "boss_note": "This is the single most valuable fix in the round and you are the agent who owns it. Four things the refuters added that are not in the finding as filed. (1) The strings already exist: the stage-1 fixer has just written pack.offer.title / pack.offer.body / pack.offer.cta / pack.offer.compare in all ten locales - read en.ts near the `pack:` group at ~:1364 and USE them rather than inventing copy. pack.offer.body takes {packs} and {price}; source them from PLAN_PACK_QUOTA in lib/plan.ts and from lib/checkout.ts, never as literals. (2) RecallMode is `fixed inset-0 z-50` at app/pack/[id]/page.tsx:553, so an offer rendered on the page underneath is invisible at the exact moment it matters - it has to render INSIDE the recall-complete view at :578-605. (3) Use components/CheckoutLink.tsx, never a plain anchor and never NewTabLink: CheckoutLink deliberately drops target=_blank inside Instagram's webview via lib/use-in-app-browser.ts, and a new tab is where this funnel dies. (4) Both existing nudges are structurally off for this cohort - lib/upgrade-nudge.ts:22 needs packsCount >= 2 and a claimed pack is 1 - so do not try to reach the student by lowering a threshold; render the offer directly. No urgency, no countdown, no scarcity. One honest offer at the moment the product has just proved itself."
   },
   {
    "id": "B2",
    "severity": 3,
    "title": "Every ad signup is deliberately landed on /pack/<id>, and that screen contains no price, no upgrade control and no mention that Stydra is a paid product",
    "evidence": "app/claim/page.tsx:204 `await land(userId, `/pack/${claimed}`);` and app/claim/page.tsx:314 `const username = await land(userId, `/pack/${packId}`);` → lib/safe-path.ts:120-123 `landingFor` → `/onboarding?next=/pack/<id>` → /pack. Grep of app/pack/[id]/page.tsx for `/upgrade`, `CheckoutLink`, `PLAN_CARDS` returns nothing: the only imports from lib/plan.ts are `planRank` (page.tsx:7), used solely for the \"Pro\" pill on the tutor button at app/pack/[id]/page.tsx:2048-2062 — and in the Instagram webview `speechSupported` is false, so app/pack/[id]/page.tsx:2037-2046 renders a non-interactive `<span>` instead. The one paid affordance on the screen is not a link, and there is no other.",
    "fix": "Under the demo-bridge section (app/pack/[id]/page.tsx:2391-2405), for `isOwner && plan === \"free\"`, render one honest line built from the plan tables the way /upgrade already does: `t(\"upgrade.freeStrip\", { packs: PLAN_PACK_QUOTA.free, cards: PLAN_CARDS.free })` followed by a `<CheckoutLink plan=\"pro\" userId email>` labelled with `t(\"landing.pricing.pricePro\")` and `PLAN_CARDS.pro`. No urgency, no scarcity, no new claim — the same two numbers /upgrade already states, on the screen that actually gets the traffic. Fire `upgrade_shown` there through `useFunnelOnce` so the panel can see whether it is read.",
    "boss_note": "Same screen as B6 and largely the same fix - do them together and say in your report which parts B2 still needed after B6 landed. The residue that is genuinely separate is that /pack never says Stydra is a paid product at all, so a free student can use it for days without learning there is a price. State the free quota honestly (PLAN_PACK_QUOTA.free) rather than hiding it."
   },
   {
    "id": "B4",
    "severity": 2,
    "title": "The bridge into the only upgrade surface leads with what the student did not get and promises a completion the next screen does not perform",
    "evidence": "lib/i18n/dictionaries/en.ts:1522-1524 — `demoBridgeTitle: \"Only the flashcards, so far\"`, `demoBridgeBody: \"A pack built from your own notes also gets a study guide and key concepts. This one has the flashcards — and the quiz runs on them right now. Paste or upload your notes and Stydra builds the rest.\"`, `demoBridgeCta: \"Build the full pack\"`. Rendered at app/pack/[id]/page.tsx:2396-2402 with `<Link href=\"/upload\">` at :2400 — /upload creates a *new* pack (app/upload/page.tsx:395 sets `packId` from a fresh save); nothing is ever added to the pack the reader is looking at. So \"builds the rest\" and \"the full pack\" describe an operation the product does not have, and the student who obeys ends the session with two packs, one of them a 6-card orphan, having spent one of the three `PLAN_PACK_QUOTA.free` (lib/plan.ts:130) generations they get that month.",
    "fix": "Rewrite both strings in all ten dictionaries, keeping every fact: title → \"Your cards are saved. Now the full pack.\"; body → \"A pack built from your notes also gets a study guide and key concepts — the quiz already runs on these cards. Paste or upload the same notes and Stydra builds you the full pack.\" (\"a full pack\", not \"the rest\" of this one). Pair it with the notes carry-over from the first finding and the CTA becomes a tap instead of an errand.",
    "boss_note": "Lead with what the student HAS done, not with what they were denied. You may edit `upload` keys in the dictionaries for this. Do not add a countdown, a 'last chance', or any invented deadline."
   },
   {
    "id": "A19",
    "severity": 2,
    "title": "The signed-in dashboard fires two `upgrade_shown` rows for one screen, halving the shown→checkout rate the pricing surface is judged by",
    "evidence": "app/signed-in-home.tsx:344-345 — `const offersUpgrade = ready && plan === \"free\"; useFunnelOnce(\"upgrade_shown\", offersUpgrade, …)`. The same component renders `<UpgradeNudge …>` at app/signed-in-home.tsx:586, and components/UpgradeNudge.tsx:134 fires its own `useFunnelOnce(\"upgrade_shown\", shows, …)` where `shows = nudgeShows(plan, packsCount, threshold, dismissed)` and `nudgeShows` (lib/upgrade-nudge.ts:34-41) requires the free plan plus a pack count over the threshold. Both conditions are true at once for a free user with 3+ packs, so one dashboard view writes two rows. The equivalent overlap on /upload was noticed and closed — app/upload/page.tsx:390 carries the comment \"It cannot double up with the meter's own nudge below: `LastFreePack`\" — so the pattern is understood; the dashboard just was not swept with it.",
    "fix": "In app/signed-in-home.tsx, exclude the nudge's own condition from the page-level event: `const offersUpgrade = ready && plan === \"free\" && !nudgeShows(plan, packsCount, threshold, dismissed)`, or hoist the single `useFunnelOnce` to the page and pass a `reported` prop into `UpgradeNudge` — the same shape app/upload/page.tsx already uses to keep `LastFreePack` and `UpgradePrompt` from doubling.",
    "boss_note": "Instrumentation, not copy: one screen must fire one upgrade_shown. Find why the signed-in dashboard fires twice and stop the second, without stopping it on screens that legitimately show the offer once. Note that you are ALSO adding a new offer surface on /pack this round - decide deliberately whether it should fire upgrade_shown, and say which way you went and why. Firing it is probably right, since the shown-to-checkout rate is how the pricing surface is judged, but an unmeasured surface is better than a double-counted one."
   }
  ]
 },
 {
  "key": "try",
  "stage": 2,
  "files": "app/try/page.tsx\napp/landing-page.tsx\napp/api/try/route.ts\napp/api/generate/route.ts\nlib/anon-quota.ts\nlib/sse-relay.ts\nlib/demo-packs/*.ts\nlib/protected-routes.ts\ntests/*.ts covering the above\nlib/i18n/dictionaries/*.ts BUT ONLY keys under `growth`, `landing` and `demo`.\nDICTIONARY RULE, and breaking it loses another fixer's work: you may edit lib/i18n/dictionaries/*.ts ONLY with targeted, anchored edits (the Edit tool on a unique surrounding string, or a `sed` on an exact anchor). NEVER write a dictionary file wholesale - another fixer is editing a different region of the same ten files at the same moment and a whole-file write silently deletes its work. Stay inside the key namespaces named above; a key outside them belongs to somebody else.",
  "items": [
   {
    "id": "B26",
    "severity": 2,
    "title": "The money button on /try ships to the phone with `disabled=\"\"` and stays dead for the whole hydration window — the same window the file's own comment says is \"long enough to paste into\"",
    "evidence": "app/try/page.tsx:1136 — `disabled={streaming || notes.trim().length === 0}`. The prerendered HTML at .next/server/app/try.html contains it literally: `<button disabled=\"\" class=\"btn-glow w-full sm:w-auto rounded-full px-7 py-3 text-sm font-semibold disabled:opacity-60 disabled:cursor-not-allowed\" style=\"background:var(--primary);color:var(--primary-dark)\">Get my 6 flashcards</button>`. The page already knows this window exists — app/try/page.tsx:396-406 says \"The textarea is server-rendered and usable before this component hydrates, and on a phone over cellular that gap is long enough to paste into\" — and the rescue at app/try/page.tsx:407-416 (`const early = notesRef.current?.value; setNotes((current) => current || early)`) restores the *value* on mount but nothing restores the *button*, which is derived from the same `notes` state at 1136. Measured cold-start weight of that window on this build: /try pulls 18 script files, 824,493 bytes raw / 257,374 gz; subtract the `noModule` polyfill (112,594 raw / 39,490 gz, confirmed `noModule=\"\"` in try.html) and a modern phone still downloads 711,899 raw / 217,884 gz of JS, plus 67,894/12,283 of CSS and 70,524 bytes of preloaded woff2, before `notes` can become non-empty. The HTML itself is only 27,774 bytes (6,868 gz), so the page paints looking finished long before any of that lands. And a `disabled` button dispatches no click at all, so React's post-hydration discrete-event replay — which does rescue a tap on the enabled sample bu",
    "fix": "Two lines. At app/try/page.tsx:1136 drop the notes clause: `disabled={streaming}`. At the top of `runGenerate` (app/try/page.tsx:562) read the box rather than only the state — `const typed = notes || notesRef.current?.value || \"\"` — then use `typed` for the `demoTooShort` check at 563, for the `isSampleNotes` check at 582, and in the request body at 656, and `setNotes(typed)` so the UI agrees. Nothing new has to be written for the empty case: the existing branch at 563-577 already answers a short box with the translated, counted `growth.try.needMore` message and scrolls it into view, which is a truer answer than a button that looks broken. No urgency, no claim, no new copy.",
    "boss_note": "The critic's proposed `disabled={streaming}` is WRONG and you must not ship it - it would enable the button over an empty textarea, against the deliberate design at app/try/page.tsx:1143-1146. The fix the boss wants is `disabled={streaming || (mounted && notes.trim().length === 0)}` where `mounted` is set in the same effect as the paste-rescue at :407-416. That keeps the server HTML enabled so there is no hydration mismatch, and restores the empty-box guard the moment React is live. Read :396-416 and :1130-1150 before you touch anything; the file's own comment there explains why the window is long enough to matter."
   },
   {
    "id": "A1",
    "severity": 4,
    "title": "/try's refusal alert never scrolls into view because `errorRef` is declared and dereferenced but never attached to any element — the \"Create a free account\" link inside it renders at y=620 on a 600px webview",
    "evidence": "app/try/page.tsx:280 `const errorRef = useRef<HTMLDivElement>(null);` and app/try/page.tsx:854-857 `function revealError(block) { requestAnimationFrame(() => errorRef.current?.scrollIntoView({ behavior: scrollBehavior(), block })); }`. The alert it is meant to move is app/try/page.tsx:1219-1226 `{error && (<div role=\"alert\" className=\"mt-6 rounded-2xl px-4 py-3 text-sm\" ...` — no `ref`. `grep -n 'ref={' app/try/page.tsx` returns only `notesRef` (:1096) and `resultRef` (:1252), so `errorRef.current` is永 null and both callers — :576 `revealError(\"nearest\")` and :782 `else revealError(\"start\")` — are no-ops. Measured in Chrome at 375px with Geist/Bricolage loaded, with notes pasted (so the sample button at :1176 is gone): primary CTA 416-460, trust line 472-511, alert box 535-671, and the `Create a free account` Link (:1238-1243, `mt-3 inline-flex px-5 py-2`) at **620-658** — 20px below a 600px fold, and 38px tall, under the 44px target. The refusal it carries is the common one: `ANON_PACKS_PER_IP = 1` (lib/anon-quota.ts:43, \"one pack per address for life\") plus `DEFAULT_GLOBAL_PER_DAY = 200` (lib/anon-quota.ts:46). The code comment at app/try/page.tsx:781-783 states the exact failure it thought it had fixed: \"the refusal, which sits under the buttons where a phone has already run out of screen\".",
    "fix": "Put `ref={errorRef}` on the alert div at app/try/page.tsx:1219 — that is the whole bug; `revealError` and both call sites are already correct. Then make the in-alert CTA a real target: change `px-5 py-2` at :1242 to `px-6 py-3` (44px), matching the primary CTA at :1137.",
    "boss_note": "`errorRef` is declared at app/try/page.tsx:280 and dereferenced in revealError at :854-857 but attached to nothing, so the refusal alert at :1219-1226 never scrolls into view. Attach it. Then check the other refs in the file the same way - a ref that is declared and never attached is a silent no-op and the critic found this one by grepping for `ref={`."
   },
   {
    "id": "A7",
    "severity": 3,
    "title": "After the demo streams, the save/signup panel's CTA sits 384px below the fold and nothing ever scrolls to it — `revealResult`'s once-per-run guard has already been spent on the skeletons",
    "evidence": "app/try/page.tsx:834-840 `function revealResult() { requestAnimationFrame(() => { const block = resultRef.current; if (!block || revealed.current) return; revealed.current = true; block.scrollIntoView({ behavior: scrollBehavior(), block: \"start\" }); }); }`. It is called at :652 and :735 when the first cards arrive, so `revealed.current` is already true by the time :781 `if (acc.cards.length > 0) revealResult();` runs at the end of the stream — that call returns immediately. The block it anchors is `<div ref={resultRef} className=\"mt-12 scroll-mt-6\">` (:1252), and the signup panel is `{hasPack && (<div className=\"mt-8 rounded-2xl p-6 text-center\">` (:1288-1292) sitting after all six `<DemoCard>`s. Measured at 375px with the real en demo pack (lib/demo-packs/en.ts:41-46) and the real card markup (:157-187, `p-5` + `text-sm leading-relaxed` question + `mt-3 text-xs` tapToReveal): the six-card stack is 730px tall, the panel starts +810px and `Save my pack & keep studying` lands at **+959.5 to +1003.5** measured from the result block's top — which `scroll-mt-6` parks at viewport y=24. So the save button is at y≈983 in a 600px viewport: 384px below the fold, with no sticky bar, no second CTA, and nothing in the nav but \"Log in\" (:989-996).",
    "fix": "Give the panel its own ref and scroll it in once the stream settles, reusing the machinery already there: add `const panelRef = useRef<HTMLDivElement>(null)` next to :279, put it on the div at :1288, and in the success path at :781 call `requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: \"nearest\" }))` after `revealResult()`. `block: \"nearest\"` keeps the last card on screen above it, so the cards are still the proof and the ask is simply reachable — no fixed bar, no urgency, nothing invented.",
    "boss_note": "Related to A1 and probably one fix: revealResult's once-per-run guard is spent on the skeletons, so nothing ever scrolls to the save/signup CTA that sits 384px below the fold on a 375x600 webview. This is the campaign's conversion moment. Do not solve it by shrinking the demo output - the six cards are the product working."
   },
   {
    "id": "B13",
    "severity": 3,
    "title": "A stream that dies after the 200 burns the visitor's one lifetime demo, and the retry tells them they already used it",
    "evidence": "app/api/try/route.ts:285-291 declines to refund on purpose: \"No `keeps`, deliberately, and no refund after it: the line above says a demo that starts and then dies stays counted… 'refund me when the output was empty' is the lever an abuser pulls.\" The refund calls at :229, :271 and :306 are all before the Response is handed back, so a relay that emits zero bytes — Anthropic dropping after headers, or iOS suspending the backgrounded Instagram webview mid-stream — leaves the `anon_try_usage` row charged. The client throws `stream carried no usable card` (app/try/page.tsx:727) and shows `growth.try.failed` = \"That didn't work. Please try again in a moment.\" (en.ts:1641), which invites the retry. That retry hits `ANON_PACKS_PER_IP = 1` (lib/anon-quota.ts:43) and is answered with `demo_ip_used` → \"You've already used your free demo pack.\" (en.ts:1638) — for a demo they never saw. HANDOFF-CONVERSION.md:23 calls that exact sentence \"the most expensive sentence in the funnel and it is shown to someone whose click was paid for.\"",
    "fix": "Refund only on server-observed emptiness, which an abuser cannot exploit because it hands them nothing: lib/sse-relay.ts:25-33 already returns `kept`, and app/api/generate/route.ts:225-229 already bills on it. Pass the same `isKeptItem` predicate into /api/try's `relayTextDeltas` call (route.ts:291) and `await refundDemo(claim.attemptId)` inside the stream's `start` when `kept === false`. The comment's objection is to a client-asserted empty output; this is the server counting its own bytes.",
    "boss_note": "A stream that dies after the 200 burns the visitor's one lifetime demo and the retry then tells them they already used it. That is the worst possible experience for paid traffic and it costs the whole click. Make the quota reflect a completed demo rather than a started one, or make the failed attempt refundable - your judgement, but say which you chose and why in your report. Do not simply widen the quota; the anonymous limit exists on purpose."
   },
   {
    "id": "A22",
    "severity": 2,
    "title": "A visitor who arrives already sold has no route from /try to a price — /upgrade is session-gated and the demo page links only to Privacy and Terms",
    "evidence": "lib/protected-routes.ts:34 lists `\"/upgrade\"` in `PROTECTED_ROUTES`, so a signed-out visitor is bounced to /auth (app/loading-wrapper.tsx gate). The public pricing table lives at `/#pricing` (app/landing-page.tsx:1031 `<section id=\"pricing\" …>`), but /try's footer links only Privacy, Terms and Privacy choices (app/try/page.tsx:1554-1568) and its nav links only the logo to `/` and `loginPath()` (app/try/page.tsx:983, 990-996). No string on /try names a price: `eyebrow` (en.ts:1616) says \"no signup, no card\", `saveReassure` (en.ts:1650) says \"Free account. No card.\", and nothing says a paid plan exists.",
    "fix": "Add one link to the /try footer row beside Privacy and Terms — `<a href=\"/#pricing\">` with the existing `landing.nav.pricing` key (en.ts, already translated in all ten locales). A plain anchor rather than `Link` for the same reason the Privacy-choices link on app/try/page.tsx:1567 is one: the client router drops the hash. Zero fold cost — it is below the footer.",
    "boss_note": "A visitor who arrives already sold has no route from /try to a price: /upgrade is session-gated and the demo page links only to Privacy and Terms. Give them a route. It must be a quiet link, not a second CTA competing with the signup - the signup is what the campaign optimises on."
   },
   {
    "id": "A15",
    "severity": 3,
    "title": "The only honest proof the product owns renders on the landing page the ads never buy, and never on /try",
    "evidence": "The whole `growth.proof.*` block — en.ts:1712 `c1Body` (Recall Mode), the c2/c3 bodies for quiz-explain and weak-spots, and en.ts:1717 `honest: \"Stydra is new, so you won't find invented five-star reviews on this page. Try it on your own notes and judge it yourself.\"` — is rendered only in app/landing-page.tsx:975-1024. `grep -o 't(\"growth\\.[a-zA-Z.]*\"' app/try/page.tsx` returns `growth.try.*` keys and nothing else: /try renders no line of it. The three mechanism claims are literally true of shipped code (Recall Mode grading via app/api/grade, explanations via app/api/quiz-explain — which has no plan gate at all, so it is free — and app/weak-spots), so they cost nothing to show and invent nothing.",
    "fix": "Put two of the existing strings into the save panel in app/try/page.tsx, under `saveBody`: `growth.proof.attributionSub` (\"Retrieval practice and spaced repetition, built in\") and `growth.proof.honest`. Both are already translated in all ten dictionaries, both are already pinned to shipped features, and neither adds a claim. Do not carry `honestCta` across — \"Try it free — no account\" is wrong on the page they are already standing on.",
    "boss_note": "The honest proof the product owns renders on the landing page the ads never buy, and never on /try. Move or mirror it onto /try. Everything you move must stay literally true; if any part of that proof block is an unsourced number or an invented testimonial, report it in `noticed` and leave it behind."
   }
  ]
 },
 {
  "key": "money",
  "stage": 2,
  "files": "lib/capi.ts\nlib/purchase.ts\nlib/checkout.ts\nlib/funnel.ts\napp/api/events/route.ts\ncomponents/UpgradeWall.tsx\napp/deepdive/page.tsx\napp/podcast/page.tsx\napp/voice-tutor/page.tsx\ntests/*.ts covering the above\nYou may NOT write lib/i18n/dictionaries/** at all - two other fixers are in those files right now. You may also not write app/try/page.tsx, app/upgrade/page.tsx, app/privacy/page.tsx or app/pack/[id]/page.tsx. Every item below is fixable on the server side, which is where it belongs.",
  "items": [
   {
    "id": "A18",
    "severity": 3,
    "title": "The Lead — the one event the campaign optimizes on — reaches Meta with no `external_id`, although the route is holding a stable browser id when it builds the payload",
    "evidence": "app/api/events/route.ts:399 — `userId: typeof row.user_id === \"string\" ? row.user_id : null` is the only source of `external_id`. app/try/page.tsx:812-816 `reportLead()` returns early `if (accountId || …)`, so by construction every Lead is anonymous and `row.user_id` is always null. `row.anon_id` is right there — set by `rowFrom` at app/api/events/route.ts:174 from a value the browser has been keeping since its first page view (lib/funnel.ts:328-345) — and it is never passed. lib/capi.ts:245 `const external = hashId(identity.userId); if (external) out.external_id = [external];` therefore never fires on a Lead. `hashId` already exists at lib/capi.ts:145.",
    "fix": "Pass `anonId: typeof row.anon_id === \"string\" ? row.anon_id : null` through to `CapiIdentity` and, in `userData` (lib/capi.ts:229), emit `out.external_id` as the array of whichever of `hashId(userId)` and `hashId(anonId)` exist — Meta reads the field as an array of hashes and matches on any element, which is exactly what stitches the anonymous Lead to the signed-in CompleteRegistration from the same browser.",
    "boss_note": "This is the campaign's optimisation event, so it is the most valuable item you have. reportLead returns early when signed in, so every Lead is anonymous, row.user_id is always null - and row.anon_id is sitting right there unused. Hash it into external_id the way lib/capi.ts:145's hashId already does for other ids. Fix it in app/api/events/route.ts and lib/capi.ts ONLY; app/try/page.tsx belongs to another fixer this round. The boss judges this a severity 3, not the 2 it was filed as: Meta cannot stitch the lead to the registration without it, so the whole optimisation runs on a broken join."
   },
   {
    "id": "A17",
    "severity": 3,
    "title": "The events route rebuilds `_fbc` from an fbclid but never mints `_fbp`, so every CAPI Lead from a browser where fbevents.js is blocked or slow permanently loses the highest-weight non-PII match key",
    "evidence": "app/api/events/route.ts:235-236 — `const fbp = typeof body.fbp === \"string\" ? body.fbp.trim() : \"\"; if (FBP_SHAPE.test(fbp)) out.push({ name: \"_fbp\", value: fbp });` — the cookie is only ever *re-issued* from a value the pixel already wrote. The next branch (:239-250) does the opposite for the other cookie: when `_fbc` is absent it *creates* one from the fbclid via `synthesizeFbc`. So `body.fbp` stays empty forever if fbevents.js never ran, and lib/capi.ts:243 `if (identity.fbp) out.fbp = identity.fbp;` drops it from `user_data` on every relayed event. The relay identity at app/api/events/route.ts:396 reads `fbp: typeof body.fbp === \"string\" ? body.fbp : null`.",
    "fix": "In `keepMetaCookies`, when `FBP_SHAPE.test(fbp)` fails, mint one: `fb.1.<now>.<10 random digits>` — the same shape the regex on :211 already validates — and push it. Guard it on the request's own jar (`request.headers.get(\"cookie\")` has no `_fbp=`) as well as on the body, so a pixel that wrote its cookie in the gap between the beacon leaving and the response arriving is not overwritten with a second identity. fbevents.js reuses an existing `_fbp` rather than replacing it, so a server-minted value is the one both halves then send.",
    "boss_note": "_fbp is re-issued but never minted, so any browser where fbevents.js is blocked or slow permanently loses the highest-weight non-PII match key. Mint it server-side in Meta's documented format. Check what lib/funnel.ts already does with _fbp before you write a second, differently-shaped one."
   },
   {
    "id": "A11",
    "severity": 3,
    "title": "Every Purchase relayed to Meta reports the undiscounted list price while LAUNCH30 takes 30% off every first payment, so the campaign's ROAS reads 43% high",
    "evidence": "lib/purchase.ts:228 `value: PRICE_USD[report.plan],` — and `PurchaseReport` (lib/purchase.ts:162-177) has no amount field at all, so the webhook never reads the order total. Meanwhile `checkoutUrl` puts `params.set(\"checkout[discount_code]\", DISCOUNT_CODE)` on every checkout the app opens (lib/checkout.ts), with `DISCOUNT_CODE = … ?? \"LAUNCH30\"` and `DISCOUNT_PERCENT = … ?? 30`. /upgrade even says so out loud: `discountLine: \"First month {percent}% off — applied automatically at checkout.\"` (lib/i18n/dictionaries/en.ts:1154). So a Pro sale settles at $5.59 and is reported as $7.99. components/CheckoutLink.tsx:111 has the same literal for initiate_checkout.",
    "fix": "Add `amountUsd?: number` to `PurchaseReport` and have the Lemon Squeezy webhook fill it from the order total when the payload carries one; report `value: report.amountUsd ?? PRICE_USD[report.plan]` so a payload without a total still sends something. If the subscription payload has no total available, derive it from what the code already knows: `subscription_created` is a first payment, so `PRICE_USD[plan] * (1 - DISCOUNT_PERCENT / 100)` rounded to cents, and full price on renewals — guarded by the same `DISCOUNT_PERCENT` constant that turns the discount off.",
    "boss_note": "Every Purchase reports the undiscounted list price while LAUNCH30 takes 30% off the first payment, so ROAS reads 43% high. The value must be COMPUTED from lib/checkout.ts, never typed. Report what was actually settled. If the webhook payload carries the settled total, prefer it over anything recomputed."
   },
   {
    "id": "A4",
    "severity": 4,
    "title": "The purchase row carries no campaign, so the runbook's \"Checkout → paid\" query will report 0 purchases for the meta campaign even when the ad produced them",
    "evidence": "lib/purchase.ts:203-207 writes the only purchase row in the system: `admin.from(\"funnel_events\").insert({ event: \"purchase\", event_id: eventId, user_id: report.userId })` — no `utm_campaign`, no `utm_source`, no `anon_id`, no `path`. It is the only writer (`grep -rn \"event: .purchase\" app lib` → lib/purchase.ts:204 and the relay at :223 only). META-ADS-RUNBOOK.md:362-371 is the query the owner is told to judge the spend with: `select coalesce(utm_campaign, '(organic)') as campaign, count(*) filter (where event = 'initiate_checkout') as checkouts, count(*) filter (where event = 'purchase') as purchases ... group by 1`. Because `utm_campaign` is null on every purchase row, every purchase lands in the `'(organic)'` bucket; the `meta` row reads `checkouts: N, purchases: 0, pct: 0.0`.",
    "fix": "In lib/purchase.ts, before the insert at :203, read the buyer's own earlier attribution out of the table it is already in — `select utm_source, utm_medium, utm_campaign, utm_content, utm_term, anon_id from funnel_events where user_id = report.userId and utm_campaign is not null order by created_at asc limit 1` — and spread the result onto the purchase row. That is one extra service-role read on a webhook that fires a handful of times a month, it needs no new column and no new store, and it makes every existing group-by in META-ADS-RUNBOOK.md correct without editing a query.",
    "boss_note": "The purchase row carries no campaign, so the runbook's 'Checkout to paid' query reports 0 purchases for the meta campaign even when the ad produced them. Carry the campaign through. Do not edit META-ADS-RUNBOOK.md - if the query in it needs to change, report the exact replacement in `noticed` and the boss will land it."
   },
   {
    "id": "B19",
    "severity": 3,
    "title": "Opting out of measurement does not stop the purchase report to Meta: the two Meta cookies survive the opt-out, are read without a consent check at checkout, and the webhook relays them plus a hashed email, hashed name and account id to Meta anyway",
    "evidence": "app/privacy/page.tsx:116-119 (§13) promises \"From the moment you press it, no further report goes to Meta and no further row is written to our log from this browser\", and :111 promises EEA/UK visitors \"Until you accept, the Meta pixel is not loaded, nothing is sent to Meta\". The code has no such gate on the purchase path. lib/funnel.ts:213-227 `setConsent(\"denied\")` writes the cookie and the localStorage copy and touches nothing else — `_fbp` and `_fbc` are still in the jar. components/CheckoutLink.tsx:28 reads them unconditionally: `return { fbp: readCookie(\"_fbp\"), fbc: readCookie(\"_fbc\"), ua: userAgent() };`. lib/checkout.ts:135-136 puts them on the Lemon Squeezy URL as `checkout[custom][fbp]`/`[fbc]`. lib/purchase.ts:191-249 `reportPurchase` then calls `relayToMeta` with `identity: { email, userId, fbp, fbc, fbclid, userAgent, firstName, lastName }` — grep for `consent` in lib/purchase.ts returns nothing. lib/capi.ts:231-243 turns that into `em`, `external_id`, `fn`, `ln`, `fbp`, `fbc`, and lib/purchase.ts:228-229 adds `value: PRICE_USD[plan]`. The only other `relayToMeta` call site, app/api/events/route.ts:383, IS gated (route.ts:317). Privacy §12 at :309 additionally states those cookies are \"never [set] for anyone who has opted out or whose browser sends GPC\".",
    "fix": "Three small changes, all in the direction of less. (1) components/CheckoutLink.tsx:28 — return `{ fbp: null, fbc: null, ua: userAgent() }` unless `readConsent() === \"granted\"`. (2) lib/checkout.ts:126 — set one more custom field, `checkout[custom][consent]`, from `readConsent()` at click time, and in lib/purchase.ts:220 skip the `relayToMeta` block (keeping the `funnel_events` insert at :203, which is ours) when that field is not \"granted\"; the webhook has no other way to know, so the answer has to travel with the checkout. (3) In components/PrivacyChoices.tsx's decline handler and ConsentStrip's, expire `_fbp` and `_fbc` (`document.cookie = \"_fbp=; Path=/; Max-Age=0\"`) so §12:309 is true of the state and not only of the writing.",
    "boss_note": "Compliance and it is real: opting out of measurement does not stop the purchase report to Meta - the two Meta cookies survive the opt-out and are read without re-checking consent. Fix the CODE so the opt-out actually holds on the purchase path. Do NOT edit app/privacy/page.tsx or components/PrivacyChoices.tsx - the policy wording is another round's item and the control itself is correct. The pattern to match is already in the tree twice: lib/funnel.ts:441 and app/api/events/route.ts:317 both re-read consent before sending."
   },
   {
    "id": "A9",
    "severity": 3,
    "title": "/deepdive and /podcast now pass userId to UpgradeWall without email, so their checkouts stopped prefilling the buyer's address and lost the email match key",
    "evidence": "The only line either file gained in this round is `+          userId={userId}` — app/deepdive/page.tsx:364 and app/podcast/page.tsx:471 — and neither passes `email`, because neither page holds one: app/deepdive/page.tsx:55 and app/podcast/page.tsx:58 declare `const [userId, setUserId] = useState<string | null>(null);` and nothing else, set at :107 / :202 from `userData.user`. The same wall on app/voice-tutor/page.tsx:1280 reads `currentPlan={plan} userId={userId} email={userEmail}`. Passing userId is what breaks it: components/CheckoutLink.tsx:184 `if (userId) { const href = checkoutUrl(plan, userId, email, meta);` returns a plain anchor and short-circuits the session-reading `go` handler at components/CheckoutLink.tsx:156-181, which is the branch that used to fetch `user.email` itself. lib/checkout.ts:134 `if (email) params.set(\"checkout[email]\", email);` — with email undefined the param is simply omitted. components/UpgradeWall.tsx:70 `useFunnelOnce(\"upgrade_shown\", !alreadyPaying, { userId: userId ?? undefined, email: email ?? undefined })` therefore also reports an email-less upgrade_shown from those two pages.",
    "fix": "Add `const [email, setEmail] = useState<string | null>(null);` beside the existing userId state (app/deepdive/page.tsx:55, app/podcast/page.tsx:58) and `setEmail(userData.user.email ?? null);` beside the existing `setUserId(...)` (app/deepdive/page.tsx:107, app/podcast/page.tsx:202), then pass `email={email}` on both `<UpgradeWall>` calls — exactly the shape app/voice-tutor/page.tsx:1280 already uses.",
    "boss_note": "/deepdive and /podcast pass userId to UpgradeWall without email, so their checkouts stopped prefilling the buyer's address and lost the email match key. Restore the email. This is a regression, so find the commit-shaped reason it was dropped before you put it back - if it was dropped deliberately, say so and refuse the item rather than reintroducing whatever it was avoiding."
   }
  ]
 }
]

function brief(g) {
  const items = g.items.map((it, i) => (
    `\n--- ITEM ${g.key}-${i + 1} (id ${it.id}, severity ${it.severity}) ---\n` +
    `TITLE: ${it.title}\nEVIDENCE: ${it.evidence}\nPROPOSED FIX: ${it.fix}` +
    (it.boss_note ? `\nBOSS NOTE, which overrides the proposed fix where they disagree: ${it.boss_note}` : '')
  )).join('\n')
  return RULES +
    `\nYOUR FILES - the only paths you may write:\n${g.files}\n` +
    `\nNote file: ${SCRATCH}/round5-${g.key}.md\n` +
    `\nYOU HAVE ${g.items.length} ITEMS. Each was filed by a critic and survived three` +
    ` adversarial refuters, so the defect is real and the file:line is correct; what you` +
    ` still owe is judgement about the fix.\n${items}`
}

const stage1 = groups.filter((g) => g.stage === 1)
const stage2 = groups.filter((g) => g.stage !== 1)

let strings = []
if (stage1.length) {
  phase('Strings')
  strings = await parallel(stage1.map((g) => () => agent(brief(g), {
    label: 'fix:' + g.key, phase: 'Strings', schema: FIX_SCHEMA,
  })))
  log('Stage 1 done: ' + strings.filter(Boolean).length + '/' + stage1.length + ' agents returned')
}

phase('Surfaces')
const surfaces = await parallel(stage2.map((g) => () => agent(brief(g), {
  label: 'fix:' + g.key, phase: 'Surfaces', schema: FIX_SCHEMA,
})))
log('Stage 2 done: ' + surfaces.filter(Boolean).length + '/' + stage2.length + ' agents returned')

const reports = strings.concat(surfaces)
const dead = groups.filter((g, i) => !reports[i]).map((g) => g.key)

phase('Gate')
const gate = await agent(RULES +
  `\nYOUR FILES: anything in ${W} that you must touch to make the four gates green.\n` +
  `\nNote file: ${SCRATCH}/round5-gate.md\n` +
  `\nYou are the GATEKEEPER. Four fixers have just edited this tree in parallel.` +
  ` Run all four gates and make them green.\n` +
  `\nRules specific to you. (1) A fixer's change is presumed right: when a test` +
  ` fails, first ask whether the TEST's premise went stale, and if it did, update the` +
  ` premise with a comment saying why. Only revert a fixer when its change is` +
  ` actually wrong, and say so explicitly in your report. (2) NEVER delete an` +
  ` assertion or loosen a matcher to get to green - that is the one thing the owner` +
  ` has forbidden outright. (3) If two fixers edited the same lines and one is` +
  ` clobbered, restore the lost one rather than picking a winner. (4) Report the` +
  ` VERBATIM final output of all four gates. The boss reruns them and will compare.\n` +
  `\nWhat the fixers reported:\n` + JSON.stringify(reports.filter(Boolean)).slice(0, 30000) +
  (dead.length ? `\n\nTHESE FIXERS DIED and landed partial work - check their note files under ${SCRATCH}: ${dead.join(', ')}` : ''),
  { label: 'gatekeeper', phase: 'Gate', schema: FIX_SCHEMA })

return { reports: reports.filter(Boolean), dead_fixers: dead, gate }
