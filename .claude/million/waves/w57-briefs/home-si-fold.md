# home-si-fold — Start review above a 320x568 fold in Sinhala; no bright quiz on an empty exam pack (S)

## Problem
1. Session 66 (a), merged build, cards due, 320x568: Start review's bottom is 554 px (en), 466 (ko) and
   **584 (si), 16 px under the fold**; the w56 review gave the cause as the greeting wrapping.
   app/signed-in-home.tsx:974-979 is a `mb-8` block holding the date line and an h1
   `font-display text-3xl sm:text-4xl` with `{greeting}, {username}`: one wrapped line is 36 px.
   (Markup verified; the pixels are Session 66's. Measure before you change anything.)
2. app/signed-in-home.tsx:714-717: `quizPackId` is `nextExam?.packId ?? newestPack.id` and the only card
   check is `newestPack.cards > 0`. An exam set on a pack with no live cards (empty, or every card removed)
   still gets the glow "Take a quiz" → /quiz/<id> (:1207-1215), a quiz that cannot be made.

## Who and cost
Sinhala is the launch-influencer locale; the smallest phones lose the one button the home exists for. A
student with an exam on an emptied pack is sent by the brightest button to a dead end. Small audience,
one file, cheap.

## Fix (app/signed-in-home.tsx only)
- Tighten the greeting on phones by the smallest change that puts Start review's bottom ≤ 568 in si at
  320x568: candidates are `mb-5 sm:mb-8` and/or `text-2xl min-[360px]:text-3xl`. Stop at the first that
  works; do not move en/ko by more than that margin; ≥ 360 px and desktop unchanged.
- `quizPackId` is null when the exam's pack has 0 live cards. Use the count the home already holds for
  that pack (removed cards are not cards, per w56 removed-card-counts); if the home holds a count only for
  `newestPack`, fall back to the newest pack when the exam pack's count is 0 or unknown rather than adding
  a read. With no quizzable pack the buttons fall back to the existing no-quiz row.

## Owned files
app/signed-in-home.tsx · tests/home-after-review.test.ts

## Reproduce before / measure after
Local production build, fake Supabase, kill switch, headless Chrome. Load the real Sinhala font path the
app uses (w56's numbers were fallback-font; say which you measured).
Before: cards due, 320x568, si: Start review `getBoundingClientRect().bottom` 584 (reproduce it; if you
cannot, report the number you get and fix against that).
After: si ≤ 568; en ≤ 554, ko ≤ 466; streak-at-risk variants not worse than 500 (en) / 512 (si); no
horizontal overflow at 320 in en/ko/si with a 20-character username; 390x844 and 1280 unchanged.
Exam on a pack whose flashcards are [] or all removed, review done: before glow "Take a quiz" on that
pack; after no link to /quiz/<that id> anywhere in the hero.

## Tests that must fail on main (extend tests/home-after-review.test.ts; it already lifts the
## `quizPackId` initializer out and runs it, :33-36)
- exam pack with 0 cards and a newest pack with cards → not the exam pack's id.
- exam pack with 0 cards and no other pack with cards → null.
- a source pin on the greeting block's phone classes.
Keep the regex at :35 (`const quizPackId: number | null =([^;]+);`) matching, or update it in the same
commit. Run: npx tsx --test tests/home-after-review.test.ts tests/home-hero-sub.test.ts
tests/home-streak-sub.test.ts; tsc; eslint silent.

## Do not change
The plan banner's position (w56), the Today panel, the button order rule (exam → quiz bright), any
dictionary, the reads the home makes (no new request), tab order.
