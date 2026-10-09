# home-back-line — the home greets a student back from a missed streak with the sentence a brand-new user gets

## Problem (verified)
app/signed-in-home.tsx:1059-1076 picks the hero sub line. With cards due and streak 0 it is home.dueNoStreakSub ("Clear today's queue and start a new streak."); with nothing due and streak 0 it is home.aheadNoStreakSub ("Nothing due. Study any pack today to light your streak."). Both are what an account with no history reads. The component already holds studiedDates (:415, null when the read failed), studiedToday (:624), heldYesterday (:663) and lapsedPack (:689), so "has studied before, streak is 0 now" is known with no new read. Dropped by the w48 planner ("the lapse sentence"), never built.

## Who / cost
Each student who returns after breaking a streak: the person the reminder work exists to bring back (25 of 37 pack-makers never returned). The first thing they read is a zero and an instruction. One sentence on one screen; cheap and file-disjoint.

## Fix
- Lift the hero-sub choice into a pure function in a new lib/home-hero-sub.ts that returns the key (and which vars), reproducing today's branches exactly, plus one returner branch ahead of the two no-streak strings: when streak === 0, studiedDates is known and non-empty, and none of the streak-held/at-risk branches above it apply:
  - cards due -> home.backDueSub: "Good to see you back. {count} cards are waiting. One session starts a new streak."
  - nothing due -> home.backAheadSub: "Good to see you back. Nothing is due. Study any pack to start a new streak."
- The component calls it in the same <p>. Same element; each new string no longer than the one it replaces in every locale so the line count at 320 does not grow (measure). {count} uses the existing plural mechanism (see home's other counted lines). No em dashes.
- Another w49 item (review-session-finish) writes "Good to see you back." on the review finish: keep those opening words identical in en.
- A failed studiedDates read (null) and a brand-new account keep today's strings.

## Owned files
app/signed-in-home.tsx, lib/home-hero-sub.ts (new), tests/home-hero-sub.test.ts (new), the ten dictionaries (2 keys), HANDOFF-CONVERSION.md (count only).

## Before / after
Harness (fake Supabase): 5-day streak then 3 days away, 12 due -> the back-due line with 12 (before: dueNoStreakSub); 0 due -> the back-ahead line; a new account with no study days -> today's strings; streak alive, held yesterday, studied today -> each unchanged. Hero block height identical to main at 390x844 and 320x568 in en/ko/si; CLS 0; still one auth/v1/user and no extra read.

## Tests that must fail on main
home-hero-sub: a table over (dueCount, streak, studiedToday, heldYesterday, atRiskStreak, packsCount, lapsedPack, studiedDates known/empty/non-empty) asserting every existing branch returns the key main draws today (transcribe the ternary at :1060-1076 first, then add the branch) and the two returner cases return the new keys. Mutants: drop the "non-empty" condition (a new account gets the back line) -> red; move the branch above heldYesterday -> red.
Run tests/home-*.test.ts, tests/momentum*.test.ts, tests/i18n.test.ts.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
