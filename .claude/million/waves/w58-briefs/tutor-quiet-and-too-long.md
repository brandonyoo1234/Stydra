# tutor-quiet-and-too-long — closing the phone tutor stops it talking, failures are not read aloud, and an over-long question is stopped before it is sent

Size M (two fixes that share `app/ai-tutor-chrome.tsx`). Base: main 112a1b29.

## A. Speech (verified)
`app/ai-tutor-chrome.tsx:648` `speak(reply)` runs for every reply, including
a failed turn, an outage sentence and the free-plan quota wall. The sheet's
close paths (:1197 Escape, :1225 backdrop, :1273 X) call only `onClose`;
`stopSpeaking` (:184) is wired only to the in-sheet link (:1359) and to
unmount (:106-110). Auditor's walk at 390x844 with a queueing
speechSynthesis stub: after Close the phone keeps reading a 900-word answer
with no Stop anywhere on screen, through a tab change, 12 s later still
going; in ko the upgrade pitch was read aloud. Shots:
scratchpad/w58/tutor/shots/speak-open-390.png, speak-closed-390.png.
Cost: every typed-tutor user on a phone with the volume up; closing the
sheet is how anyone makes it stop, and it does not, in a library.
Fix: in `MobileAISheet` an effect that calls `stopSpeaking()` and
`stopListening()` when `open` goes from true to false (not on mount). In
the send path, speak only a turn that is not failed (`if (!failed)
speak(reply)`, using whatever the function already knows as failure: a
refused, thrown or quota turn). The md+ rail keeps its visible stop link.

## B. Over 4,000 characters (verified)
:568 `if (!retry) setInput("")` runs before any length check; the inputs
(:1033, :1371) have no limit; `MAX_MESSAGE_CHARS = 4_000`
(lib/input-limits.ts:64) is enforced only by the route, which answers 413
`text_too_long`, drawn as `errors.textTooLong`, a sentence about splitting
uploads into packs. `lib/tutor-turn.ts:53-56` `retryableFailure` treats it
as retryable, so Try again resends the same text and fails again, each
press on the burst limiter. The pasted text is gone from the box.
Fix: in the send function, after the existing first line (see pin below),
if `text.length > MAX_MESSAGE_CHARS`: do not clear the box, do not send, and
show a one-line `role="status"` note above the composer in both the rail
and the sheet, cleared on the next input change. New key `tutor.tooLong`
with `{size}` and `{limit}`, e.g. "That question is {size} characters and
the tutor reads up to {limit}. Trim it and send again." Format the numbers
the way `errors.textTooLong` does. Add `text_too_long` and `text_missing`
to the non-retryable set in `retryableFailure`.

## Owned files
- app/ai-tutor-chrome.tsx
- lib/tutor-turn.ts
- the ten dictionaries under lib/i18n/dictionaries/ (one key each; take the
  list from `LOCALES` in lib/i18n/config.ts)
- HANDOFF-CONVERSION.md line 2237 only: the key count 1,694 -> 1,695 (you
  are the only w58 item adding a key; a docs test checks the number)
- tests/tutor-speech-close.test.ts (new), tests/tutor-too-long.test.ts (new)

## Reproduce before / measure after
A: `speechSynthesis.speak/cancel` spied, /api/chat canned in the page, 390
wide: send, press Close -> before, cancel count unchanged; after, cancel
called and the queue empty; the same by Escape and backdrop. /api/chat
answering 429 `quota_chat_free`, a 502 outage, or a dropped fetch: `speak`
not called, bubble text unchanged; a good reply is still spoken.
B: a 4,600-character value, Enter. Before: POST /api/chat, empty box, Try
again. After: no request, the box still holds all 4,600 characters, the note
shows both numbers in en and ko at 320 and 390 with no overflow, no Try
again; trimmed to 3,900, Enter sends once and the note is gone.

## Tests that must fail on main
- tutor-speech-close: the sheet's close effect calls `stopSpeaking` and
  `stopListening`; `speak(` is guarded by not-failed.
- tutor-too-long: `retryableFailure("text_too_long") === false`,
  `"text_missing"` false, `"rate_burst"` and `undefined` still true; the
  send path compares against `MAX_MESSAGE_CHARS` before `setInput("")`;
  `tutor.tooLong` keeps `{size}` and `{limit}` in all ten.
Mutations: remove the close effect; move the length check after the clear.
Restore by shasum.

## Do not change
- tests/ai-down-screens.test.ts (owned by outage-screens-rest) pins this
  file: `if (!text.trim() || loading) return;` followed directly by
  `setFailCode(null);`, one `useAiDown(` call, and the `lastTurn` lines.
  Put the length check after `setFailCode(null);`.
- No transcript persistence (a tutor store was considered and left out).
- lib/input-limits.ts, app/api/chat/route.ts, lib/speech.ts,
  app/voice-tutor/page.tsx.
- Run every tests/tutor-*.test.ts, tests/i18n.test.ts, tests/docs.test.ts,
  tests/status-announced.test.ts, tsc (ten dictionaries must agree).
- Hard rules: /api/chat answered in the page, fake Supabase, kill switch.
