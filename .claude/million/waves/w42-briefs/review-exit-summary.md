# review-exit-summary: the daily review and /weak-spots pause on a summary at the first Exit or Back

## Problem (verified in code)
components/ReviewSession.tsx (784 lines) never imports lib/session-back-guard and has no Exit
control. Its only summary is the `if (finished)` branch (~:531), which holds the return-day line,
the calendar link and `<PushAsk>` (:655), the app's one notification ask. A phone Back (or the
page's nav link, app/review/page.tsx:311-313) mid-session leaves with none of it. The pack overlay
already solved this: app/pack/[id]/page.tsx:570-655 (and :1041-1063) uses `useBackGuard`,
`useBackGuardPop` and `exitDecision` (lib/study-deck.ts) so the first Exit/Back pauses on a
summary. lib/session-back-guard.ts:5-14 explains why. Keys exist: pack.exit, pack.sessionPaused,
pack.ratedSoFar.

## Who / cost
/review is where most ratings happen (the home's primary button). Every phone student who stops a
daily review early never sees the push ask or the "come back on <day>" line, the two levers for
day 2-3 return. No ratings are lost (they save per card); the reminder levers are.

## Fix
In ReviewSession.tsx: `const backGuard = useBackGuard()`; arm it in the rating click handler on the
first rating (as the pack page does around :579), `useBackGuardPop(backGuard, exit)`. Add a header
"← Exit" button (pack.exit) shown once something is rated. First Exit or Back -> `paused` state:
render the existing summary panel with pack.sessionPaused as title and pack.ratedSoFar
({done}/{total}) as subtitle, no confetti; return-day line, calendar link and PushAsk present.
Done / Back to dashboard (the existing `leave`) releases the guard; a "Keep going" resumes the
session where it was (release or re-arm per the pack page's pattern). Reuse exitDecision if it fits;
otherwise a small pure helper in lib/review-session.ts. Keep `holdExit` (pending-saves) on the way
out. Completing all cards still shows the normal finished summary with one guard entry only.
No new keys. app/review/page.tsx and app/weak-spots/page.tsx stay unchanged.

## Owned files
components/ReviewSession.tsx, lib/review-session.ts, tests/review-session.test.ts,
new tests/review-exit-summary.test.ts (tests/session-back-guard.test.ts may be extended).

## Reproduce / measure (fake Supabase serving a 5-card /review queue, 390x844 and 320x568;
kill switch; heavy steps under flock)
Before: rate 2, history.back() -> /dashboard, no PushAsk/calendar node ever in the DOM.
After: first back() stays on /review with "Paused", "You rated 2 of 5", the return-day line and a
PushAsk node; second back() leaves. Exit button the same. Finishing all 5: "Daily review complete",
history.length grew by 1 only. Same on /weak-spots. Nothing rated -> Back leaves at once.

## Tests that must fail on main
The decision (first exit pauses, second leaves, nothing-rated leaves) as a pure function; source
pins that ReviewSession arms on the first rating and wires useBackGuardPop. Mutate arm / release
calls and confirm failures (shasum backup, exact restore).

## Must not change
The rating/save path (saveCardRating, trackSave, holdExit), the review-card `key={step}` remount
from w41, the sticky rating row, Keep going after twenty (Session 48), the finished panel's copy.
