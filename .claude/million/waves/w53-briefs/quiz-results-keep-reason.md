# quiz-results-keep-reason (M) — the quiz results keep the "why" a student was shown

Main: d75ac8f3. Line numbers are `app/quiz/[id]/page.tsx` unless named.

## Problem and evidence
- :110 holds ONE `explanation` string for the question on screen; `leaveQuestion()` :588-593 nulls it on Next; the
  results rows :1252-1278 draw only `quiz.yourAnswer` and `quiz.correctLabel`. lib/quiz-run-store.ts `StoredQuiz` (:53)
  has no explanation field, and the comment at :1064 records that a resumed quiz has the wrong answer but not its reason.
- The audit walked it with canned replies (en 390x844 with 4 and 7 misses, ko and si 320x568): each miss draws the
  ExplainPanel with its reason during the quiz; the results list has none of that text.
  Shots: scratchpad/w53-delight/shots/quiz-en-390-q02-wrong-c-explained.png vs quiz-en-390bad-zz-results-b-settled.png.
Who: every student who misses a question, on the screen they stop on after every quiz. The reason is a metered model
call already paid for and is on screen only until Next. No new model call is needed.

## Fix
- `explanations: (string | null)[]` state beside `answers`. Where an ok reply sets the explanation (~:570) also store
  the text at that question's index — ok replies only, never `quiz.explainFailed`, a refusal or an error sentence; use
  the turn's own question index (`replyApplies`/`turnOf`), not `current`, so a late reply cannot land on the wrong row.
- Results rows: under the Correct line of a missed row that has a stored reason, draw it as a short muted paragraph
  under the label the ExplainPanel already uses, through the same prose renderer (line breaks and code kept, no markdown
  marks). A row with no stored reason stays exactly as today. No refetch.
- lib/quiz-run-store.ts: optional `explanations?: (string | null)[]` on `StoredQuiz`, validated on read (array of
  string|null, same length as questions, else dropped), tolerated when absent, and counted against `MAX_QUIZ_CHARS` so a
  long reason cannot push the run out of storage (drop the reasons before dropping the run). On resume of a missed
  question show its stored reason instead of nothing; a finished run reloaded keeps them on the results.
- Rider, copy only: `quiz.wrong2` claims the pick was near ("Close. The reason is below.") on questions 2, 6 and 10
  whatever was picked (lib/quiz-verdict.ts rotates by index). Replace with a sentence that makes no such claim in en
  ("Not that one. The reason is below."), de ("Fast."), es ("Casi."), fr ("Presque."), pt ("Quase."), ja ("惜しい。"),
  zh ("差一点。"), hi ("लगभग।") and si ("ආසන්නයි."). ko ("아쉽습니다.") makes no such claim: leave it. Keep each
  locale's register and rough length; it must differ from that locale's wrong1/3/4. tests/ko-register.test.ts,
  tests/quiz-verdict-seen.test.ts and tests/quiz-progress.test.ts name these keys: run them.

## Owned files
app/quiz/[id]/page.tsx, lib/quiz-run-store.ts, tests/quiz-run-store.test.ts, tests/quiz-results-keep-the-reason.test.ts (new);
the `wrong2` line in the nine dictionaries named above (dictionaries are shared: touch only that line).

## Tests that must fail on main
- tests/quiz-run-store.test.ts: save/read round-trips `explanations`; a stored run without the field reads as before; a
  wrong-length or non-string array is dropped without losing the run; an over-cap run sheds reasons first.
- tests/quiz-results-keep-the-reason.test.ts: source pins that the ok branch stores by the turn's index, that the failure
  branches do not, and that the results row draws the stored reason; plus a pure helper test if one is extracted.
  Mutation: store on the failure branch too → red.

## Reproduce before / measure after (harness: production build, fake Supabase, kill switch, /api/quiz and /api/quiz-explain canned in the page)
en 390x844 and ko 320x568: miss 4, wait for each reason, finish. Before: results DOM has none of the canned reasons.
After: each missed row whose reason arrived shows it; a row whose Next was pressed before the reply shows none and no
error sentence; reload mid-quiz and on the results and the reasons survive; POSTs to /api/quiz-explain unchanged (one per
miss); no sideways scroll at 320; the missed-cards-first order and the pinned buttons are where they were.

## Do not
Call a model. Add a refetch on the results. Change the verdict rotation or keys, the study-day logging (`studyLogged`),
or the keyboard handlers. The midnight study-day case was dropped: leave it.

## Rules for every w53 item
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch failing every non-local request before Chrome starts. No production writes, no /api/generate or /api/try through a server, no production page in a browser, no cron/push/email, no Lemon Squeezy/Meta/Vercel env/DDL, no live Anthropic calls, never print secrets, never push. Mutation-test with a shasum backup and restore byte-for-byte.
Machine: up to sixteen siblings build at once. Iterate with `npx tsc --noEmit` and `npx tsx --test tests/<name>.test.ts`; build with `NODE_OPTIONS=--max-old-space-size=3072`, retry after two minutes if it dies of memory; headless installed Chrome with its own --user-data-dir and a debugging port from your range.
