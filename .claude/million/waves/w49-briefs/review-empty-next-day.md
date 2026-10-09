# review-empty-next-day — nothing-due /review says "come back tomorrow" when the next cards are days away, and offers nothing to do now

## Problem (verified)
app/review/page.tsx:312-338 `emptyState` prints the fixed string review.allCaughtUpSub (en.ts:1606: "No cards are due for review right now. Come back tomorrow to keep your streak going — or study a pack ahead of schedule.") with Study anyway / Back to dashboard / + New pack. The page already holds what it needs: packsRes.rows and the progress rows (`known`, :250), `elsewhere` (:257, scheduledElsewhereOf) and `studyPack` (:236). The auditor's walk: 12 cards all scheduled 3 days out; /review says "tomorrow" while the home says "Next review: Sun, Oct 11 · 12 cards" (lib/next-review.ts nextReviewAcross). No quiz or weak-spots link.

## Who / cost
Every returning student who opens the Review tab (bottom nav, every page) on a day with nothing due; with spaced intervals that is most days after week one. They are told the wrong day and given the whole deck or the door. w48 made the review finish and the home agree on the next day; this is the third surface.

## Fix
- Compute the earliest next-review day and its card count from rows the page already loaded, with the same function the home uses (nextReviewAcross in lib/next-review.ts; read how app/signed-in-home.tsx calls it and feed it the same shape). No new read. Put any glue in a new pure helper lib/review-empty.ts so it is unit-tested; do NOT edit lib/review-session.ts or lib/next-review.ts (another w49 item owns review-session).
- Sub line: a new sentence naming that day and count, with the day drawn by the same label function the finish uses (reviewDayLabel). When the day is tomorrow it may say so through that label; when nothing is scheduled, a second new sentence with no day in it (today's wording minus "Come back tomorrow"). Leave review.allCaughtUpSub in the dictionaries only if something else still reads it; otherwise remove it in all ten.
- Buttons: keep Study anyway as the primary when studyPack exists; add up to two 44 px secondary links that render only when they lead somewhere: "Take a quiz" -> /quiz/{studyPack.id} (quizzes are free: lib/plan.ts:478; 80/month in lib/rate-limit.ts:193), and a weak-spots link when the loaded progress rows contain a card rated Forgot (use the page's existing notion of a weak spot; read app/weak-spots/page.tsx). + New pack and Back to dashboard stay. The card may grow downward only; everything is decided on the render that first paints the empty state (no shift).
- New keys under review.* (prefix review.empty…), ten locales; counted sentences use the existing plural mechanism (see how pack.nextReviewCards does it).
- The Session 54 note about "empty-state plain Links on /review (Back guard)": read it and keep whatever link shape the current three use.

## Owned files
app/review/page.tsx, lib/review-empty.ts (new), tests/review-empty.test.ts (new), the ten dictionaries (new keys), HANDOFF-CONVERSION.md (count only).

## Before / after
Harness, fake Supabase with all cards due in 3 days, at 390x844 and 320x568 in en/ko/si: /review names the same day string as the home's "Next review" line and does not contain the locale's word for tomorrow (before: it does). Cards due tomorrow: may say tomorrow. No pack: no quiz link. No Forgot card: no weak-spots link. Every button >= 44 px, scrollWidth == innerWidth, CLS 0, one card_progress read as before.

## Tests that must fail on main
tests/review-empty.test.ts: the helper returns the earliest future day and count, equals nextReviewAcross on the same rows, null on an empty schedule; a source check that emptyState no longer draws a fixed "tomorrow" sentence and that the quiz link is conditional on studyPack. Mutant: return today+1 always -> red.
Run tests/review-screen.test.ts, tests/review-*.test.ts, tests/i18n.test.ts.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
