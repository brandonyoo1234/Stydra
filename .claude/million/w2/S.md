# S: Exam-aware scheduler

Goal: never schedule a card past the student's exam. Clamp the next-review interval to `max(1, floor(daysUntilExam/2))` while an exam is in the future, so "all clear" can't appear days before it.

Finding: retention#10 (MILLION-PLAN.md:477).

## Schema verdict
Code-only. It reads the existing `exam_dates(user_id, pack_id, exam_date)`, which is unique per (user_id, pack_id) per db/one-row-per-key.sql:44 and is already read by the pack page and dashboard. It writes the existing `card_progress.next_review`. No new table, column, policy or env var.

## Files and design

1. lib/spaced-repetition.ts:52 `getNextReviewDate(ease, reviewCount, now)` and ~:104 `gradeCard(ease, priorCount, now)`.
   - Add an optional trailing `examDate?: string | null` to both. It is last so existing positional calls (tests pass `now`) keep compiling.
   - After the ladder picks `daysUntilReview`:
     ```ts
     if (examDate) {
       const left = getDaysUntilExam(examDate, now);   // :145, local-midnight based
       if (left > 0) daysUntilReview = Math.min(daysUntilReview, Math.max(1, Math.floor(left / 2)));
     }
     ```
   - `left <= 0` (exam today or past, or an unparseable date where `getDaysUntilExam` returns 0) leaves the ladder unchanged. The clamp never lengthens an interval.
   - `gradeCard` passes `examDate` through. `reviewCount` semantics (lapse reset) are unchanged.
   - Export a pure `clampToExam(days, examDate, now)` so the rule has one home and a direct test.

2. app/pack/[id]/page.tsx:1385 `gradeCard(ease, existing?.review_count ?? 0)` becomes `gradeCard(ease, existing?.review_count ?? 0, new Date(), examDate)`.
   - `examDate` is already page state (:999, set at :1289 through `dayKey`, and at :1441 when the student sets it). No new read.
   - If the exam read failed (:1271), `examDate` stays null and behaviour is today's.

3. components/ReviewSession.tsx.
   - Add an optional prop `examDates?: ReadonlyMap<number, string>`, keyed by packId (QueuedCard.packId is a number, lib/review-queue.ts:59).
   - :192 `gradeCard(ease, card.reviewCount)` becomes `gradeCard(ease, card.reviewCount, new Date(), examDates?.get(card.packId) ?? null)`.
   - With no prop, behaviour is today's.

4. app/review/page.tsx.
   - Add a third read to the Promise.all at ~:95: `fetchAllRows<{pack_id:number; exam_date:string}>(() => supabase.from("exam_dates").select("pack_id, exam_date").eq("user_id", uid), "id")`.
   - Build `new Map(rows.map(r => [r.pack_id, dayKey(r.exam_date)]))` and pass `examDates` to `<ReviewSession>` (:210).
   - A failed or incomplete exam read gives an empty Map plus `console.error`. It must NOT feed `setLoadFailed` (:115), because a missing clamp is not a broken queue.

5. app/weak-spots/page.tsx:236. Same read and prop as review. Same failure rule.

6. Optional, same PR (S-sized): lib/review-queue.ts `buildReviewQueue`. With an exam within 3 days, sort that pack's due cards first. Skip it if it touches W1 files. Not required for the finding.

Not in scope:
- The pack page's study plan section (~:2732) already uses the date.
- The cron's due counts read `card_progress.next_review` and automatically inherit shorter intervals.

## Owner paste / env
None.

## Tests to add
tests/spaced-repetition.test.ts, with a fixed `now` via the existing `at()` helper:
- exam in 10 days: easy on rung 3 (30d) clamps to 5
- exam in 3 days: easy rung 0 (3d) clamps to 1
- exam in 1 day: floor(1/2)=0, so the max gives 1
- exam today (0) or past (-4): ladder unchanged
- hard (1d) is never lengthened by any exam
- no examDate, null, or "": identical to today's output for every rung
- garbage "not-a-date": unchanged
- `gradeCard` still resets `reviewCount` to 0 on hard with an exam set
- DST: exam across a DST boundary still counts local days (reuse the :59 pattern)

Source-level guard tests:
- tests/review-exam-read.test.ts (new) asserts app/review/page.tsx and app/weak-spots/page.tsx do not include the exam read's error in `setLoadFailed`. This follows the style of tests/failed-read-study.test.ts.

## Wave 1 conflict risk
- app/pack/[id]/page.tsx: W1-C1 (locked tiles, offers) and W1-C2 (?study=1, completion screen, share). S changes one line at :1385. Low textual risk; land after C1 and C2 or rebase.
- components/ReviewSession.tsx: W1-C2 rewrites the completion block (:331-373). S changes the props type and :192. Low risk.
- app/review/page.tsx and app/weak-spots/page.tsx: no W1 owner.
- lib/spaced-repetition.ts: W1-C2 may import from it for "next review: tomorrow"; additive only.

## Effort
S.

## Revenue impact
3. It keeps the pre-exam cram window full of due cards, which is when a student is most likely to feel the product working and pay, but it only matters for the minority who set an exam date until W1-C2 and W1-D start asking for one.
