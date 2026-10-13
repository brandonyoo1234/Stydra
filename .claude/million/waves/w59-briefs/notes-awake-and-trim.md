# notes-awake-and-trim — Live Notes and the recap player ask the phone to stay awake, and a lecture over the limit gets a one-press "use the first 80,000"

## A. Nothing keeps the screen on (main 8725da3e)
`grep -rn "wakeLock\|mediaSession" app lib components` returns nothing (planner re-ran it). app/notes/page.tsx `startRecording` :598 starts a setInterval
timer (:616) and a stall watchdog (:621); neither it nor app/podcast/page.tsx listens for visibilitychange. The recap is read by speechSynthesis
(app/podcast/page.tsx `speak` :192, lib/speech.ts). Auditor: spy on `navigator.wakeLock.request`, press Start recording → 0 requests at en 390, ko 390,
en 320, si 320; hiding the page 8 s mid-recording and returning drew nothing ("00:40 | Recording in progress…").
Who / cost: Live Notes is the free feature that makes a first pack from nothing typed, and it is sold as "Record your lecture": phone on the desk,
untouched, 40 minutes. Auto-lock is 30 s to 2 min, the page is then hidden and recognition stops; the lecture cannot be recorded twice. The Max recap
("review on the walk to class") stops the same way. Not reproduced on a real phone: the lock itself is inferred, the missing call is not.
Fix:
- New lib/wake-lock.ts, pure enough to test with a fake navigator/document: `holdAwake(): () => void` requests `navigator.wakeLock.request("screen")` in
  try/catch, re-requests on `visibilitychange` → visible while still held (the browser drops the sentinel when the page is hidden), and the returned release
  is idempotent. No API, a rejection, or a release before the request settles all end quietly with nothing held.
- app/notes/page.tsx: hold in `startRecording`, release in `stopRecording` (:638), on every other path that ends a recording (error, stall, wall), and on unmount.
- app/podcast/page.tsx: hold while speech is actually playing (`playing` true), release on pause, stop, end, error and unmount.
- Coming back to /notes after the page was hidden mid-recording: if recognition has stopped, the screen must not go on reading "Recording in progress…".
  Read what `onend` / the watchdog already do on return; if the state is already corrected, leave it and say so in your notes; do not invent copy.

## B. Over 80,000 characters is a dead end (app/notes/page.tsx:1288-1296)
`t("live.tooLong", { count: hint.over })` is drawn, Generate is disabled, and the only way on is deleting thousands of characters in a textarea on a phone.
/upload has the button: app/upload/page.tsx:3024-3033 `setNotes(cutAtBoundary(notes, MAX_NOTES_CHARS))` labelled `t("upload.useFirstChars", { count })`
(key in all ten locales; `cutAtBoundary` is lib/notes-limits.ts:335). app/notes/page.tsx references neither. Rare (starts near 90 minutes of speech), but each case is a whole lecture.
Fix: under the tooLong line, when `!recording && hint?.kind === "long"`, the same button: set `transcript` state, `transcriptRef.current` and the kept draft
(`keepDraft`, :430) to `cutAtBoundary(transcript, MAX_NOTES_CHARS)`. 44 px tap area (`tap relative` as /upload). No new key.

## Owned files
lib/wake-lock.ts (new) · app/notes/page.tsx · app/podcast/page.tsx · tests/wake-lock.test.ts (new) · tests/notes-limits.test.ts or a new tests/notes-too-long-button.test.ts

## Reproduce before / measure after (local build, fake Supabase, speech recognition and speechSynthesis stubbed in-page, /api/podcast answered by your harness)
- Counter around `navigator.wakeLock.request`: before 0 on Start recording and 0 when a recap starts speaking. After: 1 on Start recording, sentinel released
  on Stop; hide and show the page while recording → a second request; 1 when the recap starts, released on pause / end. With `navigator.wakeLock` deleted: no error, no console message.
- Inject a final recognition result of 91,000+ characters, Stop: before, Generate disabled and no shortening control; after, the button; one press leaves <= 80,000
  characters cut at a boundary, the tooLong line gone, Generate enabled, and a reload restores the shortened draft. en 390x844 and si 320x568, no overflow.

## Tests that must fail on main
tests/wake-lock.test.ts with a fake navigator and document: request on hold; release releases; re-request on visible while held and not after release; no API →
no throw; a rejected request → no throw and a later hold still works; release before the request resolves releases the late sentinel.
Source pins: notes page calls the hold in startRecording and the release in stopRecording; podcast page ties it to playing; notes page has `upload.useFirstChars`
with `cutAtBoundary`. Mutants: never re-request on visible; leak the late sentinel.

## Do not change
The recognition restart logic, the draft store (lib/notes-draft.ts), MAX_NOTES_CHARS, lib/speech.ts, the podcast wall and its copy (another item edits the
dictionaries' podcast lines), any dictionary. Never grant or use a real microphone in the harness. Lean wave: tsc + your test files + eslint on touched files.
Hard rules: fake Supabase only, kill switch on, /api/generate intercepted, no live model call, never push.
