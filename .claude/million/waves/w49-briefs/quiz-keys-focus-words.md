# quiz-keys-focus-words — the quiz cannot be taken from the keyboard, loses focus on every answer, says nothing back in words, and draws the model's raw text

One page, so one engineer. Build in this order; 1-2 are the item, 3-4 wanted, say which landed.

## 1. Focus hand-off to Next never fires in real Chrome (verified in source)
lib/focus-on-arrival.ts:95 `if (document.activeElement && document.activeElement !== document.body) return;` — when the effect runs, Chrome still reports the just-disabled option (app/quiz/[id]/page.tsx:851 `disabled={selected !== null}`) as activeElement and moves focus to body a frame later, so the rescue wired at :222 is skipped every time. Auditor trace in installed Chrome: option -> BUTTON[disabled] at first rAF -> BODY from the second rAF on, Next never focused. tests/quiz-options-stop-being-controls.test.ts is green because its fake React moves focus synchronously. After Next and after Start quiz, activeElement is BODY too.
Fix: in useFocusRescue treat a disabled or disconnected active element as nobody standing there (`a && a !== document.body && a.isConnected && !a.matches(":disabled")` -> return). The quiz is the hook's only caller (lib/next-press.ts:11 only mentions it; re-grep). In the page, when `current` advances or the first question arrives, focus the question heading (tabIndex={-1}, no visible outline change for mouse users, preventScroll) only if focus is on body or a disabled/removed element. Extend the fake-React test so a disabled element stays activeElement during the effect.

## 2. No key picks an answer or advances
The page has no window keydown listener (pack study has one at app/pack/[id]/page.tsx:752-769, ReviewSession at :580). Options carry A/B/C/D badges.
Fix: one window keydown effect guarded by isShortcutBlocked (lib/keyboard.ts:29) and the page's existing heldKey guard (:567): while unanswered, 1-4 and a-d call handleAnswer(i) when that option exists; once answered, Enter, Space or ArrowRight call handleNext() unless the event target is itself a button/link (pressesAButton, so a focused Next does not fire twice). It must go through the same single-flight answer path and the 400 ms Next guard (lib/next-press.ts) as a click; do not change that guard. No new visible string. Put the key -> option mapping in lib/keyboard.ts as a pure function.

## 3. Words back on an answer, halfway / last question (owner asked for the loop to be more fun)
The verdict is colour plus a tick; the words are sr-only (:881-884). Header right slot (:805-807) shows "{count} answered".
Fix: a visible one-line verdict at the top of the existing answer panel, in a slot whose height is reserved when the panel mounts: 4 short lines per outcome (quiz.right1..4, quiz.wrong1..4), picked by question index modulo 4 (deterministic); wrong lines are kind and point at the explanation. Keep the sr-only verdict as the announced text; the visible line is aria-hidden. Class study-fx-reveal (no globals.css edit). The right slot reads "Halfway" on question ceil(n/2) and "Last question" on the last, fixed min-width, else today's text; helpers in lib/quiz-progress.ts. 10 keys, ten locales, each short enough for one line at 320 in ko/si/de.

## 4. Raw model text
:828 `{questions[current].question}`, :862 `{option}`, :1108 `{q.question}` are drawn raw. Wrap each in <ModelProse text=… /> from "@/components/ModelProse" (do not edit that file). Do not touch the string that feeds the explain request (~:493) or stored runs.

## Owned files
app/quiz/[id]/page.tsx, lib/focus-on-arrival.ts, lib/keyboard.ts, lib/quiz-progress.ts, tests/quiz-options-stop-being-controls.test.ts, tests/keyboard.test.ts, tests/quiz-progress.test.ts, tests/quiz-keys.test.ts (new), the ten dictionaries, HANDOFF-CONVERSION.md (count only).

## Before / after (harness: fake Supabase, /api/quiz and /api/quiz-explain canned in-page; installed Chrome, 1280x720 and 390x844; wait >= 450 ms after an answer before Next)
1: focus option A, click it, read document.activeElement at 300 ms: before BODY, after the Next button; after Next: the new question heading, never BODY. 2: press "2" -> option B marked, focus on Next (before: nothing); Enter -> "Question 2 of N", exactly one step, and a held Enter does not skip; "1" typed in the tutor rail input picks nothing; Tab to an option + Enter answers once, Enter again advances once. 3: Q1-Q4 right -> four different lines; exactly one announced verdict per answer in the accessibility tree; answer panel and Next button boxes identical with and without the line (CLS 0 over a run); 320x568 ko and si, no wrap, no overflow; reduced motion: no animation. 4: a canned question with "**x**" and "\( x^2 \)" shows 0 marks.

## Tests that must fail on main
quiz-options-stop-being-controls (disabled element still active during the effect -> Next gets focus; mutant: old guard -> red). keyboard: the key -> option map (1-4, a-d, out of range, modifiers). quiz-keys: source-tied checks for the guards. quiz-progress: line index 0..9 and halfway/last for n = 1, 2, 5, 10.
Run every tests/quiz-*.test.ts and tests/next-press*.test.ts.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
