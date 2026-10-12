# share-saved-copy-remembered — a shared pack already saved offers "Open my copy", not a second Save

Size S/M. Base: main 112a1b29.

## Problem (verified on main)
`app/share/[share_id]/SharePackView.tsx:237` keeps `savedId` only in
component state (`setSavedId(data.id)` at :555, then the push to
/pack/<id>). The docblock at :503-507 assumes "within a visit the button
turns into a link to the copy", but the save navigates away at once, so the
link (:873-874, `share.openMyCopy`, already in ten locales) is never seen,
and Back or reopening the link from the chat remounts with `savedId` null.
Auditor's walk as a free student at 390x844: /share/<id> -> Save to my
packs -> /pack/9000 -> Back -> "Save to my packs" again -> press ->
/pack/9003; /dashboard lists two packs of the same name, count and date.
The same after a sign-up from the link: the auto-save makes one copy, the
link reopened from the chat makes another. Shots:
scratchpad/w58/share/shots/dup-after-back.png, dup-dashboard.png.

## Who and cost
Any referred student who saves a shared pack and presses Back, or opens the
link again from the group chat, which is where the link lives. Two
identical packs, study progress split between them, on the first thing a
referred student does. On the free plan a duplicate also eats a pack slot
if there is a pack cap (check lib/plans or the upload gate and say).

## Fix (no column, no migration)
- In `save-intent.ts`, beside `claimAutoSave`: `rememberCopy(storage,
  shareId, userId, packId)` and `recallCopy(storage, shareId, userId)`,
  localStorage, one key per share id and user id, every call in try/catch,
  never throwing, never returning another user's copy. Follow the scoped-key
  convention (`scopedKey` / `ownsKey`, see tests/user-scope.test.ts and its
  key census at :72; register the new prefix there as PER_USER).
- In `SharePackView.tsx`: call `rememberCopy` where the save lands (both the
  pressed save and the auto-save after sign-up). For a signed-in non-owner,
  once who is reading is settled, `recallCopy`; confirm the pack still
  exists with one `select id` on packs filtered by id and user (RLS already
  limits it; bounded, `.maybeSingle()`), then `setSavedId`. A deleted copy,
  a failed read or a thrown storage falls back to Save and forgets the key
  only when the read said "no row" (a failed read is not "deleted").
- While the check is in flight keep the panel's room so nothing jumps
  (w34/w43 pinned the panel's layout and first paint: read
  tests/share-first-paint.test.ts first). Do not block Save for long: if
  the read has not answered in about 2 s, show Save.
- Update the docblock at :498-510 to say what is now true.
No dictionary change.

## Owned files
- app/share/[share_id]/SharePackView.tsx
- app/share/[share_id]/save-intent.ts
- tests/shared-pack-save.test.ts
- tests/user-scope.test.ts (the one census row)

## Reproduce before / measure after
Local production build, fake Supabase, free student, 390x844. Before: the
walk above ends with two packs rows. After: Back shows "Open my copy"
linking to the first copy, and no second POST to packs is made (count the
fake's inserts: 1); reopening the link in a new tab the same; deleting the
copy and returning shows Save again; a second account in the same browser
sees Save; signed out sees the sign-in door as today; the owner sees what
the owner saw. With localStorage throwing (stub) the page works and Save
behaves as on main. No layout shift in the panel between first paint and
the recall (measure the button's top across frames, en and si, 320 and 390).

## Tests that must fail on main
In tests/shared-pack-save.test.ts: remember/recall round trip; another
user's id or another share id recalls nothing; a throwing or absent storage
returns null and does not throw; a non-numeric stored value is ignored; the
view calls `rememberCopy` in the save path and `recallCopy` before offering
Save. Mutation: drop the user id from the key; the cross-user test fails;
restore by shasum.

## Do not change
- The insert's shape, `claimAutoSave` and the save-intent param helpers'
  behaviour, the share route, the sign-in doors, the dictionaries,
  app/invite/** (another item), app/pack/[id]/page.tsx (another item).
- Guards: tests/share-*.test.ts, tests/shared-*.test.ts,
  tests/status-announced.test.ts, and the unbounded-read scan (the new
  select must be bounded and by id). tsc, eslint.
- Hard rules: fake Supabase only, kill switch, never write production data.
