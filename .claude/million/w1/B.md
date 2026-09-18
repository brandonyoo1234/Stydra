### activation#1 [sev 4, effort S] /try -> signup -> claim ends on a thin 6-card pack and the user has to re-paste notes that were deliberately wiped

EVIDENCE: app/claim/page.tsx:222-232 inserts the claimed pack with study_guide: [] and key_concepts: [] plus only the 6 demo cards. app/try/page.tsx:770-782 calls savePendingPack(...) and then clearPendingNotes(), throwing away the pasted notes. The pack-page demo bridge (app/pack/[id]/page.tsx:2575-2593; copy en.ts:1565 "Paste or upload the same notes and Stydra builds you a full pack.") links to plain /upload, but app/upload/page.tsx:318-326 only restores notes when ?draft=try is present.

SUGGESTED FIX: Stop calling clearPendingNotes() when the pack is stashed; clear the notes only after a successful /upload generation. Change the bridge href to /upload?draft=try so the notes arrive pre-filled and the user gets a one-tap "Build the full pack".

### activation#2 [sev 4, effort S] The free /try demo is charged as 1 of the 3 free packs, so a claimed user hits the upgrade nudge after one real pack

EVIDENCE: app/api/generate/route.ts:148-161: on the first generation after signup, claimAnonPack(user.id, hashIp(...), existingAnonId(request), undefined, !carryFailed) folds the anonymous demo into api_usage, which is what lib/usage-month.ts counts toward the quota. So demo + rebuilding the same notes = 2/3 used, which meets NEXT_PUBLIC_UPGRADE_NUDGE_AT=2 (lib/upgrade-nudge.ts:74,87; components/LastFreePack.tsx). The landing eyebrow promises "One free pack - no signup, no card" (en.ts growth.try.eyebrow).

SUGGESTED FIX: Don't write the claimed demo into api_usage (keep the anon_try_usage row for abuse limits only), so a new account starts at 0 of 3. If a charge is kept for abuse reasons, exclude claimed demo rows from the quota and nudge counts.

### activation#11 [sev 2, effort S] The sample pack counts as "first pack", inflating built-a-pack and activation numbers

EVIDENCE: components/DemoPackOffer.tsx inserts the canned "Photosynthesis (sample pack)" (lib/demo-packs/en.ts:9) into packs and calls trackFirstPack(userId). The owner's "37 built a pack" / "25 built one pack" figures can include people who only clicked the sample, which would mask how many never made their own.

SUGGESTED FIX: Remove the trackFirstPack call from DemoPackOffer (or fire a separate sample_pack event), and exclude titles ending in "(sample pack)" when counting pack-makers.

### risk#3 [sev 3, effort S] One script can use up the /try demo pool, so real visitors are told the demo hit today's limit

EVIDENCE: lib/anon-quota.ts:43 allows 1 lifetime pack per anon cookie, but the client sets that cookie. Remove it and only DEFAULT_IP_PER_HOUR=25 (:109) and the rolling global cap DEFAULT_GLOBAL_PER_DAY=200 (:46, env override) remain. app/api/try/photo/route.ts:110 (claimDemoRead, lib/anon-quota.ts:352-397) draws from the same global pool with no cookie check at all. Both claims count before inserting (:363-392). A single IP hits 200 in 8 hours; 8 IPs do it in under an hour. After that, every visitor gets code demo_day_global (photo/route.ts:120-131), including the ad traffic planned for /try.

SUGGESTED FIX: Add a per-IP daily cap (for example 5 per 24h per ip_hash) next to the hourly check, lower IP_PER_HOUR to about 5, and send an alert whenever global_limit is returned so the owner can raise ANON_TRY_GLOBAL_PER_DAY.

### risk#11 [sev 2, effort S] A new signup can be charged one of their 3 free packs for a stranger's demo on the same IP

EVIDENCE: lib/anon-quota.ts:555-556: claimAnonPack looks for a demo by anon_id, then falls back to oldestUnclaimed(..., 'ip_hash', ipHash). generate/route.ts:161 runs this on every generate call. On campus Wi-Fi or carrier NAT, where most students are, the first pack a new user makes can claim someone else's demo and record an extra 'generate' usage row.

SUGGESTED FIX: Remove the ip_hash fallback and claim by anon_id only.

### live#10 [sev 2, effort S] About 6 seconds of a near-empty 'Building your pack… writing…' screen during the demo

EVIDENCE: On /try (mobile), after 'Get my 6 flashcards' the only feedback was 'Building your pack… writing…' and one skeleton for ~6s, then the page jumped to the results. /pdf-to-flashcards promises 'Cards appear as they're generated rather than after a spinner'.

SUGGESTED FIX: Show 6 skeleton cards with the notes' first detected heading as the pack title, plus rotating step text ('Reading notes → Finding key facts → Writing cards'). Or stream the cards if /api/try can already yield them.

### live#11 [sev 2, effort S] /try save box is a wall of text, and 'just an email and a password' ignores Google sign-in

EVIDENCE: After the pack on /try: heading 'Save my 6 cards — free.', a paragraph, the button 'Save my pack & keep studying', 'Free account. No card — just an email and a password.', a full plan/pricing note, a retrieval-practice paragraph, the 'no invented reviews' line, and 'This demo wrote 6 cards with a fast model...'. About 7 blocks around one button.

SUGGESTED FIX: Keep the heading, the button and one line: 'Free — Google or email, no card.' Move the pricing note and the model caveat behind a 'What's free?' disclosure.

### live#12 [sev 2, effort S] 'Get my 6 flashcards' stays active after the one allowed demo, and a second try hits a hard error

EVIDENCE: After generating on /try the textarea and button stayed enabled. lib/anon-quota.ts ANON_PACKS_PER_IP = 1 per cookie; app/api/try/route.ts:125 returns demo_ip_used 'You've already used your free demo pack...'. I didn't click it, to avoid spending on AI.

SUGGESTED FIX: Once a pack exists in state, replace the generate button with 'Make more packs free — create account' (signupPath('/claim')) rather than letting the visitor run into the error.

### product#6 [sev 3, effort S] /try showcases the cheap model (Haiku, 6 cards), not the product's Sonnet output

EVIDENCE: app/api/try/route.ts:45 DEMO_SYSTEM asks for 'exactly 6 flashcards', and :265-266 uses model: AI_MODEL (claude-haiku-4-5-20251001, lib/ai-error.ts:47) with max_tokens outputTokens(1300). The signed-in product uses AI_GENERATE_MODEL = claude-sonnet-4-6 (ai-error.ts:60). /try is the planned landing page for the next ads.

SUGGESTED FIX: Change model to AI_GENERATE_MODEL in app/api/try/route.ts:265, which moves the cost from about $0.007 to about $0.02 per demo at the 500/day cap. Then time notes-to-first-card, which was about 20s on Haiku. If it gets much slower, keep Haiku and raise the demo to 10 cards instead.

### live#1 [sev 4, effort M, OWNER] Demo pack can be lost at signup: localStorage-only pack plus email confirmation opens in another browser

EVIDENCE: lib/pending-pack.ts:81,189 stores the demo pack only in localStorage; app/try/page.tsx:2331 comment says it lives 'in this webview's localStorage ... and nowhere else'. app/auth/page.tsx:437-438 shows auth.checkEmail when the user has no email_confirmed_at (comment :430-435 implies confirmation is on). Google sign-in is hidden in IG webviews, so paid traffic uses email; the confirm link opens from the Gmail app in Safari/Chrome, where /claim finds no pack (app/claim/page.tsx:189-205). Resend/stydra.xyz mail is known to bounce at Gmail.

SUGGESTED FIX: In Supabase Auth > Providers > Email, check 'Confirm email' and which SMTP sends it. Simplest fix: turn confirmation off (or allow unconfirmed sign-in) so /claim runs in the same webview immediately. Otherwise POST the pending pack to the server before signUp and put its id in emailRedirectTo.

### live#3 [sev 4, effort M] The /try demo only shows flip cards and never demonstrates the 'teaches' difference the page sells

EVIDENCE: On https://stydra.xyz/try (mobile) 169 words of cellular-respiration notes gave 6 tap-to-reveal cards ('Cellular Respiration: ATP Production'), then went straight to 'Save my 6 cards — free.' No quiz, recall grading or tutor. The landing page's argument is 'Other apps generate. Stydra teaches.' / 'Reading your notes again isn't studying.'

SUGGESTED FIX: On /try, after the cards, add one 'Type the answer from memory' step on card 1 that grades the typed answer (reuse the app's existing grading call) before the save box, so the visitor feels the retrieval-practice difference before the account ask.
