# review-reveal-focus — Show answer pressed from the keyboard keeps focus on the card

## Problem (verified on main dd54b93a)
components/ReviewSession.tsx:1106-1108: the Show answer button is rendered only while `!flipped`, so
pressing it unmounts it. The step effect at :609-614 rescues lost focus only when `step` changes (the
next card), not on reveal. Audit (production build, 1280x720, en, with and without reduced motion):
Tab to Show answer, Enter -> document.activeElement is BODY, and no aria-live / role=status /
role=alert region changed; the answer exists only as the name of the card button (:1055,
`ref={firstCard}`, `aria-expanded={flipped}`), which the student is not on. tests/answer-announced.test.ts
describes this defect for the AI surfaces but does not cover /review. Shot: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-a11y/shots/review-en-revealed.png.

## Who and cost
A screen-reader or switch student in Daily Review and weak spots, on every card of every session:
they press the one labelled control and hear nothing; in Safari with VoiceOver the reading position
goes back to the top of the document. Daily Review is the habit the paid plan is sold on.

## Fix
In ReviewSession add an effect on `flipped`: when it turns true and
`focusIsLost(document.activeElement, document.body)`, call `firstCard.current?.focus({ preventScroll: true })`.
The card button's name is then the answer face and it reports expanded, so the answer is read once
and the ratings are the next tab stops. Only when focus is lost: a mouse or touch press that leaves
focus somewhere real, the tutor's field and Exit are left alone (same rule as the step effect).
If the pack study card (app/pack/[id]/page.tsx) has the same hole, report it; do not fix it there.

## Owned files
components/ReviewSession.tsx, new tests/review-reveal-focus.test.ts

## Reproduce before / measure after
Harness (production build, fake Supabase with due cards, kill switch, headless Chrome own profile):
/review and /weak-spots at 1280x720 and 390x844. Tab to Show answer, Enter.
- Before: activeElement BODY. After: the card button with aria-expanded="true"; one more Tab lands on
  Forgot; Space on the card and digits 1/2/3 still flip and rate; after a rating focus is on the next
  card (unchanged); a mouse click on Show answer does not scroll the page (scrollY equal before/after);
  the second look of a Forgot card behaves the same.

## Tests that must fail on main
A source test that an effect keyed on `flipped` focuses `firstCard` under `focusIsLost` with
`preventScroll: true`. If lib/review-session.ts has a pure helper worth adding, do NOT add it there
(not owned); keep the logic in the component. Mutation: remove the effect -> red.
Run the existing tests that read ReviewSession.tsx (grep tests/ for "ReviewSession").

## Do not change
lib/review-session.ts, the rating writes, the keyboard shortcuts, the flip animation, the layout.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
