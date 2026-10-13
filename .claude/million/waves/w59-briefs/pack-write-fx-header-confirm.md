# pack-write-fx-header-confirm — the pack page: Write mode gets the study feedback, both session headers fit a 320 px phone, Stop sharing and New link ask twice

One file, three independent changes, three commits in this order (if time runs out, ship what is done; each stands alone).
All line numbers are main 8725da3e, `app/pack/[id]/page.tsx` (5,123 lines).

## 1. Write mode (RecallMode, :1344-1790) has no feedback at all
Evidence (read on main): progress bar :1599-1602 is a bare `<div className="h-full">` (StudyMode's at :998-1001 is
`study-fx-under` + `study-fx-fill` + RatingFlourish); card wrapper :1681 `<div key={current} className="w-full max-w-xl">`
(StudyMode :1232 has `study-fx-card-in`); verdict panel :1715 plain; finish icon :1606 has no `study-fx-land` (StudyMode :1030);
no StreakBadge (StudyMode :1260), no halfway/last-card line (StudyMode :940, :966-990). Auditor's walk: 22 graded cards, 0
elements with a `study-fx-*` class in the dialog, getAnimations() = only `splashRise`; shots in scratchpad/w59fun/shots/write-*.png.
Who: every student who picks Write on a pack, on every card. It is the mode with the most effort and the only one of four
study surfaces where a correct answer is met by a static word. Owner's standing ask (animation for a correct answer).
Fix, reusing what exists, NO new CSS (all classes are inside the reduced-motion query, app/globals.css ~:1005-1090):
- `study-fx-fill` on the bar; `study-fx-card-in` on the keyed card wrapper; `study-fx-land` on the finish icon.
- Verdict panel: `study-fx-reveal`; for `correct` the pop/draw tick the quiz uses, for `incorrect` the shake (read
  `optionFx` in lib/study-fx.ts and the quiz page for the exact class pairs). `partial` and ungraded (`verdict: null`) get reveal only.
- `<StreakBadge run={…} live labelKey="review.inARow" />` fed by a run over the verdicts in order: correct continues, partial /
  incorrect / ungraded resets. Add a small pure helper to lib/study-fx.ts (e.g. `verdictRun`) if `correctRun` does not take that shape.
- The halfway / last-card line from `deckMilestone` (lib/study-deck.ts:313) in the right-hand slot, laid out as StudyMode's
  grid cell so the header does not shift. The existing `{tally.correct} ✓` must stay readable (keep it; milestone replaces it only while shown, as StudyMode does with the count).
Must not delay Next (nothing awaited), must not move the textarea, verdict live region (:1707 `role="status"`) stays one region.

## 2. Session headers collide at 320 px (StudyMode :948-950, RecallMode :1584-1586)
`flex items-center justify-between px-6 py-4` with no gap; Exit is `btn-ghost px-4 py-2 text-sm` with no nowrap. Auditor measured
at 320x568 in de, si, es, fr, pt, ja (fr also 360x740): Exit wraps to two lines (52 px high), 0 px between the three blocks,
rating row bottom at y=573 on a 568 screen. Shots: scratchpad/w59of/shots/hdr.de.320.png, hdr.fr.320.png.
Fix, classes only on both rows: `gap-3` on the row; Exit `shrink-0 whitespace-nowrap px-3 sm:px-4`; middle column `min-w-0 text-center`;
right slot `shrink-0` (+ `whitespace-nowrap` on its lines). Keep the right slot's sizer grid exactly as it is.

## 3. Stop sharing (:4492) and New link (:4632) kill a posted link in one tap
`onClick={() => void stopSharing()}` writes share_id null at once (:3375); `onClick={generateInviteLink}` replaces the invite.
Leave pack (:4320-4334) and Remove member (:4564-4582) already use `pressConfirm`/`isArmed` (lib/confirm-press.ts) with a Cancel.
Fix: `confirmStopShare`, `confirmNewLink` (and Revoke invite :4640 the same way) as `Armed<…>` beside :2233-2235; first press arms
(label `t("common.confirm")`, colour #F87171), a Cancel beside it as at :4333/:4581, second press after CONFIRM_SETTLE_MS acts.
Disarm on success, on failure and when the share/invite panel closes. The FIRST "Generate invite link" (:4605, nothing to lose) stays one press. No new copy.

## Owned files
app/pack/[id]/page.tsx · lib/study-fx.ts · tests/study-fx.test.ts · tests/share-revoke.test.ts · one new test file if you want (e.g. tests/recall-feedback.test.ts)

## Reproduce before / measure after (local build, fake Supabase, /api/grade answered by your fake)
- Write mode, en 390x844 and ko 320x568: before `dialog.querySelectorAll('[class*=study-fx]').length` = 0 after a correct grade; after: tick
  animation on correct, shake on incorrect, badge at 3 and 5 in a row with sparks, halfway at card 11 of 22; with prefers-reduced-motion
  emulated getAnimations() empty and the badge text still shown. Tap-to-next under 50 ms.
- Headers, de and fr at 320x568, fr at 360x740: Exit one line 44 px, gaps >= 12 px, rating row bottom <= innerHeight; en unchanged.
- Sharing: one press of Stop sharing sends no PATCH and reads Confirm; Cancel restores; two presses send exactly one PATCH share_id null. Same for New link (no invite write on first press).

## Tests that must fail on main
- Source pins (use tests/strip-comments): RecallMode's bar has `study-fx-fill`, wrapper `study-fx-card-in`, a StreakBadge inside RecallMode; neither
  Stop sharing's nor New link's onClick reaches stopSharing/generateInviteLink without `pressConfirm`; both header rows carry `gap-3` and a nowrap Exit.
- Unit for the verdict-run helper (correct,correct,partial,correct → 1; ungraded resets). Mutants: call stopSharing on first press; count partial as a hit.

## Do not change
ProOffer / `useOfferClear` / `markOfferSeen` in this file (another item changes lib/use-ai-health.ts; leave the offer code alone). The card editor,
the grade request, onRate semantics, any dictionary, app/globals.css. Lean wave: tsc + your test files + eslint on touched files; no full build/suite.
Hard rules: Supabase in .env.local is PRODUCTION, every harness request goes to your fake with the kill switch on; no /api/generate, no live model call, never push.
