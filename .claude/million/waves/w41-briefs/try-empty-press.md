# try-empty-press — the /try button answers a press on an empty box

## Problem (verified on main)
app/try/page.tsx:2485: `disabled={streaming || reading || justRefused || (mounted && (topicOpen ?
!topicFits(topic) : notes.trim().length === 0))}`. After hydration an empty box disables the paid
ad's one button (`disabled:opacity-60`). A disabled button dispatches no click (the page's own
comment, :852-861), so a press gets no focus, no message, no scroll. The pre-hydration form action
(:2461-2466) also returns silently on an empty box. Meanwhile generate() already has the right
answer for too-little text: the `demoTooShort(typed)` branch (:1510-1530) sets
`growth.try.needMore` with a count (`demoCharsToGo`), and calls `revealError("nearest")`.
demoTooShort/demoCharsToGo: lib/demo-limits.ts:41,51. Pins: tests/try-within-reach.test.ts:65-85
and tests/try-topic.test.ts:558 hold the empty-box clause in `disabled` as deliberate.
Session 50 (d)3: held back until try-first-paint landed (265cbe8, landed).

## Who / cost
Every ad visitor who presses "Get my 6 flashcards" before pasting — the natural first move. They
see a grey button ignore them on the paid page. Frequency unmeasured; the fix is plainly right.

## Fix
- Drop only the notes-empty clause from `disabled`: keep streaming, reading, justRefused, and the
  topic rule (`mounted && topicOpen && !topicFits(topic)`). Keep the empty box visually quieter if
  wanted via a class driven by state (e.g. `opacity-60` when mounted && !topicOpen && empty), but
  the button must stay focusable/clickable and NOT carry `disabled`. Prefer no aria-disabled (it
  would announce a press that does something as unavailable).
- An empty-box press runs generate(), which already lands in the demoTooShort branch and shows
  needMore with the count. Add: when the box is empty (or in that branch generally), focus the
  textarea (`notesRef.current?.focus({ preventScroll: true })`) after revealing the message, so
  the keyboard comes up on the box. Make sure nothing in the empty path calls /api/try, records a
  demo attempt, sets `attempted`, or burns the paste rescue.
- Form-action replay (:2461-2466): same — an empty box goes to the same feedback, not a silent
  return. Unfit topic stays silent there as today (the button is disabled for it).
- No new i18n key (needMore already exists in all ten locales).

## Owned files
app/try/page.tsx, tests/try-within-reach.test.ts, tests/try-topic.test.ts (the :558 pin only),
new tests/try-empty-press.test.ts.

## Tests that must fail on main
- try-empty-press: the primary button's `disabled` no longer contains the notes-empty clause, the
  topic clause is still there, and the empty-notes path in generate() focuses notesRef and never
  reaches the fetch. Prefer a behavioural test if the generate pre-check can be extracted as a pure
  helper; else source pins with a mutation check.
- Update try-within-reach's "not born disabled" pin to the new shape (premise note with date, as the
  file already does) — `mounted` must still gate whatever empty-box styling there is.

## Reproduce / measure (heavy steps under the flock lock)
Headless Chromium on a local build, fake Supabase, kill switch, /api/try intercepted (never sent),
390x844 and 320x568, en + si. Before: press with empty box -> activeElement unchanged, no
role=alert/status text. After: needMore line visible, activeElement is the notes textarea, 0
/api/try requests. A pasted press still starts a run (intercepted). Tap a press before hydration on
an empty box: same feedback after hydration. tap-target, try-early-press, try-first-paint green.

## Must not change
The first-paint table/script, fpText marks, the topic rule, the sample door, demo caps, /api/try.
