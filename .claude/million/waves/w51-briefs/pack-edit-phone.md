# pack-edit-phone — a phone owner can edit a pack, and Save is reachable from any card

## Problem (verified on main bd379aa1)
- app/pack/[id]/page.tsx:3688-3689: the only caller of startEdits is
  `<button onClick={startEdits} className="btn-ghost px-4 py-2 text-sm hidden sm:block">`.
  Under 640 px there is no way to rename a pack or correct a card. The same file (:3716-3727)
  records the identical `hidden sm:flex` mistake being undone for Invite; the row is flex-wrap.
- In edit mode (:3534-3565) Cancel/Save share the title's flex row: auditor measured the title
  input at 191 px (en 390), 152 px (ko 320), 71 px (si 320) at a 30 px font.
- Save exists only in that header row: editing the last card of a 12-card pack leaves Save
  1285 px above the viewport at 1280x720; 37,745 px on a 180-card pack.
- Auditor shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51-packs/shots/ (pack-390-top.png, edit-mode-*.png).

## Who / cost
Every owner on a phone (the device the adverts buy). A wrong AI card or a bad title cannot be
fixed there at all; the student studies a card they know is wrong or stops trusting the pack.

## Fix (app/pack/[id]/page.tsx only)
1. Drop `hidden sm:block` from the Edit button; give it min-h-11 on phones like its neighbours.
2. In edit mode move Cancel/Save out of the title row into a bar that stays on screen
   (sticky/fixed bottom, above the phone tab bar: see .bottom-nav / .has-bottom-nav in
   app/globals.css:814-830 for the reserve, and the safe-area inset). Title input gets the full
   width. Keep the confirmCancel label swap, the disabled/saving state and put the writeError
   line with the bar so a failed save is seen where Save was pressed.
3. No new dictionary keys (pack.edit, pack.save, pack.saving, common.cancel, pack.cancelConfirm exist).

## Owned files
app/pack/[id]/page.tsx, tests/pack-editor-cancel.test.ts (only if its source scan pins the old
markup), one new test file tests/pack-edit-phone.test.ts.

## Reproduce before / measure after
Local production build, faked Supabase, headless Chrome. Before at 390x844: Edit has a 0x0 box.
After at 390x844 en and 320x568 ko and si: Edit visible, >= 44 px tall; pressing it shows a title
input >= 250 px wide at 320; scrolled to the last card of a 25-card pack Save is inside the
viewport and not under the tab bar, and does not cover the textarea being typed in; Save sends
one PATCH packs with the new title; Cancel after a change asks once; scrollWidth == viewport
width. A member (not owner) sees no Edit. Desktop 1280: Save visible while editing the last card.

## Tests that must fail on main
Source pin: the startEdits button's className carries no `hidden`; Save's button is not inside
the title's flex row (it sits in the pinned bar). Mutation: put `hidden sm:block` back -> red.

## Do not change
The delete box, Invite/Share logic, saveEdits' write (user_id-scoped PATCH), study/quiz
controls, any dictionary. Do not add "add card" or a delete shortcut here (dropped this wave).

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
