# pack-study-focus-and-outage — the pack study session keeps keyboard focus on the card, and Write mode during an outage says grade yourself

Size M (two S fixes that share `app/pack/[id]/page.tsx`). Base: main 112a1b29.
Do part A first; it is the stronger one.

## A. Focus after a rating (verified: no `focusIsLost` in the pack page)
Auditor's walk, production build, 1280x720, /pack/<id>, due session, Tab and
Enter only: reveal, Tab to Easy, Enter -> focus is on "Next ->" (the rating
row and the Prev/Next row reuse the DOM slot). Space, the key the card
advertises, then advances: 2/6 -> 4/6 with "1/6 rated". After Forgot focus
is on "<- Prev". After Got it `document.activeElement` is BODY inside an
aria-modal dialog. Nothing is announced. Code: card button :1193
(`key={current}`), key handler :850-860 (`isShortcutBlocked` swallows Space
on a focused button, so Space presses Next). /review already has the fix:
components/ReviewSession.tsx:662-686 with `focusIsLost`
(lib/review-session.ts:345).
Cost: every keyboard, switch or screen-reader student on the pack page,
which is where a first pack sends them. Cards are skipped unrated; the
schedule and the streak are wrong.
Fix, in StudyMode: a ref on the card button; an effect keyed on `current`
that, when the step really changed and either
`focusIsLost(document.activeElement, document.body)` or the active element
is the Prev/Next button inside the dialog (it only has focus because the
rating it replaced was unmounted), calls
`cardRef.current?.focus({ preventScroll: true })`; the same on `flipped`
turning true when focus is lost. Never take focus from Exit, the tutor's
field or an open explain panel. No new copy: the card's name is the
announcement.

## B. Write mode and Build my plan in an outage (verified)
:1482 a failed /api/grade sets `apiErrorMessage(r, t, "pack.gradeFailed")`,
which for `ai_unavailable` is "Try again in a moment", not the screen's own
"Couldn't grade that - compare with the model answer below." :3001 a failed
/api/study-plan is drawn as the plan itself. Every outage line shipped says
saved cards still work; this contradicts it on every card.
Fix: at :1482, when `isAiOutageCode(r.code)`, use `t("pack.gradeFailed")`
and remember the code so one `AiDownNote` (`errors.aiDownShort`) is drawn
under the feedback via `useAiDown`; at :3001 keep the code and draw the same
note under the plan pane's failure, and do not store the failure as a saved
plan. Existing keys only. The page already imports `useOfferClear` (:84);
add `isAiOutageCode, useAiDown` and ask health only after an outage code.

## Owned files
- app/pack/[id]/page.tsx
- tests/pack-study-focus.test.ts (new; a sibling of
  tests/review-reveal-focus.test.ts, which stays as it is)
- tests/pack-grade-outage.test.ts (new)

## Reproduce before / measure after
A: the walk above. After: `activeElement` after each of Forgot / Got it /
Easy is the card button named "Question ...", Space flips it, and a Tab +
Enter-only run ends with rated == cards. A mouse click on a rating paints no
ring; keys 1/2/3, arrows and the finish (focus on the "Session complete"
h2) are unchanged; with the tutor field focused nothing is taken.
B: /api/grade answered in-page with 502 `ai_unavailable`, health 503: the
feedback is the compare-with-the-model-answer sentence, the three self-grade
buttons are there, one `[data-ai-down]`; pressing one writes one
card_progress row to the fake. /api/study-plan the same: failure plus note,
nothing in the saved-plan store. Health 200: no note. A quota refusal: its
own sentence, no note, no health request.

## Tests that must fail on main
- pack-study-focus: the pack session imports `focusIsLost`, focuses the card
  on a step change and on reveal with `preventScroll`, and treats a focused
  Prev/Next as lost. Mutation: delete the step effect.
- pack-grade-outage: an outage code picks `pack.gradeFailed`; the note is
  drawn from `useAiDown` behind `isAiOutageCode`. Mutation: restore
  `apiErrorMessage` for the outage branch.
Restore each mutated file by shasum.

## Do not change
- Sharing, Stop sharing, invite links, the Pro offers and `useOfferClear` at
  :215, the editor, lib/review-session.ts, components/ReviewSession.tsx,
  lib/use-ai-health.ts, the dictionaries.
- This file is read by many source tests: run every test that names
  `app/pack/[id]/page.tsx` (`grep -l 'pack/\[id\]/page' tests/*.ts`), plus
  status-announced, pricing-truth and tsc/eslint, before handing over.
- Hard rules: fake Supabase, kill switch, /api/grade and /api/study-plan
  answered in the page, no production browser.
