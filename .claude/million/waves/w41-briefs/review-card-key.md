# review-card-key — the daily review stops flashing the next card's answer (+ weak-spots title)

## Problem (verified on main c180c8b)
A. components/ReviewSession.tsx:707 — the flip card `<button ref={firstCard} ...>` has no `key`.
Its inner div animates `transition-transform duration-base ease-out` (240 ms, globals.css:21-24)
between rotateY(180deg) and 0. `rateCard` sets the next `current` and `flipped:false` in one
render, so the same DOM node animates from 180deg back to 0 while its back face (the answer side)
already holds the NEXT card's answer. The pack overlay avoids exactly this with
`<button key={current}` (app/pack/[id]/page.tsx:884), which remounts the card.
Auditor repro (local prod build + fake Supabase, 390x844, answers "SECRET-ANSWER-n"):
/review, 3 of 3 ratings showed 2 frames with the back face toward the student carrying the next
card's answer; pack overlay 0 of 3. Screenshot of a paused first frame:
scratchpad/w41loop/frozen_review.png. Harness: scratchpad/w41loop (fake.mjs, flip.mjs, run.sh,
build.sh). reduced-motion users unaffected (globals.css:767).

B. app/weak-spots/page.tsx:258 passes `completionTitle={t("weakSpots.crushed")}` ("Weak spots
crushed", en.ts:1575) unconditionally, while the subtitle says "...and retired {retired}"
(en.ts:1576). A student who rates every card Forgot reads "Weak spots crushed" over "retired 0".
`completionTitle` is a plain string prop on ReviewSession (ReviewSession.tsx:73,102,527), so the
fix needs ReviewSession to accept a function of the session — which is why B rides with A.

## Who / cost
A: every rating of every /review and /weak-spots session for every returning student — the
retention loop that justifies Pro. Seeing a one-word answer before recalling it breaks retrieval
practice and inflates Easy ratings. B: a self-contradicting summary for the students struggling most.

## Fix
A. Give the card button a key that changes on every advance: `key={step}` (`step =
sessionStep(session)` already exists at :277; it is rated+looks, so it changes on second looks
too). `firstCard` ref re-attaches on remount; Keep going's focus (:417) must still work.
Check keyboard: if the card button had focus when a rating key/space was pressed, focus must not
be stranded on <body> in a way that breaks the global keydown shortcuts (:406) — they listen on
window, so they should keep working; verify, and do not add focus-stealing on every rating.
B. Let `completionTitle` be `string | ((s: SessionState) => string)` (keep the string form for
/review). weak-spots passes `(s) => retired(s) > 0 ? t("weakSpots.crushed") : t("weakSpots.drilled")`.
New key `weakSpots.drilled` (e.g. "Weak spots drilled") in all ten dictionaries, no placeholders.
Optionally pick a neutral icon the same way (completionIcon) — only if trivial.
Commit A and B separately. If B grows beyond S, ship A alone and say so.

## Owned files
components/ReviewSession.tsx, app/weak-spots/page.tsx, tests/review-session.test.ts,
tests/weak-spots-retired.test.ts, lib/i18n/dictionaries/*.ts (the one new key only).

## Tests that must fail on main
- A source pin (style of tests/summary-truth.test.ts:28 for the overlay) that the flip-card
  button in ReviewSession carries a `key=` bound to the per-advance step. Mutation-test: remove the
  key -> fails.
- weak-spots: retired 0 -> drilled title; retired > 0 -> crushed. Unit-level if the title choice is
  extracted as a pure function, else a source pin.

## Reproduce before / measure after
Run scratchpad/w41loop/run.sh /review (fake on :3958, server :3957; kill switch on; never
/api/generate or /api/try). Before: flip.out "frames showing ANOTHER card's answer: 2" per round.
After: 0 in every round on /review and /weak-spots; frozen frame shows the next QUESTION.
Existing /review Keep-going focus test and review-keep-going tests stay green. All four checks.

## Must not change
The flip animation itself, the rating logic in lib/review-session.ts, aria-hidden on the faces,
the pack overlay, /review's string completionTitle text.
