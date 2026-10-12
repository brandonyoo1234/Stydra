# quiz-failed-start — a quiz start that fails keeps the last results, says whose fault, and stops offering
# a retry that cannot work (size M; one file plus dictionaries)

All three are the same few lines of app/quiz/[id]/page.tsx: the start screen after `genError` is set
(:435-476 `startQuiz`, drawn at :911-922, where any error turns Start into `common.retry`).

## Problems
1. Retake throws the finished quiz away before a new one exists. The Retake onClick (:1336) resets all
   state and ends with `clearQuizRun(userId, packId)`. Auditor's walk on the local build (390x844 en,
   /api/quiz intercepted): finish 3/5 with reasons, Retake, Start with /api/quiz answering 503 → only
   "Couldn't reach the AI just now" + Try again; reload → bare start screen; localStorage key
   `stydra-quiz-run-<pack>::<uid>` is gone the moment Retake is pressed. Same on a 429. The missed
   questions, their written reasons and "Study the N cards you missed" are lost. Production's AI is out
   of credit now, so every Retake today does this.
2. At the month limit the only button is Try again. A 429 `rate_month` (lib/rate-limit.ts ~:739-746,
   errors.rateMonth) shows the fair-use sentence and a Retry that fails until the 1st; no way to plans.
3. An outage reads as the student's connection. :457-459 shows errors.aiUnavailable only; AiDownNote
   (components/AiDownNote.tsx, lib/use-ai-health.ts `useAiDown`, `isAiOutageCode`) is not used here.

## Who and cost
Students who came back to a pack and pressed Retake (the retained ones), and the heaviest free user at the
one moment they ask for more. Small numbers; plainly wrong behaviour.

## Fix
- Keep the code of the failed reply in state (`r.code` from readApi; null on success/throw).
- Retake: keep the clear (the start screen must open clean and the three pinning tests stay green), but
  first snapshot the finished run in a useRef ({questions, answers, explanations, generatedAt} and
  whatever the save effect at ~:420 needs). While a snapshot exists and `genError` is set, draw a second
  button beside Retry: `quiz.backToResults` (en: "Back to your results"). It restores the state with
  finished=true and clears genError; the existing save effect then rewrites the stored run, so a reload
  still shows the results. Drop the snapshot when new questions arrive. It must not record a second score
  or re-fire the finish effects (study day, XP, score record): check what `finished` flipping true runs.
- rate_month: do not draw Retry. For a free plan draw a link to /upgrade, min 44 px, labelled with an
  existing key if one fits (grep first, e.g. `common.upgradePro`), else add `quiz.seePlans` (en: "See
  plans"). A paid plan gets no link. "Back to pack" stays. `rate_burst` and everything else keep Retry.
- Outage: `const aiDown = useAiDown(isAiOutageCode(code) && genError !== null)`; draw
  `<AiDownNote text={t("quiz.aiDownNote")}/>` under the alert. New key `quiz.aiDownNote`, en: "This is on
  our side, not your connection. It was not counted against your plan, and your saved cards still work."
  No health GET before a failure.
- New keys go in all ten dictionaries (en es fr pt de hi zh ja ko si), in the `quiz` section, no em dash.

## Owned files
app/quiz/[id]/page.tsx · the ten dictionaries (shared; `quiz.*` keys only) ·
tests/quiz-failed-start.test.ts (new)

## Reproduce before / measure after
Local production build, fake Supabase, kill switch, /api/quiz and /api/health/ai answered in the page.
Before: steps in Problem 1 → results gone after reload; 429 rate_month → Try again re-posts and fails;
502 ai_unavailable + health 503 → 0 notes.
After, 390x844 and 320x568, en and si: failed start after Retake shows "Back to your results"; pressing it
shows the same score and reasons; a reload still shows them; exactly one score record for that run.
rate_month as a free account: no Retry, a 44 px plans link, no overflow; rate_burst: Retry present.
Outage: one role=status note, 1 health GET after the failure and 0 before; health 200 → no note.

## Tests that must fail on main (tests/quiz-failed-start.test.ts, source pins + any pure helper you
## extract)
- the Retake handler stores a snapshot before clearQuizRun; the failure UI offers quiz.backToResults.
- no `common.retry` button when the code is rate_month; a /upgrade link instead for free.
- the page calls useAiDown with isAiOutageCode and draws AiDownNote.
- the new keys exist in ten dictionaries.
Must stay green: tests/quiz-results-keep-the-reason.test.ts (:193), tests/quiz-beat-last-score.test.ts
(:55), tests/quiz-run-store.test.ts (:448, exactly one clearQuizRun call), tests/quiz-keys.test.ts,
tests/i18n.test.ts. tsc; eslint silent.

## Do not change
lib/quiz-retake.ts, lib/quiz-run-store.ts, lib/quiz-source.ts (sibling `quiz-big-pack`), app/quiz/page.tsx
(sibling `quiz-picker-state`), leaveSignal on the request (leaving during the wait still aborts and
refunds: decided out of this wave), tests/ai-down-notice.test.ts (sibling `outage-sells` allow-lists this
file; if it is dropped the integrator adds the path), the route.
