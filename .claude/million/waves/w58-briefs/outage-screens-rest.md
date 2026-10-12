# outage-screens-rest — the SEO paste demo, Live Notes, Deep dive and Podcast recap say an outage is ours

Size M. Base: main 112a1b29. w57 did the tutor, /solve, the voice tutor and
/try; these four were not reached.

## Problem (verified on main)
An outage answers 502 `ai_unavailable`, "Couldn't reach the AI just now. Try
again in a moment." (lib/ai-error.ts). None of these imports
`lib/use-ai-health`:
- `components/UseCaseDemo.tsx:196-212`: shows the route's English sentence
  and nothing else. It is the generator on /free-flashcard-maker,
  /pdf-to-flashcards, /powerpoint-to-flashcards,
  /handwritten-notes-to-flashcards, /youtube-to-notes.
- `app/notes/page.tsx:719-722` -> `apiErrorMessage(r, t, "errors.failed")`,
  after a recorded lecture.
- `app/deepdive/page.tsx:255`.
- `app/podcast/page.tsx:449,475`.

## Who and cost
Production has been down for days. "Try again in a moment" reads as the
visitor's connection or their notes: a stranger from search retries and
leaves; a student with fifty minutes of lecture on screen keeps pressing
Generate. Search brings about 17 clicks a month, so the SEO half is small;
it is still the outage state of five indexed pages.

## Fix
In the three signed-in screens keep the failure's code beside the message
(state that starts null) and add exactly one
`const aiDown = useAiDown(isAiOutageCode(failCode) && error !== null)` and
`{aiDown && <AiDownNote text={t("errors.aiDownShort")} />}` under the
existing alert. Existing key, ten locales already. Clear the code wherever
the error is cleared, so a later quota or save failure draws no note.
In `UseCaseDemo` (English only, no `t`): keep `failure.code`, ask health the
same way, and draw one fixed English line under the error: "This is on our
side, not your connection or your notes. Making cards is paused for everyone
right now; what you pasted is still in the box." Check the box really is
kept before saying so.
Add the four files to `SCREENS` in tests/ai-down-screens.test.ts. That test
pins the import lines, `{aiDown && <AiDownNote `, one `useAiDown(` call per
file, and an argument starting
`isAiOutageCode((failCode|failure?.code|lastShown?.code)) && ` with no
`||` and no bare `true`: write to it.

## Owned files
- components/UseCaseDemo.tsx
- app/notes/page.tsx
- app/deepdive/page.tsx
- app/podcast/page.tsx
- tests/ai-down-screens.test.ts

## Reproduce before / measure after
Harness, each route answered inside the page with 502
`{code:"ai_unavailable"}` and health 503 `{ok:false}` (/api/try and
/api/generate are intercepted, never served): before, only the "Try again in
a moment" sentence; after, exactly one `[data-ai-down][role=status]` under
the alert on each of the four, en and si (ko for one), 390 and 320 wide, no
horizontal overflow. With health 200, 500 or rejecting: none. With a quota
or plan refusal: none, and no request to /api/health/ai. On arrival with no
failure: no health request. Podcast and Deep dive are behind plan walls: use
a Pro/Max fake account.

## Tests that must fail on main
tests/ai-down-screens.test.ts with the four new rows. Mutation: remove the
hook from one of the four, the test fails; restore by shasum.

## Do not change
- lib/use-ai-health.ts, components/AiDownNote.tsx, the dictionaries, the
  routes, app/try/page.tsx, app/ai-tutor-chrome.tsx, app/solve/page.tsx,
  app/voice-tutor/page.tsx (other items own the tutor and the voice tutor;
  their rows in this test stay as they are).
- Podcast's `setSelectedPack(null)` on failure is out of scope unless the
  note cannot be drawn without it; say what you found.
- Run tests/status-announced.test.ts (every message drawn from state is
  announced) and the first-load budget is not touched by these pages.
- Hard rules: fake Supabase, kill switch, no production browser.
