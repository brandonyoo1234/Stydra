# upload-generate-announced — pressing Generate on /upload is announced, the finished pack takes focus and has an h1, and the Themes pill stays off Start studying

Size S/M. Base: main 112a1b29. One file, two parts; A is the item, B is a
small check-and-fix in the same screen.

## A. Focus and announcement (verified in code)
`app/upload/page.tsx`: the streaming banner (:3253-3280) is a plain div with
two `<p>`; the ready banner (:3284-3290) is a plain div with an `<h2>` and
no ref, tabIndex, role or focus call. The page's only `<h1>` is in the form
branch (:2696), and the file never calls `useFocusOnArrival`
(lib/focus-on-arrival.ts:45). Auditor's keyboard walk, 1280x720, en, with
/api/generate answered by a canned ndjson stream in the page: from the press
to the end `document.activeElement` is BODY (the button unmounts with the
form); a MutationObserver on every live region records zero changes while
the banner counts cards and then says "Your study pack is ready"; the
finished screen has no h1, scrollY is 1087 and the ready heading is 978 px
above the viewport; the first Tab lands in the card editor. Shot:
scratchpad/w58/kbd/shots/upload-done-1280.png.
Cost: the moment the product delivers its value is silent and placeless for
a screen-reader user (20-60 s of nothing, then nothing), and a keyboard
user's first Tab skips the banner with the next step. Every signup passes
through this once.
Fix:
1. `role="status"` on the streaming banner's first `<p>` (the phase line,
   not the counts line: one announcement per phase, not per card).
2. The ready heading is the arrival target:
   `useFocusOnArrival<HTMLHeadingElement>(Boolean(saved && packId && !streaming))`,
   `tabIndex={-1}`, a `scroll-mt` that clears the sticky header, and it is
   the page's `h1` while the form's h1 is not rendered (exactly one h1 in
   every state). The hook's `focus()` scrolls: that is wanted here, but it
   must not fight w30's "no jump when a pack finishes" for a mouse user
   mid-read. Measure scrollY before and after for a mouse run and say what
   happens; if it jumps, focus with `preventScroll` when the last input was
   a pointer, or only when focus is lost (`focusIsLost`,
   lib/review-session.ts).
No new strings.

## B. Themes pill over Start studying (auditor's measurement, not traced)
At 1280x720 with the tutor panel open the fixed "Switch theme" pill measures
x 16-124, y 674-704 and the sticky bar's Start studying starts at x 117 on
the same row (w49 moved the pill to the bottom left). Reproduce first with
`getBoundingClientRect()` at 1280, 1024 and 768, tutor open and collapsed.
If the rectangles intersect, give the sticky ready bar left room at md and
up (a class on the bar in this file; mirror what the pack page's sticky
bars do). If they do not, change nothing and report the numbers.

## Owned files
- app/upload/page.tsx
- tests/upload-generate-announced.test.ts (new)

## Reproduce before / measure after
The walk above, /api/generate intercepted in the page, never served. After:
the live-region log has one status entry per phase; at the end
`activeElement` is the ready heading, inside the viewport and not under the
header at 390x844 and 1280x720; `document.querySelectorAll("h1").length`
is 1 before, during and after; the next Tab reaches the banner's own action
before the card editor; a mouse user sees no ring. A reload onto a kept
finished pack (w35) does not steal focus on mount. B: the two rectangles do
not intersect and `elementFromPoint` at the button's left edge is the button.

## Tests that must fail on main
Source-level in the new file: the phase line carries `role="status"` and
the counts line does not; the ready heading has the arrival ref and
`tabIndex={-1}`; one `<h1` per branch. Mutation: remove the hook call;
restore by shasum.

## Do not change
- The stream reader, the save, the sticky Start studying bar's behaviour,
  the draft and kept-pack logic, the Themes pill component itself, the
  dictionaries, lib/focus-on-arrival.ts.
- Run tests/status-announced.test.ts, every test naming app/upload/page.tsx
  (`grep -l 'upload/page' tests/*.ts`), tsc and eslint.
- Hard rules: never call /api/generate through a server; fake Supabase;
  kill switch; no production browser.
