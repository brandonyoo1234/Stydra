# quiz-big-pack — a quiz can start on a pack whose cards join to more than 40,000 characters (size S)

## Problem (verified in source; auditor ran the real functions with tsx)
lib/quiz-source.ts `quizSource` joins every card with content as `Q: …\nA: …`, uncapped.
app/quiz/[id]/page.tsx:221 sends it as `flashcards`. app/api/quiz/route.ts:50 runs
`checkText(flashcards, MAX_PACK_TEXT_CHARS, "flashcards")` (40,000, lib/input-limits.ts:58) and answers
413 `text_too_long` before the limiter. Auditor: 180 cards with 150-char answers → 43,450 chars → 413
"That's a lot of material — 43,450 characters, and the limit is 40,000. Split it into a few smaller
uploads…"; 120x250, 300x60 and 60x600 also 413; in the browser a 180-card pack posted 59,074 chars and the
start screen showed that upload sentence with only Try again, which fails identically for ever.

## Who and cost
Packs past roughly 180 ordinary cards or fewer long ones: Max packs (sold as unlimited cards) and packs
grown by hand toward the 300-card edit cap. For them the quiz is a permanent dead end with advice about
splitting an upload, on the $39.99 plan. No payer today: a defect waiting for the first Max user.

## Fix (lib/quiz-source.ts only)
When the joined block would exceed MAX_PACK_TEXT_CHARS, keep an evenly spaced, deterministic sample of
the content cards across the whole deck (stride over the filtered list; shrink the sample until the join
fits), so the quiz still covers first, middle and last thirds. A single card longer than the cap on its
own is clipped to fit rather than sent whole. Small decks are returned byte-for-byte as today. Keep the
`Q: ` line-per-card shape: `quizFloorForSource` (lib/quiz-answer.ts:106) counts cards off the block it
receives, so the floor follows the sample without a route change. Same input → same output (the quiz page
recomputes `source` on every render).
Import MAX_PACK_TEXT_CHARS from lib/input-limits.ts; check that import does not pull server-only code into
the quiz page's bundle (it is already a shared constants file, but look).

## Owned files
lib/quiz-source.ts · tests/quiz-source-fits.test.ts (new)

## Reproduce before / measure after
Before (tsx, no server): `quizSource` of 180 cards with 150-char answers is > 40,000 chars and
`checkText(it, MAX_PACK_TEXT_CHARS, "flashcards")` returns a 413 response.
After: ≤ 40,000 and checkText returns null for 180x150, 120x250, 300x60, 60x600 and one 50,000-char card.
Browser (local build, fake Supabase, /api/quiz intercepted): /quiz/<big pack> reaches Question 1 and the
intercepted postData.flashcards.length ≤ 40,000; a 10-card pack posts exactly what main posts.

## Tests that must fail on main
- the four deck shapes above fit the cap and pass checkText.
- the sample for 180 cards contains a card from each third and keeps deck order.
- deterministic: two calls give identical strings.
Must stay green (small decks unchanged, blank cards dropped, empty → ""):
tests/quiz-offered-when-there-is-material.test.ts, tests/quiz-answer-wrapped.test.ts.
Mutant: remove the cap branch → the fit tests go red.
Run those three files, tsc, eslint silent.

## Do not change
app/api/quiz/route.ts, lib/input-limits.ts, lib/quiz-answer.ts, app/quiz/[id]/page.tsx (sibling
`quiz-failed-start` owns it), `hasContent`, how removed/blank cards are filtered.
