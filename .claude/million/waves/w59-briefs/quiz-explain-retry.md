# quiz-explain-retry — a failed explanation is drawn as a failure with Try again, not as the reason under "Why"

## Problem (main 8725da3e)
app/quiz/[id]/page.tsx `explain()` (:651-716) writes the failure sentence into the same state the model's text uses:
`setExplanation(r.ok ? apiTextOr(…, t("quiz.explainFailed")) : apiErrorMessage(r, t, "quiz.explainFailed"))` (:692-696) and, in the catch,
`setExplanation(userMessage(err, t("quiz.explainFailed")))` (:709). components/study-fx/ExplainPanel.tsx then draws it under the `quiz.why` label as if it
were the reason; the panel has no control. The verdict line above says "The reason is below" (`verdictLineKey(…, loadingExplanation || !!explanation)`, :1185).
Auditor's walk (en 390x844, /api/quiz-explain answering 502 ai_unavailable): "Not that one. The reason is below." / "Why / Couldn't reach the AI just now.
Try again in a moment." and the only button is Next; repeated on each miss. Shots: scratchpad/w59fun/shots/quiz-en-390-down-q2.png, -q4.png.
On Next the question is gone, so that reason can never be had; the results row shows no Why (`keepReason` is only called for a real reason, :700-704).
Who / cost: every student who misses a question during a blip, a timeout or an outage (production's AI is out now and was on 2026-09-24). The feature the
owner cares most about, a real reason for a wrong answer, is replaced by an instruction with nothing to press.

## Fix
- A second piece of state, e.g. `explainError: { text: string; retry: boolean } | null`, set where the failure sentences are set today; `explanation`
  holds only the model's text. Cleared wherever `explanation` is cleared (explain() start, `leaveQuestion`, resume, restart).
- `retry` is true for a failure asking again could fix (network, timeout, 5xx, ai_unavailable, empty reply) and false for a refusal that is the student's
  own (a quota / plan code: read how `apiErrorMessage` and lib/api-response.ts tell them apart; the tutor's `retryable` in app/ai-tutor-chrome.tsx is the precedent).
- ExplainPanel takes optional `error` and `onRetry`: the label stays `quiz.why`, the muted error line is drawn in place of the reason, and when `onRetry`
  is given a `btn-ghost` "Try again" (`t("common.retry")`, already in all ten locales; confirm the key name) of at least 44 px. The panel keeps its min-height so Next does not move.
- Try again calls `explain()` again for the same turn (same question, same pick, same cards): skeleton, then the reason, kept for the results row by the
  existing `keepReason`. It must go through `beginExplain`/`replyApplies` (lib/explain-turn.ts) so a late reply never lands on the next question, and Next stays pressable throughout.
- The verdict line must not promise a reason that is not there: with an error and no explanation it reads as it does when there is none (see `verdictLineKey`'s third argument).
- With the AI down, the existing AiDownNote wording may be shown under the error if cheap (`useAiDown` exists in lib/use-ai-health.ts; import only, do not edit that file).

## Owned files
app/quiz/[id]/page.tsx · components/study-fx/ExplainPanel.tsx · tests/quiz-explain-panel.test.ts (new) · tests/explain-turn.test.ts only if lib/explain-turn.ts needs a case (then own lib/explain-turn.ts too)

## Reproduce before / measure after (local build, fake Supabase, /api/quiz and /api/quiz-explain answered by your harness; no model call)
- 502 once, then 200. Before: no button inside the Why panel; the error sentence sits under "Why". After: Try again is there; one tap shows the skeleton then
  the explanation; the results page shows that reason on that row; exactly 2 POSTs to /api/quiz-explain.
- 429 quota refusal: its sentence, no retry button. Network drop (abort): retry button.
- Press Try again then Next within 100 ms: the reply does not paint on the next question; tap-to-next under 50 ms.
- en 390x844 and ko / de 320x568: button on screen, no horizontal overflow, Next where it was (measure its rect before and after the failure).

## Tests that must fail on main
Source pins (tests/strip-comments helper): `explain()` no longer passes a failure sentence to `setExplanation`; ExplainPanel accepts `error`/`onRetry` and renders
`common.retry`; a pure helper for "is this failure retryable" (put it in the page's lib if you add one, e.g. lib/explain-failure.ts, owned) with cases for 502,
timeout, quota. Mutants: retry offered on a quota refusal; failure text stored as the explanation; each must fail.

## Do not change
The explain request body, lib/explain-prompt.ts, app/api/quiz-explain/route.ts, the quiz run store, the keyboard handling, any dictionary (no new key),
lib/use-ai-health.ts. Lean wave: tsc + your test files + eslint on touched files. Hard rules: fake Supabase only, kill switch on, never push.
