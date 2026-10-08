# study-fx-press-hitbox — a desktop click near the edge of Forgot / Got it / Easy is lost

Read `_common.md` in this folder first.

## Problem (verified on main 6728a457)
- `app/globals.css:995` `.study-fx-ratings > button:active { transform: scale(0.95); }` and
  `:983` `.study-fx-option:not(:disabled):active { transform: scale(0.985); }` (inside the
  `prefers-reduced-motion: no-preference` block; added in the Session 54 addendum, never reviewed).
- Used on the rating row in components/ReviewSession.tsx (~:986) and on the pack study screen and quiz options.
- The button shrinks out from under a pointer that pressed its outer 2-3 px, so mouseup lands outside and no click
  fires. Auditor's replica (same rule, the app's 150 ms transform transition and timing function), mouse input,
  24 presses per cell placed 0.6-2.2 px inside the edges: 14/24 registered at a 40 ms hold, 8/24 at 90 ms, 9/24 at
  160 ms. A control row with `translateY(1px)` only: 24/24 in every cell. Touch emulation: 24/24 on both.

## Who and cost
Desktop students on the most repeated press in the product: the button visibly depresses and the card is not
rated, with no error. A small share of clicks, no data loss, but it reads as the app being broken.

## Fix (app/globals.css only)
Keep the press feedback, stop shrinking the hit box:
- Either move the scale off the button box (an inner layer or pseudo-element carries the transform), or replace it
  with a cue that does not shrink the box (`translateY(1px)` plus the existing colour/opacity change measured 24/24).
- Same treatment for `.study-fx-option:active`.
- Keep the spring timing function on `.study-fx-ratings > button` if it still has something to animate; keep
  reduced-motion behaviour (no transform there today).
- Mind Lightning CSS: no comment inside a declaration block before declarations you need (it has silently dropped
  them here before).

## Owned files
- app/globals.css
- tests/study-fx.test.ts

## Reproduce before, measure after
Built app, faked Supabase, headless Chrome with MOUSE input on /review (and one check on /pack/<id>?study=1 and a
quiz option): press 1 px inside each edge and corner of each rating button with 40/90/160 ms holds.
Before: a share of presses leave the same card showing. After: every press advances exactly one card.
Also confirm at 390x844 touch: rating buttons still 44 px tall, card does not move, no layout shift on press, and
the run badge, flourish and finish burst from w45/w46 still paint.

## Tests that must fail on main
- In tests/study-fx.test.ts (read the stylesheet through the suite's comment stripper): no `:active` rule on a
  `.study-fx-ratings` button or `.study-fx-option` applies a `scale(` below 1 to the button box itself.
- Mutant: restore `scale(0.95)` → the pin fails.

## Do not change
- Any other study-fx animation, keyframes or class names; components; tests/pack-study-finish.test.ts pins.
