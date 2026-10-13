# share-title-words — the shared-pack page stops cutting ordinary title words in half for a signed-in visitor on a phone

## Problem (main 8725da3e, app/share/[share_id]/SharePackView.tsx:804-808)
`<div className="flex items-start justify-between gap-3"><div className="min-w-0">… <h1 className="font-display text-3xl sm:text-4xl font-bold wrap-anywhere">{packTitle}</h1>`
sits beside a `shrink-0` Share button (signed-in visitors only). Auditor measured, signed in, en: at 320 the title column is x=24..211 (187 px) and the h1 is
324 px tall; at 360 it is 227 px wide and 252 px tall. At 30 px bold display type that column cannot hold "nucleophilic" or "elimination", and `wrap-anywhere`
lets the browser cut them mid-word. Flagged at 320 and 360 in de, si, es, fr, pt, hi, en; the signed-out page (no Share button beside the title) is clean.
Shots: scratchpad/w59of/shots/top.share.en.320.png, top.share.en.360.png.
Who / cost: a student with an account opening a classmate's link on a phone, the person w58's "Open my copy" was built for, sees the title chopped across
8-10 lines filling half the first screen. 360 px is a mainstream Android width and course titles routinely have 11+ letter words. This is the landing of the
product's only unpaid acquisition loop.

## Fix (classes only)
- h1: `text-2xl sm:text-4xl`, and break only where a token truly cannot fit: `break-words` (overflow-wrap: break-word) instead of `wrap-anywhere`. Read what
  `wrap-anywhere` is in app/globals.css first; the difference that matters is min-content: `anywhere` lets the flex column shrink below a word, `break-word` does not.
- Below `sm`, stack the header so the title gets the full width: `flex-col sm:flex-row`, Share button `self-start` (or under the count line), still >= 44 px tall.
- A 90-character unbroken title must still not overflow the page (that is what wrap-anywhere was there for): keep `min-w-0` and verify.
- `headingMark` / `fpText` attributes on these nodes are the first-paint language marks: leave them exactly as they are.

## Owned files
app/share/[share_id]/SharePackView.tsx · tests/share-page.test.ts (add the pin there; do not rewrite the file) or a new tests/share-title-words.test.ts

## Reproduce before / measure after (local build, fake Supabase; signed in as a non-owner AND signed out)
Title "Organic Chemistry: nucleophilic elimination reactions" at 320x568 and 360x740, en and de:
- Before: h1 width 187 / 227 px, height 324 / 252 px; `Range.getClientRects()` over "nucleophilic" returns 2+ rects.
- After: every word of 12 letters or fewer has 1 rect; h1 height roughly halves; Share on screen and >= 44 px; `documentElement.scrollWidth === innerWidth`.
- A 90-character unbroken title: no horizontal page scroll at 320. Signed-out page unchanged (compare h1 rect before/after). 1280 px unchanged apart from nothing.
- The Save / Open my copy panel below is where it was relative to the header (no overlap, order unchanged).

## Tests that must fail on main
A source pin (comments stripped) that the share h1 no longer pairs `text-3xl` with `wrap-anywhere` beside a non-wrapping sibling, i.e. carries the narrow size and
the stacked header classes. State in the test header that the browser measurement is the proof and where the output is kept.

## Do not change
`saveCopy`, `rememberCopy`/`recallCopy`, the auto-save door, the funnel calls, the server component, any dictionary. Explicitly NOT in this item: asking the
server whether another device already saved this pack (dropped by the planner: a title+content heuristic for a handful of users; the clean fix is a source column, owner DDL).
Lean wave: tsc + your test file + eslint on the touched file. Hard rules: fake Supabase only (set the harness server's service key to what the fake expects,
Session 68 (d) 4: a walk whose fixture never renders must fail, not pass empty), kill switch on, never push.
