# review-nav-guard — /review and /weak-spots nav links push over the session's Back guard (one dead Back later)

## Problem (verified by reading main c0345c2; not yet reproduced in Chrome)
- The first rating pushes a Back-guard history entry (lib/session-back-guard.ts:127-138,
  components/ReviewSession.tsx ~257). The session's own exit, `leave` (ReviewSession.tsx:222-238),
  uses `leaveBy(window.history.state)` (lib/review-session.ts:297-299) to *replace* when standing on
  the guard; its comment: otherwise "Back from the dashboard lands on the guard and does nothing".
- The pages' nav links are plain next/link pushes: app/review/page.tsx:307 (logo -> /) and :311
  (Dashboard); app/weak-spots/page.tsx:229 and :233. History after rating + tapping Dashboard:
  [.., /review, /review(guard), /dashboard]. Back remounts /review; the next Back is a same-URL
  traverse with no guard in the fresh session -> nothing visible; a third Back leaves.
- Session 52 (d)4 records it. Who: students who rate a card and leave by the top nav (common on
  desktop) — a "broken Back" on the retention screen.

## Fix
- Add a small shared helper next to `leaveBy`/`followsInTab` in lib/review-session.ts, e.g.
  `navOffGuard(e, href, go)` or a hook-free function returning whether to replace, so both pages use
  one rule. In each nav Link's onClick: if `followsInTab(e)` and `leaveBy(window.history.state) ===
  "replace"`, `e.preventDefault()` and replace the guard entry with href (router.replace or
  window.location.replace — match whatever `leave` does and say why in a comment). Otherwise the link
  pushes as now. Modifier/middle clicks stay the browser's.
- Mind in-flight saves: `leave` waits on pending writes via holdExit; a soft router.replace does not
  cancel fetches, a hard location.replace can. Prefer router.replace; if you use location.replace,
  explain why pending saves are safe.

## Owned files
app/review/page.tsx, app/weak-spots/page.tsx, lib/review-session.ts, tests/review-exit-summary.test.ts.
Not components/ReviewSession.tsx (rating-outbox owns it).

## Reproduce before / measure after
- Fake-Supabase build with a seeded due queue, kill switch on. /review: rate 1 card, click nav
  Dashboard, Back twice. Before: second Back leaves URL and DOM unchanged; 3 presses to leave.
  After: first Back -> /review, second leaves. Repeat on /weak-spots and with the logo link, and once
  with no rating (no guard): behaviour unchanged (push).
- After the w42 pause: Exit -> Paused summary, then nav Dashboard, Back: lands on /review once.

## Tests that must fail on main
- Unit test of the helper (guard state + plain click -> replace; no guard / modifier -> push).
- Source pins that both pages' Dashboard and logo links carry the guard-aware handler.
- Mutation: remove one onClick -> its pin fails (shasum backup, restore byte-for-byte).

## Do not change
- session-back-guard.ts semantics, the w42 pause-on-Exit/Back behaviour, ReviewSession's `leave`.
  Heavy steps only under flock heavy.lock; the four AGENTS.md checks.
