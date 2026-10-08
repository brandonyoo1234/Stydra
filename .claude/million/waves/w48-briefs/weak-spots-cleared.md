# weak-spots-cleared (S) — after a cleared pass, weak spots says "you cleared them", not the new-account line
See _common.md. Owned: app/weak-spots/page.tsx, tests/weak-spots-cleared.test.ts (new), ten dictionaries (one key).
Do NOT edit components/ReviewSession.tsx (another item owns it).

## Problem
app/weak-spots/page.tsx:182-197 has one emptyState for every empty queue; its sentence is weakSpots.noWeakSpotsSub
(lib/i18n/dictionaries/en.ts:1583): "Every card you rate {hard} while studying lands here automatically ... Nothing's
tripping you up yet — keep it that way." Session 57 (a) measured that reopening after a pass that retired the cards
shows exactly this screen, and (c) lists it as open. The page already reads what tells the two students apart: the
card_progress rows (select at :93, `ease` included; a new account has none, a student who cleared the list has rated
rows, none of them hard).
Who: the student who just drilled what they keep forgetting comes back to a screen that explains the feature as if
they had never used it. Few reach it; the cost is one sentence.

## Fix
Keep a boolean from the load: this account has at least one card_progress row for a card that still exists
(after withQueuedRatings, :125-129, so an offline rating counts). Empty queue + true -> under the same heading draw
new key `weakSpots.clearedSub` (add directly after weakSpots.noWeakSpotsSub in all ten dictionaries), e.g.
"You have cleared every card you marked {hard}. Rate one {hard} again and it comes back here." rendered through the
same {hard} split as :186-188 (the word stays red; the split must handle {hard} appearing twice). Empty queue + false
keeps today's sentence. A failed or incomplete load keeps LoadFailed (:108 sets loadFailed) and never draws either.
Honesty: "any rated row" does not prove a card was ever hard; word the sentence so it is true for a student who only
ever pressed Got it (or require evidence of a past hard rating if the rows carry one; say which you chose).
In ko do not write "{hard}(으)로"; phrase around the particle.

## Tests that must fail on main (tests/weak-spots-cleared.test.ts)
A pure helper (in the page or a lib file you create) deciding 'new' | 'cleared' | 'failed' from the load result:
no rows -> new; rows none hard -> cleared; failed read -> failed whatever the rows. Source pin that the empty state
picks its sentence from that helper and that both sentences go through the {hard} split. Locale parity and
placeholder checks (tests/i18n.test.ts) pass with the key in all ten.
Keep green: tests/weak-spots*, i18n, docs (see _common.md for the HANDOFF count).
## Measure (harness, fake Supabase, en/ko/si at 320x568 and 390x844)
Seed A no progress rows -> today's sentence. Seed B rows with ease medium/easy, none hard -> the new sentence, {hard}
red, no overflow, CLS 0. Seed C the progress read fails -> LoadFailed only.
