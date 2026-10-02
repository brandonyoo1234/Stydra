# pack-study-today — a pack's bright Study and `?study=1` deal today's cards, not the whole pack (M)

## Problem (verified at bb11c0e)
- Bright "Study": app/pack/[id]/page.tsx:3273 (and :3953)
  `setStudyDeal({ pairs: [...studyPairs], kind: "all" })` — every studyable card
  from card one (studyPairs, :1726), whatever is due.
- `?study=1` (:2075-2101): due deck only when the pack has NO unseen card left
  (`unseenCards(...).length > 0 ? [] : dueCards(...)`); otherwise
  `resumeOrderOf` (:1523) = the unseen, then the whole rest of the pack.
- What the scheduler wants is split over two secondary buttons
  ("not studied yet", "due for review", :3505-3519).
Entry points: home's "Your newest pack" (app/signed-in-home.tsx:1182),
dashboard pack list, quiz results' Start studying (/pack/{id}?study=1),
/upload's Start studying, calendar events, streak CTA.
Auditor (12 cards: 4 due, 4 rated not due, 4 unseen): /review deals 8; the
pack's Study deals 12 from card 1; ?study=1 deals 12 (unseen, then 1..8).
Who: every returner who opens their pack instead of /review — with one pack,
the natural tap. Cost: ~50% more cards than today needs, all wasted reps (a
not-due rating holds its rung), a longer duller day-2 session before the
pack-2 offer.

## Fix
1. Add a pure helper in lib/review-queue.ts, e.g. `todayDeckFor(pack, progress,
   today)`, built on `buildReviewQueue([pack], progress, today)` so the pack
   deals exactly what /review would deal from this pack (due first, new capped
   at NEW_CARDS_PER_SESSION, blank cards skipped), returned as card indexes.
2. Pack page: when the pack has at least one rating AND that deck is non-empty
   and smaller than the whole pack, the bright button deals it (kind "due" or a
   new kind with an honest heading) labelled with a new key
   `pack.studyToday` ("Study today's {count}", plural forms as the dictionaries
   do); a ghost "Study all" (existing `pack.study` text is fine) deals the whole
   pack. A pack never rated keeps today's single Study = whole pack (first
   session / activation unchanged). Nothing due and nothing unseen: unchanged.
3. `?study=1`: deal the same today deck when (1)'s conditions hold; else fall
   back to today's behaviour (resumeOrderOf / whole pack).
4. `pack.studyToday` in all ten dictionaries (en is the source of truth).
Do NOT change Recall, the due/weak-spots/unrated buttons, StudyMode itself, or
any file the shared-user sweep owns.

## Owned files
app/pack/[id]/page.tsx, lib/review-queue.ts, lib/i18n/dictionaries/*.ts (one
key), tests/pack-study-today.test.ts (new), tests/nothing-due-is-not-a-dead-end.test.ts
(rewrite the "still resumed, not re-dealt" pin at ~:113 to the new rule; keep the
calendar-arrival and label tests' intent).

## Tests (must fail on main)
pack-study-today.test.ts: `todayDeckFor` on 4 due/4 not-due/4 unseen -> the
8 indexes /review's queue holds for that pack, due first; a never-rated pack
-> caller keeps whole pack; a 30-unseen pack with ratings -> 20 new. Source
pins: the bright button and the ?study=1 effect both use the helper.
Keep first-card, blank-cards, start-studying-bar, calendar tests green.

## Reproduce / measure
Local prod build, fake Supabase, kill switch, pack 101 seeded as above.
Before: Study -> "1 / 12" from card 1; /pack/101?study=1 -> 12 cards.
After: both "1 / 8" (4 due then 4 unseen); "Study all" -> 12; a fully-rated
nothing-due pack and a never-rated pack still deal the whole pack. Full gate.
