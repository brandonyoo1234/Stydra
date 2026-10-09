# pack-perfect-to-quiz — a perfect pack run offers "Study again" on the deck just aced; make the quiz the next press, add halfway / last-card lines, and draw Recall's faces as prose

## Problem (verified in app/pack/[id]/page.tsx)
- Finish: :892-897 prints pack.perfectRun when tally.hard === 0 and passDone; the buttons at :955-973 are "Study again" (btn-glow, restart) and Done. No quiz on the screen. The overlay already takes `quizHref` (:534; passed as `/quiz/${id}` at :3371) and already draws a quiz Link in the missed-from-quiz branch (:937-953, pack.retakeQuiz), so the link shape exists. Quizzes are free (lib/plan.ts:478; 80/month, lib/rate-limit.ts:193), so the press meets no wall.
- Header: :813-817 shows "{n} / {total}" and "{done}/{total} rated"; nothing marks halfway or the last card. Dropped by the w48 planner (Session 58 (d)3), never built.
- Recall mode still draws raw model text: :1446 `{card.question}` and :1494 `{card.answer}`, while the same cards go through the file's ModelProse (:415) everywhere else on the page.

## Who / cost
Every student who aces a pack, the best moment the product has (the 09-25 paid signup rated 15/16 in 3.5 minutes and left). The only forward press repeats cards they just called easy. The quiz is a different mode on the same material, already built and free, ending on a score they can beat (w48 "Up from 6/10").

## Fix
1. Summary: when the run is perfect (the same condition that prints pack.perfectRun), quizHref is set, and it is NOT the retake branch (:937, untouched): a btn-glow Link "Test yourself: take the quiz" to quizHref as the primary (same shape as the retake Link: min-h-11, prefetch={false}, closes the overlay with onExit and leaves the Back guard alone — read the comment at :937-947), Study again demoted to btn-ghost, Done kept. Without quizHref (the other overlay call sites near :3396/:3409) the buttons are exactly today's. Three buttons must fit 320 px in ko/si/de: allow the row to wrap.
2. Header: the right-hand "{done}/{total} rated" span reads a "Halfway there" line when done === ceil(total/2) and "Last card" when exactly one is left to rate, else today's text; same slot, a reserved min-width so the centre block does not move; class study-fx-reveal (already inside prefers-reduced-motion: no-preference in app/globals.css; do not edit globals.css). Decks under 6 cards get only the last-card line; a 1-card deck gets neither. Position math is a pure function in lib/study-deck.ts beside deckProgress.
3. Wrap :1446 and :1494 in the file's existing local ModelProse. Do not move or dedupe ModelProse (tests/pack-summary-prose.test.ts:76 pins it here).
New pack.* keys (3), ten locales.

## Owned files
app/pack/[id]/page.tsx, lib/study-deck.ts, tests/study-deck.test.ts, tests/pack-finish-quiz.test.ts (new), the ten dictionaries, HANDOFF-CONVERSION.md (count only).

## Before / after
Harness (fake Supabase, 12-card pack), en 390x844, ko and si 320x568: rate 12/12 Easy -> the btn-glow is a link with href /quiz/{id}; Study again and Done present; all >= 44 px; no sideways scroll (before: Study again is the glow, no quiz). One Forgot -> buttons unchanged from main. Overlay opened from a call site with no quizHref -> unchanged. After card 6 of 12 the slot reads the halfway key, with one left the last-card key; header bounding boxes identical on every card (CLS 0); with prefers-reduced-motion: reduce no animation. Recall with a face holding "**x**" and "\( x^2 \)": 0 marks after.

## Tests that must fail on main
- study-deck: the position helper for totals 1, 2, 5, 6, 12, 13 (halfway only from 6; last when one remains; never both).
- pack-finish-quiz: source-tied checks that the perfect branch's glow is a Link to quizHref, guarded by quizHref and by not-retake; that the two Recall slots go through ModelProse. Mutants: flip the perfect check; drop the quizHref guard -> red.
Run tests/study-deck*.test.ts, tests/pack-*.test.ts, tests/session-back-guard*.test.ts, tests/i18n.test.ts.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
