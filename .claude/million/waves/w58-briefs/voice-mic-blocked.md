# voice-mic-blocked — a blocked microphone on the voice tutor names the permission and offers the typed tutor

Size S. Base: main 112a1b29.

## Problem (verified on main, `app/voice-tutor/page.tsx`)
`rec.onerror` (:1040-1055) treats every error except `no-speech` alike:
`setStatusText(voiceTutor.micError); setPhase("idle")`. The catch around
`rec.start()` (:1058-1065) does the same. A denied permission
(`e.error === "not-allowed"` or `"service-not-allowed"`) is never re-asked
by the browser, so "Mic error — tap to retry" is a loop. The typed-tutor
button exists only on the unsupported-browser screen (:1243,
`data-open-text-tutor`). A translated sentence for exactly this state exists
in all ten locales and is unused here: `live.micDenied`
(lib/i18n/dictionaries/en.ts:2035); `voiceTutor.textTutorHere` (:1199) too.
Auditor's walk at 390x844 with SpeechRecognition stubbed to raise
`not-allowed`: the orb loops; and from a pack's "Study with Tutor" the
lecture auto-starts, spends one of 10 free replies, speaks a paragraph, then
the mic reopen fails and the screen settles on the mic error with only End
session. Screenshots: scratchpad/w58/tutor/shots/voice-denied-1-en-390.png,
lecture-denied-en.png.

## Who and cost
Every student who taps Block, or whose in-app browser, iOS Safari or school
laptop has the mic off. On a phone the pack page's only tutor button leads
here, so this is their first tutor experience: the feature the Pro wall
sells reads as broken, and a free reply is spent on a lecture that cannot
go on.

## Fix (this page only)
- In `rec.onerror` and the `rec.start()` catch, branch on a permission
  refusal: set a `micBlocked` state, show `t("live.micDenied")` as the
  status instead of `voiceTutor.micError`. A synchronous throw carries no
  `error` field: treat it as blocked only if it is a `NotAllowedError`
  (check `name`), otherwise keep the generic line.
- While `micBlocked`, draw under the orb the same sentence and button the
  unsupported screen uses: `t("voiceTutor.textTutorHere")` and the
  `data-open-text-tutor` button dispatching `open-ai-tutor` (reuse the
  existing handler; see tests/voice-tutor-opens-tutor.test.ts for how it is
  pinned). 44 px tap area.
- Clear `micBlocked` on the next successful `onstart`.
- The `phaseRef.current === "speaking"` early return stays first: a mic that
  fails mid-reply must not cut the lecture; set `micBlocked` there too if
  the error is a refusal, so the offer is on screen when the reply ends.
- If cheap and safe: do not auto-start a `mode=lecture` reply when the
  Permissions API already answers `denied` for the microphone
  (`navigator.permissions.query` is not everywhere; treat a throw as
  unknown). Skip this if it touches the lecture start in more than a guard.
No new dictionary keys.

## Owned files
- app/voice-tutor/page.tsx
- tests/voice-tutor-mic-blocked.test.ts (new)

## Reproduce before / measure after
Stub SpeechRecognition so `start()` fires `onerror({error:"not-allowed"})`,
/api/chat canned in the page. Before: status "Mic error — tap to retry", no
`[data-open-text-tutor]`. After, en and ko at 390x844 and 320x568: the
`live.micDenied` sentence, a `[data-open-text-tutor]` button whose click
opens the tutor sheet (`[role=dialog]` visible), no horizontal overflow; the
status is announced (the page's existing live region). A `no-speech` error
still restarts listening; an `audio-capture`/`network` error still shows the
generic line; a later successful start removes the offer.

## Tests that must fail on main
tests/voice-tutor-mic-blocked.test.ts, source-level: the handler names
`not-allowed` and `service-not-allowed`, uses `live.micDenied`, and the
blocked state draws a second `data-open-text-tutor`. If you extract the
error -> state decision into a small pure function in the page (or a new
lib file you then own), unit-test it. Mutation: drop the branch; restore by
shasum.

## Do not change
- app/ai-tutor-chrome.tsx (another item owns it), tests/ai-down-screens.test.ts
  (it pins this page's one `useAiDown(` call and
  `useState<VoiceMessage[]>([])`: keep both), lib/speech.ts, the
  dictionaries.
- Hard rules: /api/chat answered in the page, fake Supabase, kill switch, no
  live model call.
