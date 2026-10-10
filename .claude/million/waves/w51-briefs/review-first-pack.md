# review-first-pack — Daily Review with no packs offers the first pack, not "You're all caught up"

## Problem (verified on main)
app/review/page.tsx:340-386 (emptyState): the h1 is always t("review.allCaughtUp"); with no
next day the sentence is review.emptyNoneScheduled ("…You can study a pack ahead of schedule."),
and when there is no studyPack "Back to dashboard" gets btn-glow (:378) while /upload is
btn-ghost (:381). lib/review-empty.ts reviewEmptyOf(packs, rows, today) has no zero-pack case.
Reached from the phone tab bar "Review" on every signed-in screen. /quiz already does this right
(en.ts quiz.noPacks / noPacksSub / noPacksCta). Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51/onb/shots/empty-en-390_review.png,
emptyko-ko-320_review.png.

## Who / cost
Every new account that taps the second tab before building a pack: told something untrue, and
the one bright button leads away from the first pack. Zero signups since 09-25; each stall here
is a lost activation.

## Fix
- lib/review-empty.ts: add `noPacks: boolean` to ReviewEmpty (packs.length === 0). The page's
  failed-load screen already takes precedence over emptyState; keep that (a failed read must
  never read as "no packs").
- app/review/page.tsx: when caughtUp.noPacks, draw a first-pack panel: a title and one
  sentence saying what Daily Review is / that it fills once a pack has cards, a btn-glow Link
  to /upload (review.newPack or a new CTA), "Back to dashboard" as btn-ghost. min-h-11 buttons.
- Up to two new keys (e.g. review.firstPackTitle, review.firstPackSub) in ALL TEN dictionaries
  (en, es, fr, pt, de, hi, zh, ja, ko, si). Korean in 합쇼체 (tests/ko-register), one noun for
  pack per locale (tests/one-noun-for-a-pack: "pack"/"packs" es fr, pacote pt, etc. — read the
  test), no em dashes, never the word "trial".

## Owned files
app/review/page.tsx, lib/review-empty.ts, tests/review-empty.test.ts, the ten dictionaries
(shared; add only your keys, inside the review block).

## Reproduce before / measure after
Faked Supabase, zero packs, 390x844 en and 320x568 ko. Before: h1 review.allCaughtUp, the only
btn-glow goes to /dashboard. After: the new title, the only btn-glow has href /upload, no
English in ko, scrollWidth == viewport. One pack with nothing due: caught-up panel unchanged.
Joined (shared) pack only: counts as having a pack. Failed pack read: could-not-load screen.

## Tests that must fail on main
tests/review-empty.test.ts: reviewEmptyOf([], [], today).noPacks === true; false with one pack;
a source pin that the noPacks branch's glow links /upload. Locale parity runs in tests/i18n.

## Do not change
The caught-up state for accounts with packs, the queue deal, the page's reads, app/weak-spots
(owned by weak-spots-first-pack).

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
