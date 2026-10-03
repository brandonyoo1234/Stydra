# upload-offer-year-and-text — /upload's Pro offer: sell the year, say only what is true; and read .txt/.md notes

Size M (two independent parts in one file; land them as two commits). Base: main d174a79 / HEAD 530f951.

## Part A — the post-save Pro offer (money: free -> paid)
Evidence (verified):
- app/upload/page.tsx:2908-2951 `{offersUpgrade && !firstFreePack && (...)}` draws t("upload.proWouldMake",{count:PLAN_CARDS.pro}),
  a monthly `<CheckoutLink plan="pro" ... surface={SURFACE}>` (SURFACE="upload_offer", :122) and `<CheckoutTrust className="mt-2" plan="pro" />`.
  No YearlyAlt; the page never imports it. Every other in-app offer has it (UpgradePrompt, LastFreePack, UpgradeNudge, pack ProOffer,
  UpgradeWall, home, settings, profile). Yearly is live in prod (YEARLY_AVAILABLE, lib/checkout.ts:62). Held back in w39 only for a file conflict
  (.claude/million/waves/dropped.md).
- Truth: offersUpgrade (:896) ignores the pack's size. "Pro would have made 25 cards from these notes" (en.ts:596-598) is drawn on a 6-card
  thin-notes pack and on a topic pack with no notes. The pack page's ProOffer only claims cut cards when `cards === PLAN_CARDS.free`
  (app/pack/[id]/page.tsx:256-262). A false purchase claim next to a buy link is a refund case.
Who: every free student saving any pack after their lifetime-first (the most frequent in-app paid surface).
Fix:
1. Import YearlyAlt; render `<YearlyAlt surface={SURFACE} userId={userId} email={userEmail} className="... relative tap tap-tall-under block w-fit text-sm underline underline-offset-4" />`
   between the sentence's </p> and <CheckoutTrust>. Choose margins so its tap region does not overlap the `relative tap` monthly link (grow CheckoutTrust's mt if needed).
   The capture-phase stashAtCheckout handler (:841-848) already keeps the draft for any checkout href — confirm it covers the yearly href.
2. Gate the sentence: draw proWouldMake only when the saved deck has exactly PLAN_CARDS.free studyable cards AND it was not built from a topic
   (`builtFromTopic.current`, :1146/:1680). Otherwise keep the checkout link with a neutral lead (an existing key, e.g. pack.offer.title/body — check what reads well),
   or no sentence. Put the rule in a small pure exported helper (e.g. in lib/, new file you own) so it is unit-testable. No new keys unless unavoidable (then all ten).
   Do NOT change upgrade_shown's gate (:921) — the offer is still shown.
Tests: add app/upload/page.tsx to HOSTS and ABOVE in tests/yearly-alt.test.ts (surface "upload_offer", primary 't("common.upgradeProFirst"',
ABOVE [{tag:"CheckoutLink", marker:'t("common.upgradeProFirst"'}]); the regex wants `email={email}` (:121) — loosen it to accept `email={userEmail}`
rather than renaming the page's variable. tests/yearly-alt-on.test.ts does not enumerate hosts (checked). New unit test for the gate helper
(10 cards notes -> claim; 6 cards -> no claim; topic -> no claim) plus a source pin that the page uses it.

## Part B — .txt / .md notes files (activation: first own pack)
Evidence (verified): lib/upload-file-kind.ts:37-68 DOC_EXTS = pdf,pptx,docx; UPLOAD_ACCEPT omits text, so the picker greys .txt/.md.
uploadFileKind returns null -> sortPicked (lib/picked-files.ts:88-95) "unsupported" -> acceptFiles (app/upload/page.tsx:1319-1335) shows
uploads.unsupported listing IMAGE formats for a plain text file. Drop handler only on the drop zone (:2659).
Fix: TEXT_EXTS = ["txt","md","markdown"] + `isTextNotes(f)` (extension, or type text/plain|text/markdown) in lib/upload-file-kind.ts; add to UPLOAD_ACCEPT.
In acceptFiles, before sortPicked: if exactly the picked selection is text notes (one file; if several, take the first and say nothing new), `await file.text()`,
cap at MAX_NOTES_CHARS (lib/notes-limits.ts) the way the page already handles over-long notes, setMode("text"), close the topic door, put it in the box
(append with a blank line if the box has text), clear any error, and return — no POST, no extract. lib/picked-files.ts: text files are neither doc nor photo,
so text mixed with photos/docs still refuses as "mixed" (not "unsupported"). Respect pickSeq ordering.
Tests: extend tests/picker-places-what-it-offers.test.ts (picker list == kind list, now with text); unit tests for isTextNotes and the mixed case in
tests/picked-files.test.ts if needed (you own those two test files' changes).

## Owned files
app/upload/page.tsx, lib/upload-file-kind.ts, lib/picked-files.ts, the new gate helper file, tests/yearly-alt.test.ts,
tests/picker-places-what-it-offers.test.ts, tests/picked-files.test.ts, new tests/upload-offer-truth.test.ts.

## Reproduce before / measure after
- `grep -c YearlyAlt app/upload/page.tsx` = 0 before.
- Local prod build with NEXT_PUBLIC_CHECKOUT_PRO_YEARLY set to a dummy variant id and a FAKE Supabase (scratchpad/fv/h/fake.mjs is a model;
  kill switch on every non-127.0.0.1 request; intercept /api/generate in the page — never call it): free plan, not first-ever pack.
  390x844: after a save with a 10-card stream, the year line sits under the Pro link, href carries the yearly variant, funnel POST surface upload_offer_yearly;
  elementFromPoint at each link's centre hits that link. With a 6-card stream: no "Pro would have made" sentence, checkout link still there.
- Drop `new File(["# Cells\n..."], "notes.md", {type:"text/markdown"})` on the zone: before = unsupported alert; after = text tab with the text, 0 requests to /api/extract-*.
- Mutants (shasum backup, byte-for-byte restore): delete the <YearlyAlt/>; make the gate always true; remove the text branch — each must fail a test.
Tests that must fail on main: the extended yearly-alt host test, the gate test, the text-picker test.

## Do not change
The firstFreePack branch (:2903) and its sentence; upgrade_shown semantics; quota_packs_free handling (:1788); the save/extract paths; CheckoutLink itself.
Run the four AGENTS.md checks; heavy steps behind `flock .../scratchpad/heavy.lock`.
