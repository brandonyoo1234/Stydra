# review-keep-going-fold — "Keep going, N more" above the fold at 320 px, and focus kept after the press (S)

## Problem (verified at bb11c0e)
components/ReviewSession.tsx summary: the Keep going button (`data-keep-going`,
~:560-566) is drawn after the icon, h1, subtitle, streak line, the
shortQueue/notice block and the two-tile tally (:504-551). Its own comment
(:553-559) claims it is "on a 320x568 screen without scrolling"; the w38 review
measured it below the fold at 320 px in si and de (Session 48 (d)4,
review-keep-going). Strings are long (de "Weiter — noch {count} neue Karten").
After the press, `keepGoing` (:240-244) calls onMore -> app/review/page.tsx
sets loading, unmounting the session; nothing focuses anything after the
remount (no `.focus()` for this path), so focus lands on <body>.
Who: students who clear 20 new cards and want more — the most engaged daily
users; small Android phones in German/Sinhala (a target market). Cost: the
only way to continue is hidden, so the session ends; keyboard/screen-reader
users lose their place.

## Fix (ReviewSession only)
1. Move the `moreCount > 0` button above the tally grid: keep the
   `{shortQueue}{notice}` block (it explains a short or failed save) where it
   is, and put the button directly after it, before the two tiles. Make it
   `w-full sm:w-auto` with the same min-h-11. Correct the comment.
2. Focus after the press without touching app/review/page.tsx: in
   ReviewSession, a module-level flag set by `keepGoing` just before `onMore`
   runs; the next ReviewSession mount that sees it clears it and focuses the
   first card's focusable control (or its heading via lib/focus-on-arrival.ts if
   that fits), with `preventScroll` off. The flag must not leak to another
   screen: clear it on read and ignore it if more than ~30 s old.
Do NOT change app/review/page.tsx (another item owns it), the moreToOffer rule,
the write-wait in keepGoing, or /weak-spots behaviour.

## Owned files
components/ReviewSession.tsx, tests/review-keep-going.test.ts.

## Tests (must fail on main)
In tests/review-keep-going.test.ts: in ReviewSession's comment-stripped summary
JSX, `data-keep-going` comes before the tally grid (`t("review.reviewed")`);
the button carries `w-full`; `keepGoing` sets the arrival flag before calling
onMore and a mount path reads and clears it. Existing cases stay green.

## Reproduce / measure
Chrome at 320x568, locale de and si, fake Supabase with 25 new cards; rate 20.
Before: `[data-keep-going]` getBoundingClientRect().bottom > 568. After: <= 568
in both locales (also check en and ko unaffected). Press it: before
document.activeElement is <body>; after it is inside the dealt session. Full gate.
