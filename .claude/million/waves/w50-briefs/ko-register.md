# ko-register — Korean keeps one politeness level on a screen and in a sentence (ko.ts, M)

## Problem (auditor read ko.ts as a speaker and classified endings mechanically)
About 594 합쇼체 (-습니다) sentences vs 128 해요체 (-어요/-예요/-네요) declaratives, and 27 single values that use both in one string. Seen on the walked build: quiz results show "잘했어요! 놓친 부분만 더 봐 두세요." directly above "3일 연속 — 오늘은 확정됐습니다"; home shows "좋은 아침이에요, <name>" above "현재 무료 요금제입니다". (scratchpad/w50-lang/shots/flow-ko-quiz-end-360.png, session 4f05facd.)

## Who / cost
Every Korean reader on the daily screens (home greeting, quiz feedback) and on the three sentences that ask for a signup or money (demo used-up wall, claim screen, last-free-pack nudge). Mixed levels inside one sentence is the clearest tell of unreviewed machine translation; it costs credibility at the paywall.

## Fix (lib/i18n/dictionaries/ko.ts values only; no key added or removed)
Bring 해요체 declaratives to 합쇼체, the level 80% of the file uses. Start with:
- home/dashboard greetings: goodMorning "좋은 아침입니다", goodAfternoon "안녕하세요", goodEvening "좋은 저녁입니다".
- home.dueStreakSub / dueStreakSafeSub "...걸려요" -> "...걸립니다".
- quiz.resultGood "잘하셨습니다. 놓친 부분만 다시 확인해 보세요."; resultExcellent "훌륭합니다. 내용을 정확히 알고 계십니다."; right1-4 "정답입니다./바로 그겁니다./정확합니다./네, 맞습니다."; wrong1-4 "정답이 아닙니다. 이유는 아래에 있습니다." / "아쉽습니다. 이유는 아래에 있습니다." / "조금 다릅니다. 아래를 확인해 보세요." / "틀렸습니다. 이유를 읽어 보세요." (the verdict row is 24 px, one truncated line at 320: keep them short).
- dashboard.goalMet, milestone7, milestone100; weakSpots.noWeakSpotsSub, crushedSub; nudge.lastFreePack; growth.try.errIpUsed, errDayGlobal; auth.claimSubtitle.*; errors.partialAnswer; settings.pushFailed; pack.perfectRun; ratingOutbox.savedNow.
- errors.aiBusy "지금은 AI가 한계 부하 상태입니다" -> "지금 AI 이용이 몰리고 있습니다. 잠시 후 다시 시도해 주세요."; solve.title "문제 해결사" -> the name the nav already uses for it.
- then the remaining mixed values: growth.try.willTrim/sampleBody/signedInNotice/fromStash/uploadNudge, growth.webview.body, growth.handoff.fallback, upload.carryNotYours/restoredNotes/savedRow, uploads.photoHint/tooLittleText, notFound.sharedBody, settings.studyRemindersHint, voiceTutor.noPacksYet, pwa.installHint, onboarding.packSavedHeading/namePicked, quiz.upFrom/halfway, pack.almostThere/notQuite/halfway, email.subjectDue.other.
Keep -세요 requests (they belong to both levels). Keep the tutor suggestion chips casual (the student's own voice). Add tests/ko-register.test.ts: no ko value contains both a -습니다/-입니다 and a -어요/-예요/-네요 sentence ending (short explained allowlist: the chips).

## Planner decisions: do NOT change
- The rating labels (review.hard, pack.hard, weakSpots.hard, pack.hardStat "까먹음"): owner-facing wording on the most-pressed button, pinned by tests/rating-labels.test.ts. Leave them and that test alone; note it for the owner.
- upgrade.title: tests/cap-button-sells-the-plan.test.ts carries a Korean "잠금 해제" list; read that test before touching any line that says unlock, and leave upgrade.title unless the test is indifferent to it. Report rather than edit a test you do not own.
- w48/w49 Korean fixes (no 은(는)/both-spellings particles; tests/copy-truth*). Placeholders ({mins}, {streak}, {count}, {hard}, {rated}, {retired}, {quota}) byte-identical; plural forms' key set unchanged.

## Owned files
- lib/i18n/dictionaries/ko.ts
- tests/ko-register.test.ts (new)

## Reproduce before / measure after
Before: the new test (or a throwaway classifier) counts about 27 mixed values and about 128 해요체 declaratives. After: 0 mixed outside the allowlist. Green: tsc, tests/i18n.test.ts, tests/fallback-grammar.test.ts, tests/rating-labels.test.ts, tests/cap-button-sells-the-plan.test.ts, and `grep -rln` of any old Korean string you changed across tests/ returns nothing (if one is pinned in a test another item owns, e.g. tests/quiz-keys.test.ts or tests/reminder-truth.test.ts, keep that string or report it). Optional walk (local build + fake): /quiz/<id> results and signed-in / in ko at 360x740 share one level; nothing overflows at 320.

## Tests that must fail on main
tests/ko-register.test.ts. Mutation: put "걸려요" back into home.dueStreakSub and it fails naming the key.

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
