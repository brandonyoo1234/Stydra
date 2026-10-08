# home-streak-truth — the home says the streak is at risk after it is kept, and says nothing when a missed day was held

Read `_common.md` in this folder first. Two sentence changes in the same hero sub-line of the signed-in home.

## Problem (verified on main 6728a457)
`app/signed-in-home.tsx:1031-1033`:
```
{dueCount > 0
  ? streak !== null && streak > 0
    ? t("home.dueStreakSub", { streak, mins: Math.max(2, Math.ceil(dueCount / 6)) })
```
`home.dueStreakSub` (en.ts:686) = "Clear them to keep your {streak}-day streak alive ...". `studiedToday` (:611) is
used for atRiskStreak/lapsedPack (:637, :661) but not here.

A. **Already safe, still threatened.** Auditor's harness: 1-day streak, 13 due; take the pack quiz and study the 2
missed cards (study_sessions row for today written; the quiz results say "2 day streak, today is locked in"). Home
then reads "Clear them to keep your 2-day streak alive" while the Momentum rail on the same screen says "2 day
streak". Screenshots scratchpad/w47-return/A-en-390-quiz-results.png, A-en-390-home-end.png.

B. **A held streak gets no credit.** `lib/dates.ts:228-275` `streakFromDays` bridges one missed day a week
(`bridged`) and returns only the number. Seed: studied Oct 1-5, nothing Oct 6, today Oct 7. Home reads the ordinary
"keep your 5-day streak alive" (scratchpad/w47-return/C-en-390-home-.png). The comment at dates.ts:255 says the day
after the first miss is exactly where students leave (25 of 37 pack-makers never came back).

## Fix
1. `lib/dates.ts`: add a pure helper beside `streakFromDays`, e.g. `graceHeldYesterday(days, today)`: true when
   today is not studied, yesterday is not studied, and the walk bridges yesterday under the same rules (day before
   studied, grace not spent within GRACE_WINDOW_DAYS). Do not change `streakFromDays`' return value or signature;
   share the walk if that is cleaner, but every existing streak test must pass untouched.
2. `app/signed-in-home.tsx`, due-cards branch only, when `streak > 0`:
   - `studiedToday` → new key `home.dueStreakSafeSub`: "Today already counts, so your {streak}-day streak is safe.
     These take about {mins} minutes."
   - else grace held (computed from `studiedDates`, null → false) → new key `home.dueStreakHeldSub`: "You missed
     yesterday and we held your {streak}-day streak. Clear these today to keep it."
   - else `home.dueStreakSub` as today.
   Optional, only if it stays one conditional: the no-cards-due at-risk sub (`home.keepStreakSub`, :1035) gets the
   held sentence too via a second key. Skip it if it grows.
3. Same element, same classes: no layout change. Two (or three) keys in all ten dictionaries.

## Owned files
- lib/dates.ts
- app/signed-in-home.tsx
- the ten dictionaries (shared)
- new tests: tests/streak-grace.test.ts, tests/home-streak-sub.test.ts

## Reproduce before, measure after
Harness, 390x844 and 320x568, en/ko/si:
- Seed A: 1-day streak + a study_sessions row today + 12 due → before "keep your ... streak alive", after the safe line.
- Seed C: sessions Oct 1-5, today Oct 7, cards due → before the ordinary line, after the held line.
- Seed control: studied yesterday, not today → byte-identical to main.
No horizontal overflow, CLS 0 on the hero, 1 GET auth/v1/user on a hard load as before.

## Tests that must fail on main
- Helper: true for days [t-6..t-2]; false for [t-1]; false for a two-day gap; false once today is studied; false
  when the grace was already spent inside the window. `streakFromDays` values unchanged (mutate the helper).
- Source pin: the due sub-line consults `studiedToday` before choosing `dueStreakSub`.
- i18n parity covers the keys.

## Do not change
- components/ReviewSession.tsx and lib/study-fx.ts (another item owns the finish screen), app/dashboard, the
  heading, the button, the streak number itself, tests/streak.test.ts.
