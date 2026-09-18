# H: Home retention (exam countdown, streak keeper, grace day, ring, XP, install prompt)

Goal: give a returning student a reason to act today on the signed-in home (exam countdown and streak at risk), stop one missed day from killing a streak, and ask for install only after the first real session.

Findings: retention#2 part (2), retention#5 (home half), retention#6, retention#8, retention#13, retention#14, activation#10.
Out of scope: retention#3 BrowserHint (W1-G owns it), retention#5 cron push (P), exam subject (R).

## Schema verdict
Code-only against existing tables: exam_dates(user_id, pack_id, exam_date; unique user_id+pack_id per db/one-row-per-key.sql:44), study_sessions, packs. No new table, column, policy, or env var. No owner paste.

## Files and design

1. Grace day. lib/dates.ts:189-211 `streakFromDays`.
   - Add an optional third parameter `opts: { grace?: boolean } = {}`. With the default off, today's behaviour and the 20 tests in tests/streak.test.ts (:73, :78, :132, :324 assert "a gap ends it") stay unchanged.
   - With `grace: true`:
     - (a) The anchor may be up to offset 2 (newest studied day is the day before yesterday) if a grace is available.
     - (b) While walking, a missing run of exactly one calendar day is bridged when no bridged gap sits within the 7 calendar days newer than it. So there is at most one per rolling 7-day span, and the first is always allowed.
     - (c) Count studied days only, never bridged days.
   - Pass `{ grace: true }` from:
     - app/signed-in-home.tsx:266
     - app/dashboard/page.tsx:353
     - lib/streak.ts:178 (`getStreak`)
     - app/api/cron/reminders/route.ts:466, a one-token edit (coordinate with R and P, which own that loop)
   - Milestone claims (lib/daily.ts:113 `claimMilestoneOnce`) are once per number, so a longer streak cannot re-fire one.

2. Exam countdown. app/signed-in-home.tsx.
   - Add a 5th read to the Promise.all at :170: `fetchAllRows(() => supabase.from("exam_dates").select("pack_id, exam_date").eq("user_id", uid), "id")`. This is the exact shape of app/dashboard/page.tsx:293-295.
   - Pure helper `nearestExam(rows, packs, today)` in a new file lib/exam-countdown.ts returns `{packId, title, days}` or null.
     - Future or today dates only, using `getDaysUntilExam` from lib/spaced-repetition.ts:145.
     - Nearest first; ties go to the pack title that sorts first.
     - Drop rows whose pack is not in the packs read (the pack was deleted).
   - Render a chip above the hero heading (:511) linking to `/pack/${packId}`, with the text `${title}: ${t("dashboard.daysLeft", {count})}` (en.ts:687 already has plural forms).
   - Add one new key `home.examToday` for days===0 to all 10 locales.
   - A failed or incomplete read hides the chip and never sets loadFailed. The countdown is decoration, not the hero's truth.

3. Streak keeper. Hero heading at :511-515.
   - New branch before `allClearHeading`: `dueCount === 0 && streak > 0 && !studiedDates.has(localDateKey()) && newestPack`. It shows `home.keepStreak` ("Keep your {streak}-day streak"), subtitle `home.keepStreakSub` ("Review one pack today to keep it going"), and the primary CTA goes to `/pack/${newestPack.id}?study=1`. `?study=1` is W1-C2's activation#7 param and is harmless if absent.
   - The keeper is computed from the same `streak` state (:266), so it hides whenever streak is null (failed read).
   - 2 new keys x 10 locales.

4. Ring met from study days. retention#14.
   - lib/daily.ts:54 `getReviewedToday` returns 0 for "no entry". Add `readReviewedToday(userId): number | null` (null when the key is absent) beside it.
   - In signed-in-home :300: `reviewed = local ?? (studiedDates.has(today) ? goal : 0)` before calling `dailyGoal(reviewed, scheduledCount)`.
   - Keep `getReviewedToday` for its other callers.

5. XP formula. retention#8.
   - lib/gamification.ts:23: keep `xpFromCards`, add `xpFrom(cards, studyDays) = cards*10 + studyDays*20`. Export `XP_PER_CARD=10` and `XP_PER_STUDY_DAY=20`.
   - Callers:
     - signed-in-home :299/:715: the study_sessions rows are already loaded, so use distinct days.
     - app/dashboard/page.tsx:543: sessions are already read near :353.
     - app/knowledge (:114/:224) and app/profile (:169): these pages do not read study_sessions. Either add a paged `study_sessions.select("studied_at")` read, or leave them on cards-only and label that "Cards XP". The first is recommended; a failed read falls back to cards-only.
     - app/leaderboard/page.tsx:119/:275, and app/api/leaderboard/route.ts:88 after `readCounted`: add `fetchAllIn(ids, chunk => admin.from("study_sessions").select("user_id, studied_at").in("user_id", chunk), "id")`, count distinct `dayKey(studied_at)` per user, and return `studyDays` beside `cards` from `tally`. A failed read means studyDays 0 plus a `console.error`, not a 500.
   - Update the en.ts:1136 footer to "{xp} XP per flashcard, {day} XP per study day" in all 10 locales. The placeholder change is caught by the i18n parity test.

6. Install prompt. retention#6 and activation#10.
   - Do NOT add "/" and "/try" to `OWNS_SCREEN` (lib/owns-screen.ts:21), even though activation#10 suggests it. `ownsScreen` also gates the sidebar (app/loading-wrapper.tsx:491 and :555), and the signed-in home lives at "/", so the change would strip the sidebar from home.
   - Instead, in components/InstallPrompt.tsx:112, use `visible = show && !ownsScreen(pathname) && !["/", "/try"].includes(pathname ?? "")`. With the auth and first-session gates below, "/" is suppressed anyway; the explicit list covers signed-out landing and /try.
   - lib/install-boot.ts:
     - `INSTALL_DISMISS_KEY` stores `String(Date.now())`.
     - `installDismissed()` is true only if the value parses and is under 7 days old. The legacy "1" counts as expired, so it re-offers once.
     - `preHydrationInstallScript` (:179) must use the same rule, inlined as a string.
   - Add `FIRST_SESSION_KEY = "stydra-first-session-done"` plus `markFirstSessionDone()` in lib/install-boot.ts. Call it from both completion screens: the pack page (:352-384) and ReviewSession (:331-373). This is a one-line call, placed away from W1-C2's new block.
   - components/InstallPrompt.tsx:63: `canOfferInstall` also requires `authHint() === "in"` and the flag.
   - Copy change `pwa.installHint` becomes "Add Stydra to your home screen to get a reminder when your cards are due", in 10 locales.

## Owner paste / env
None.

## Tests to add
- tests/streak.test.ts:
  - grace bridges one gap
  - a second gap inside 7 days ends it
  - a gap of two days is not bridged
  - offset-2 anchor with grace
  - studied days counted, not calendar days
  - default call unchanged
- tests/exam-countdown.test.ts (new): nearest future, today = 0, past ignored, orphan pack ignored, empty returns null.
- tests/gamification.test.ts: `xpFrom`. tests/leaderboard.test.ts: studyDays tally, and a failed sessions read does not 500.
- tests/install-boot.test.ts: timestamp dismissal expires after 7 days, legacy "1" re-offers, pre-hydration script agrees with `installDismissed` (same fixture).
- tests/daily-goal.test.ts: `readReviewedToday` returns null vs 0.
- Source-level guard: signed-in-home's exam read failure does not call setLoadFailed.

## Wave 1 conflict risk
- app/signed-in-home.tsx: W1-G adds BrowserHint at the top of the render. H edits the Promise.all (:170), hero heading (:511), ring (:300), and XP (:715). Different hunks, but the same file, so merge after G or rebase.
- app/pack/[id]/page.tsx and components/ReviewSession.tsx: W1-C2 rewrites both completion screens. H adds one call, so land it after C2.
- lib/i18n/dictionaries/*.ts: every W1 fixer adds keys, so rebase the conflicts.
- app/api/cron/reminders/route.ts:466: one token, shared with R and P.

## Effort
M (six small parts, many call sites, 10-locale copy).

## Revenue impact
4. The bottleneck is return (25 of 37 pack-makers never came back), and an exam countdown plus a streak that survives one miss are the cheapest on-screen reasons to come back.
