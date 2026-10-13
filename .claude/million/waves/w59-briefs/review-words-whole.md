# review-words-whole — Daily Review: the rating buttons and the heading keep their words whole on a 320 and 360 px phone

## Problem (main 8725da3e, components/ReviewSession.tsx)
- Rating row :1201-1211: three buttons `min-h-11 flex-1 px-4 py-2.5 text-sm` (two `btn-ghost`, one `btn-glow`), each with a `key-hint` span. Auditor measured
  de at 320 AND 360: the first reads "Verges" / "sen", an 88x56 button with a 56 px text column. Shot: scratchpad/w59of/shots/review.de.320.second.png.
- Heading :1090 `<h1 className="font-display text-2xl sm:text-3xl font-bold">{title}</h1>` beside a right-hand group that reserves an invisible Exit link
  (:1123, `invisible` until `session.rated > 0`). Measured: "Tägliche Wiederh" / "olung" (h1 box 107x96) in de at 320 and 360, si at 320 and 360, fr at 320,
  while ~170 px of the row sits empty. Shot: scratchpad/w59of/shots/review-due.de.320.png.
Who / cost: every German student on every card of every daily review on an ordinary 360 px Android, plus Sinhala and French for the heading. It is the
retention loop, seen daily, and it is the owner's literal complaint: a word that does not fit its box.

## Fix (classes only, no copy)
- Rating buttons: `px-2 sm:px-4` so the text column is ~72 px at 320. If "Vergessen" still breaks, hide the `key-hint` below `sm` (a phone has no number
  keys) rather than shrinking the type. All three buttons stay equal height and >= 44 px.
- Heading: KEEP the reserved Exit slot (it is deliberate: the header must not shift when Exit appears). Give the h1 `text-xl sm:text-3xl` (or the smallest
  step that works) and make sure it breaks only between words; if "Wiederholung" still cannot sit in the column at 320, let the counter/Exit group wrap to
  its own line below 360 (`flex-wrap`) with the slot still reserved. Check what makes it break mid-word today (a `wrap-anywhere` on an ancestor?) and fix that cause.
- The un-flipped state's "Show answer" row and the finish screen (:861) are not part of this; do not restyle them.

## Owned files
components/ReviewSession.tsx · tests/review-screen.test.ts (add the pins there, or a new tests/review-words-whole.test.ts)

## Reproduce before / measure after (local build, fake Supabase with due cards, /review)
At 320x568 and 360x740 in de, si, fr, plus en and ko as controls:
- Before: `Range.getClientRects()` over the first rating button's word returns 2 rects (button 56 px high); the h1's "Wiederholung" returns 2 rects.
- After: 1 rect each; the three rating buttons 44-48 px and equal; header rect identical before and after the first rating (the reserved slot still works:
  measure it unrated, rate one card, measure again); `document.scrollingElement.scrollWidth === innerWidth`; the sticky rating row still sits above the tab bar.
- All ten locales at 320: no rating word split (script the sweep; print locale, word, rect count).

## Tests that must fail on main
Source pins on ReviewSession.tsx (comments stripped): the three rating buttons carry the narrow-screen padding; the h1 carries the narrow-screen size; the Exit
link still has `invisible` when nothing is rated. Say in the test's header that the browser sweep is the real proof and where its output is kept.

## Do not change
The rating logic, key shortcuts (`aria-keyshortcuts` stay), the reserved Exit slot, the run badge, the finish screen, any dictionary, app/globals.css.
Lean wave: tsc + your test file + eslint on the touched file; no full build beyond the one your harness needs. Hard rules: fake Supabase only, kill switch on, never push.
