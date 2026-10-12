# stale-pack-links — voice tutor and quiz on a pack that is gone

## Problem (verified on main 037d7473)
1. lib/tutor-subject.ts:75-77: tutorSubject returns state "unavailable" both when the packs read
   failed and when it loaded fine but the id is not in it. app/voice-tutor/page.tsx:470-473 prints
   t("common.loadFailed") for that state. Auditor saw, signed in on /voice-tutor?pack=999999 with
   every read answering 200: "We couldn't load this just now. Check your connection and try
   again." and no retry control. Reloading never fixes it.
2. app/quiz/[id]/page.tsx:839-841: the header link is always `/pack/${id}` with quiz.backToPack,
   whether or not the pack loaded. On /quiz/999999 the body is honest (a sentence and a My packs
   button, ~:850-878) but the header link leads to a second not-found.

## Who and cost
A returning student following a saved link, history entry or reminder to a pack they deleted. Told
their connection is broken when it is not; one press that goes nowhere. Rare; two small plain fixes.

## Fix
1. tutorSubject: when `loaded && !failed` and the pack is not in the list, return a distinct state
   `{ state: "missing", packId }`. The failed and pending branches stay as they are and stay in
   that order. In the page, treat "missing" as General: the label reads voiceTutor.generalPack and
   the tutor answers as General (no deck sent). No new dictionary key. Find every consumer of the
   TutorSubject union (grep `tutorSubject(` and `.state ===` in app/ and components/, including
   the typed tutor / ai-tutor-chrome and subjectMenu) and make each handle "missing" explicitly so
   tsc's exhaustiveness holds; nowhere may "missing" send the absent pack's id to the model.
2. Quiz header: when the pack is missing (the same condition the not-found body uses), link to
   /dashboard with the existing My packs label the body's button uses; otherwise unchanged.

## Owned files
lib/tutor-subject.ts, app/voice-tutor/page.tsx, app/quiz/[id]/page.tsx,
tests/tutor-subject-is-known.test.ts (extend), tests/quiz-missing-pack-link.test.ts (new).
If another component consumes the union and must change for tsc, take that file too and list it;
it must not be app/pack/[id]/page.tsx, app/dashboard/page.tsx or app/review/page.tsx (owned by
siblings): if one of those needs a change, stop and report.

## Tests that must fail on main
tutorSubject([], true, false, 999999).state === "missing" (main: "unavailable");
tutorSubject([], true, true, 9) and ([], false, true, 9) stay "unavailable"; ([], false, false, 9)
stays "pending". Source pin: the voice-tutor label never maps "missing" to common.loadFailed.
Quiz: source pin that the header href depends on the missing-pack condition. Mutants (shasum
backup, restore): collapse "missing" back into "unavailable" -> red; make the quiz href
unconditional -> red.

## Reproduce before / measure after
Harness (fake Supabase, kill switch, headless Chrome 390x844, own --user-data-dir), signed in,
healthy packs read: /voice-tutor?pack=999999 before shows the connection sentence, after General;
with the packs read answering 500 the connection sentence must still appear. /quiz/999999: header
link href before /pack/999999, after /dashboard; an existing pack's quiz keeps Back to pack.
tsc + single test files; no build needed unless you walk it.

## Do not change
Any dictionary, the quiz's not-found body, lib/next-press.ts, the tutor's prompts or metering.
