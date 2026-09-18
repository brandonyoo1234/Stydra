### product#1 [sev 4, effort S] A free pack is hard-capped at exactly 10 cards, so the first impression is thin

EVIDENCE: lib/plan.ts:78-82 PLAN_CARDS = {free:10, pro:25, max:Infinity}. app/api/generate/route.ts:92-97 then tells the model 'build exactly 10 flashcards — no more, no fewer' even for 80,000 characters of notes (MAX_NOTES_CHARS). Free ChatGPT will turn the same paste into 30+ cards. 25 of 37 users only ever saw this 10-card pack.

SUGGESTED FIX: Set PLAN_CARDS.free to 25, or give a user's first pack Pro's count: in cardTarget() use the pro value when the user has 0 packs. That adds about $0.01–0.02 output per pack. Keep the free limit on packs per month and tutor messages instead.

### risk#7 [sev 2, effort S] When a limit or plan check fails, the request is allowed, so a Supabase hiccup gives free users Max limits

EVIDENCE: lib/rate-limit.ts:205 makes planOf return null on any read error. :595 and :610-611 have enforcePlanQuota return null (allowed) when the count or the catch fails. :758 has enforcePlanFeature skip the gate when plan is null. :352-354 has meterRequest return 'ok' when the insert fails. lib/plan.ts:93-95 makes cardTarget(null) return PLAN_CARDS.max, so generate/route.ts:208 asks for an unlimited card count.

SUGGESTED FIX: On AI-cost routes, return 503 'try again' when the plan or count can't be read instead of allowing the request. At minimum, change cardTarget(null) to return PLAN_CARDS.free.

### activation#4 [sev 4, effort M] Onboarding captures only a username: no subject, goal or exam date, and the exam date is buried at the bottom of the pack page

EVIDENCE: app/onboarding/page.tsx:84-107 and 552-576: step 1 has one field, a username pre-filled from the email. Step 2 (:318-379) is a 4-feature list, a "Create my first study pack" button and DemoPackOffer. The only exam-date entry point is "Set exam date to get your study plan" (en.ts:1389), rendered after the study guide, concepts and flashcards (app/pack/[id]/page.tsx:2735-2753). So there is nothing to power reminders, deadline urgency or a personalised paywall.

SUGGESTED FIX: Replace step 2's feature list with one optional "When is your exam?" date field (plus an optional subject), saved to exam_dates or the profile, then go straight to /upload. Show the pack-page exam-date prompt right under the header when no date is set.

### activation#6 [sev 3, effort S] About 8 screens and taps from landing to the first card flip

EVIDENCE: Path: / -> /auth (email + password, app/auth/page.tsx:399-411) -> /onboarding username (app/onboarding/page.tsx:552-576) -> onboarding step 2 feature list (:318-379) -> /upload tab choice (app/upload/page.tsx:1116-1127) -> paste at least 200 characters (NOTES_MIN_CHARS, lib/notes-limits.ts:54) -> streamed generation with Sonnet 4.6, max_tokens 8000 (lib/ai-error.ts:60) -> ready panel (app/upload/page.tsx:1370-1420) -> pack overview -> tap Study.

SUGGESTED FIX: Cut two screens. After the username, router.replace('/upload') and skip the step-2 feature screen (keep DemoPackOffer as a link on /upload). Make "Start studying" open study mode directly (see the next finding).

### market#6 [sev 3, effort S] Onboarding asks nothing (no exam, no date) and ends on a username instead of an offer

EVIDENCE: app/onboarding/page.tsx:334-448 uses only accountCreated → youreIn → whatHappens → feat×4 → createFirst → noNotesHint → chooseUsername/packSaved → continue. Coconote went from 5 to 13-15 onboarding screens (personalisation questions) for +16% trial starts, and put the paywall before login (https://www.revenuecat.com/blog/growth/brett-zack-coconote-sub-club-podcast-2026/). Cal AI ran 61 onboarding paywall experiments (https://superwall.com/case-studies/cal-ai).

SUGGESTED FIX: Add two questions to onboarding: 'What are you studying for?' and 'When is it?'. Write the date through the existing saveExamDate (lib/profile.ts:516), which gives the reminder cron a reason to email. Then show the Pro offer framed against that date. No new tables.

### activation#13 [sev 2, effort S] The /upload file tab gives no hint that a photo of paper notes works

EVIDENCE: en.ts uploads.tabFile (line 1595) = "Upload file", next to "Paste notes" and "YouTube" (app/upload/page.tsx:1116-1127), although images are accepted (lib/upload-file-kind.ts:68). /try tells the same user "Notes on paper? Use a photo instead", and a phone user without typed notes stops at the 200-character paste minimum.

SUGGESTED FIX: Rename the tab to "Photo / file" (with a camera emoji) in all locales and add accept="image/*" hint text under it.

### activation#14 [sev 1, effort S] A new user's first creation screen opens with a "0 of 3" quota meter

EVIDENCE: app/upload/page.tsx:1061-1066 renders UsageMeter and LastFreePack above the creation form for all free users, including one with zero packs, framing the first action around scarcity.

SUGGESTED FIX: Render UsageMeter only when used >= 1.

### activation#15 [sev 1, effort S] The username step is pitched as a social feature at the moment the user wants their first pack

EVIDENCE: en.ts onboarding chooseUsernameSub: "This is how friends will find you on Stydra. Just one quick step." The screen blocks the path to /upload (app/onboarding/page.tsx:261 router.replace(next) only after it's submitted).

SUGGESTED FIX: Change the copy to "We picked a name for you - change it anytime" with the pre-filled name, and make Continue the obvious single tap (or auto-accept the freeNameFor name and let users edit it in settings).

### risk#12 [sev 2, effort S, OWNER] Free accounts get YouTube (Supadata) and vision extraction allowances that are not tied to the 3-pack limit

EVIDENCE: lib/rate-limit.ts:142 lets a free user make 60 youtube transcript calls a month, and :120 allows 30 'extract' calls, which include scanned PDFs up to 8 MB sent to Haiku vision (lib/vision-limits.ts:39). The routes apply only the rate limit, with no plan quota. Free signups are not throttled, so each new account adds another 60 Supadata calls.

SUGGESTED FIX: Lower free youtube to about 10 a month and free extract to about 10 a month (3 packs rarely need more). Check the Supadata plan's monthly credit allowance.

### product#11 [sev 2, effort S] Only basic Q/A cards: no cloze, no image occlusion, and diagrams are lost

EVIDENCE: generate/route.ts GenItem allows only question/answer cards. TEACHING_GUIDANCE asks for one-idea cards and about a third definition cards. lib/vision-extract.ts:26 transcribes text (handwriting included) but does not describe diagrams, so a labelled figure on a slide becomes no card at all.

SUGGESTED FIX: Cheapest step: add one line to TEACHING_GUIDANCE asking for some fill-in-the-blank questions ('The ___ converts…'). No new type or UI is needed. Add a line to the vision prompt: 'For diagrams, list each label and what it points to.' Skip image occlusion.

### product#15 [sev 2, effort S] Unit economics are fine, so don't cut quality to save cents

EVIDENCE: Estimates at list price (Sonnet 4.6 $3/$15, Haiku 4.5 $1/$5 per 1M tokens). A typical pack is about 4k in and 1.6k out, roughly $0.036. The worst case is 80k chars in (MAX_NOTES_CHARS) and 8000 out (generate/route.ts:200), about $0.18. Other calls: quiz ~$0.009, chat turn ~$0.01, grade ~$0.0006 per card (grade/route.ts:77-78), solve ~$0.01. Typical free user ≈ $0.10–0.20/mo; typical Pro ≈ $1–2/mo. Pro's theoretical worst case at fair-use caps (rate-limit.ts:114 generate 50/mo × FAIR_USE_HEADROOM.pro 3 at plan.ts:213, plus chat and grade) is about $45/mo, which only abuse would reach.

SUGGESTED FIX: No change. Keep FAIR_USE_HEADROOM as the abuse guard, and spend the margin on the free first pack (25 cards) and on Sonnet for /try instead of downgrading models.
