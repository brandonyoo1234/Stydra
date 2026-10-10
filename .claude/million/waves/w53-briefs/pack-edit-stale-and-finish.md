# pack-edit-stale-and-finish (M) — the pack page, one owner

Main: d75ac8f3 (+ script commit 1e7c9f46). All line numbers are `app/pack/[id]/page.tsx` unless named.
Five changes in priority order. 1 and 2 are the item; 3–5 are small riders. If time runs out, cut from the bottom and say so.

## 1. A stale open pack page wipes edits made on another device (the core)
Evidence: `startEdits()` :2815 snapshots the state loaded at mount; `saveEdits()` :2846-2885 writes all four columns
unconditionally (`.update({ title, study_guide, key_concepts, flashcards }).eq("id").eq("user_id")`). The audit walked it
with two browser contexts: device B corrects card 3 and saves; device A (page open since before) renames the title only
and saves; the row's card 3 is back to the old text, no warning anywhere. Since w51/w52 editing works on a phone, so
phone + laptop is a normal path. Cost: silent loss of the student's own corrections before an exam.
Fix:
- New `lib/pack-edit.ts`: pure `changedColumns(before, after)` returning only the columns that differ from the
  `beforeEdits` snapshot (keys `title`, `study_guide`, `key_concepts`, `flashcards`). `saveEdits` sends only those;
  nothing changed = no request, close the editor.
- `startEdits` re-reads the four columns (one select by id) before opening and opens the editor on the current row
  (set state and `beforeEdits` from it). If the read fails or is slow (cap it, ~3 s), open on what is on screen as today.
  Do not reorder or drop cards in a way that breaks `card_index` progress keys (:382, :662).
- Keep `wroteNothing`, the `user_id` filter, staying in edit mode on failure, and `cancelEdits` as they are.

## 2. The pack study finish never says the day counted
Evidence: summary block :899-950 draws heading, tally, `pack.focusNext`/`pack.perfectRun`, no streak line.
`readFinishStreak`/`finishStreak` are used only by components/ReviewSession.tsx (:639, :780, :842-868). The pack overlay
is the first finish every new account sees (signup → onboarding → upload → this overlay). `logStudySession` at :2603 is
fire-and-forget, so the page does not know whether today's row landed.
Fix: keep the promise of the rating's `logStudySession` (the quiz page does this with `studyLogged`, app/quiz/[id]/page.tsx:151-169,
:659-667); when the summary shows with `passDone` and at least one rating, and the day is known recorded, call
`readFinishStreak(supabase, userId)` once and draw one line under the sub-heading via `finishStreak()` (lib/study-fx.ts:191)
with the existing keys `review.streakDays` / `review.streakSafe` / `review.streakBack`. Reserve the line's room (invisible
sizers, as ReviewSession :844-851) so nothing shifts. Day not recorded or unknown: draw nothing. Paused panel: nothing.
No new copy keys. Do not edit components/ReviewSession.tsx (another item owns it); read it only.

## 3. Editor save error cannot be dismissed
components/PackEditBar.tsx:53-55 draws `error` as a bare `<p role="alert">`; outside edit mode the same `writeError` has
an X (:3463-3464). Give PackEditBar an `onDismiss` prop: a row with the sentence and a 44 px X labelled `common.close`
(existing key); the page passes `() => setWriteError(null)`. tests/pack-edit-phone.test.ts must stay green (bar placement).

## 4. Typed-tutor button shows no allowance
:3686-3698 draws only `pack.tutorTyped`; the voice link :3733-3737 draws `pack.tutorFreeReplies` when
`plan === "free" && PLAN_CHAT_QUOTA.free > 0`. Add the same span inside the typed button (it already wraps).

## 5. A date answered on the sample lands on an unrelated next upload
:2653 `if (isSample) saveExamIntent(userId, date)`; `ownsOtherPack` is in state (:2478). Change to
`isSample && ownsOtherPack === false`. Leave the `examIntentHeld` read alone unless a test shows it wrong.

## Owned files
app/pack/[id]/page.tsx, components/PackEditBar.tsx, lib/pack-edit.ts (new), tests/pack-edit-stale.test.ts (new),
tests/pack-finish-streak-line.test.ts (new), tests/pack-edit-phone.test.ts, tests/pack-editor-cancel.test.ts,
tests/tutor-not-padlocked.test.ts, tests/exam-intent.test.ts. No dictionary changes.

## Tests that must fail on main
- `changedColumns`: title-only edit → `{ title }` only; untouched columns never included; no change → empty. (No such
  function on main.) Mutation: return all four → red.
- Source pins: `saveEdits` builds its update from `changedColumns`; `startEdits` selects the row before `setEditMode(true)`;
  the summary calls `readFinishStreak` and uses `review.streak*`; PackEditBar has `onDismiss`; :2653 is gated on `ownsOtherPack`.

## Reproduce before / measure after (harness: production build, fake Supabase, kill switch)
Two contexts on one pack, en 390x844: B edits card 3 and saves; A (already open) presses Edit → must show B's card; A
renames only → the PATCH body has `title` alone and the fake row still holds B's card. Finish a 12-card pass with 4 prior
study days in the fake: the overlay reads the 5-day line (en, ko 320x568), nothing when the study_sessions POST is failed,
no layout shift when the number lands. Forced PATCH failure: the X removes the sentence, Save stays pressable.

## Do not
Add "Add a card" (dropped again; it needs a new key in ten dictionaries). Touch ReviewSession, the quiz page, /upload.
Change what Cancel asks. No DDL.

## Rules for every w53 item
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch failing every non-local request before Chrome starts. No production writes, no /api/generate or /api/try through a server, no production page in a browser, no cron/push/email, no Lemon Squeezy/Meta/Vercel env/DDL, no live Anthropic calls, never print secrets, never push. Mutation-test with a shasum backup and restore byte-for-byte.
Machine: up to sixteen siblings build at once. Iterate with `npx tsc --noEmit` and `npx tsx --test tests/<name>.test.ts`; build with `NODE_OPTIONS=--max-old-space-size=3072`, retry after two minutes if it dies of memory; headless installed Chrome with its own --user-data-dir and a debugging port from your range.
