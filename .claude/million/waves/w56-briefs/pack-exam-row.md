# pack-exam-row — the pack's first screen says nothing about a set exam date

## Problem (verified on main 1bce788a)
- app/pack/[id]/page.tsx:4274 draws the top row only while `!examDate`
  (`{!editMode && userId && !examDate && !(isSample && examIntentHeld) && (`).
  Its comment (:4271-4273) says "once a date is set this row has nothing left to ask".
- The only `<ExamPill>` on the page is :4838, inside the Study plan section
  (heading :4805, `planHeadingRef`), below the guide and every card. The page's
  own comment (~:2101) measures that as 3,255 px down on an 8-card pack at 390x844.
- components/ExamPill.tsx:9 documents the pill as "again at the top of that pack". It is not.
- `daysLeft` / `isUrgent` / `examOver` are already computed at :3528-3545.

## Who and cost
Every student who set an exam date (onboarding asks; the row asks again): the
most committed cohort. After saving, the first screen is identical to a pack
with no exam: no countdown, no urgency colour, no way to the plan without
scrolling past every card. An exam that is over is only visible at the foot.

## Fix
Directly after the `!examDate` block (closes ~:4294) add a sibling:
`{!editMode && userId && examDate && ( <div className="mb-6 flex flex-wrap items-center gap-3"> <ExamPill daysLeft={daysLeft} /> <button …>{t("pack.studyPlan")}</button> </div> )}`
- The button (btn-ghost, min-h-11) scrolls `planHeadingRef.current` into view
  with `scrollBehavior()` and focuses it with `{ preventScroll: true }`, the same
  two lines the `followDateToPlan` effect runs at :2117-2123. Factor one small
  function both call if that is clean.
- Existing keys only (`exam.*` inside ExamPill, `pack.studyPlan`). NO dictionary change.
- Update the two comments that say the row has nothing to show (:4271-4273 and the
  one above the plan section ~:4796).

## Owned files
- app/pack/[id]/page.tsx
- tests/pack-exam-date.test.ts

## Must not change
- The guard string at :4274 byte-for-byte: tests/pack-exam-date.test.ts:127-131 pins it.
- Anything else in this file. Out of scope here: Edit's aria-busy wait, the two
  buttons dealing one session, the Export call (:3196), the "Remove 2" aria-label.
- lib/export.ts, app/dashboard, app/share (other w56 items own them).

## Tests that must fail on main
Add to tests/pack-exam-date.test.ts (source tests, as the file already does):
- a block guarded on `!editMode && userId && examDate &&` sits after the ask row
  and before the share card, and contains `<ExamPill daysLeft={daysLeft} />`;
- its button reaches `planHeadingRef` (scrollIntoView + focus preventScroll);
- `<ExamPill` now appears twice in the page.
Mutation: delete the new block; the new tests fail. shasum backup, restore byte-for-byte.

## Reproduce before / measure after
Before: `grep -c '<ExamPill' 'app/pack/[id]/page.tsx'` is 1.
After, local build + fake Supabase returning one exam_dates row, 390x844 and 320x568:
pill `getBoundingClientRect().top < innerHeight` for dates +10d, +2d (amber),
today, -1d (red); pressing the button puts `document.activeElement` on
`#pack-study-plan-title`; with no exam row the ask button is unchanged; edit mode
draws neither; no horizontal overflow at 320 in en, ko, si.
Run: `npx tsc --noEmit`, `npx tsx --test tests/pack-exam-date.test.ts tests/answer-announced.test.ts tests/session-next-steps.test.ts`, eslint on the two files.
