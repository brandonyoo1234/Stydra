# best-streak-badges — a streak badge once earned stays earned after the streak breaks (size S)

## Problem (source verified; auditor reproduced on a production build against a fake Supabase)
app/profile/page.tsx:616 and app/dashboard/page.tsx:1151-1162 put the CURRENT streak into
`AchievementStats.streak`, under comments that say "a badge is permanent once unlocked" (profile :612,
dashboard :1155). lib/streak.ts:202 `getStreak` and lib/dates.ts:228 `streakFromDays` compute only the
current run; nothing in lib/ computes a best run. Seeded student with 23 study days including an unbroken
12-day run 30..19 days ago and a current streak of 2: /profile (390x844 and 1280, en and ko) shows "Warming
Up — Reach a 3-day streak — Locked 66%" and "On a Roll — Reach a 7-day streak — Locked 28%", badges 5/14;
the dashboard strip shows both as padlocks.

## Who and cost
Every student who has ever broken a streak of 3+ days, on the visit after the lapse, which is the visit
retention depends on. Trophies they earned are shown as padlocks, against the owner's stated rule that
nothing earned is taken back (Session 66 (d) 3).

## Fix
- lib/dates.ts: pure `bestStreakFromDays(days: string[]): number`, the longest run of consecutive calendar
  days over de-duplicated day keys, any order; 0 for none. Day arithmetic the way `streakFromDays` does it
  (date keys, not 24 h of milliseconds, so a DST day is one day).
- lib/streak.ts: a sibling to `getStreak` returning `{ current, best }` from the same single paged read,
  null on an incomplete read. `getStreak` keeps its signature (other callers).
- app/profile/page.tsx: use the sibling (same one read as today), keep `streak` state as the current
  streak, and pass `streak: Math.max(streak ?? 0, best ?? 0)` into the AchievementStats object ONLY.
- app/dashboard/page.tsx: it already holds every study_sessions row (:653-656); compute best from
  `sessionsRes.rows` when `sessionsRes.complete`, else 0, and pass the max into `achStats.streak` ONLY.
- The flame, the "Day streak" stat, `profile.dayStreakBadge` and every streak sentence keep the current
  streak. An incomplete read unlocks nothing (best counts as 0).

## Owned files
lib/dates.ts · lib/streak.ts · app/profile/page.tsx · app/dashboard/page.tsx ·
tests/achievements.test.ts · tests/streak.test.ts

## Reproduce before / measure after
Local production build, fake Supabase, kill switch. Seed: a 12-day run ending 19 days ago, then days at
-1 and 0.
Before: /profile lists streak_3 and streak_7 as Locked, 5/14; dashboard strip the same.
After: both unlocked (7/14) on /profile and the dashboard strip in en and ko at 390x844; the flame and
"Day streak" still say 2; a student with no past run is unchanged; study_sessions is still read once per
screen (count the requests).

## Tests that must fail on main
- bestStreakFromDays: 12-day run + gap + 2 recent days → 12; duplicates and unsorted input do not change
  it; a run across a month end and across a DST change; [] → 0; single day → 1.
- tests/streak.test.ts (stub PostgREST): the new reader returns {current: 2, best: 12}; null on a
  truncated read.
- source pins: both pages feed max(current, best) into AchievementStats and nowhere else.
Keep green: tests/achievements.test.ts:222 pins the shape
`const streak = sessionsRes.complete ? days(sessionsRes.rows) : null;` in its guard-walk fixture; do not
break what that walker reads on the two pages. Mutant: revert the Math.max on either page → red.
Run: npx tsx --test tests/achievements.test.ts tests/streak.test.ts tests/streak-grace.test.ts; tsc;
eslint silent.

## Do not change
lib/achievements.ts thresholds, XP, the mastered and pack-count badges (they need persistence, out of
scope), streak grace, logStudySession, the home (app/signed-in-home.tsx is `home-si-fold`'s),
components/UpgradeNudge.tsx (sibling `outage-sells`), any dictionary.
