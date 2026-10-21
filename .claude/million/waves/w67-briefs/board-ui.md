# w67 brief: board-ui (mounting, speech sync, Free lock UI, i18n)

Read `/Users/brandon/.stydra-waves/w67/spec/SPEC67.md` sections 4, 6, 7, 8 (the
contract). The server half is built in parallel by board-reply: test against
hand-written reply fixtures, never import `lib/whiteboard/reply.ts`.
Token-efficient: plan briefly, open only what you need by line range, short report.

## Owned files (only these)
- `components/TutorBoard.tsx` (new): props `{ raw: unknown; locked?: boolean;
  more?: number; newest: boolean; speech: BoardSpeech | null }`; reads raw per
  SPEC67 4 (validateBoard, re-copy `degraded`, layoutBoard; null -> renders
  nothing); renders `components/Whiteboard.tsx` (read-only) with `drive` when
  speech-driven, else undriven `autoPlay={newest}`; the lock row of SPEC67 7.
- `lib/board-speech.ts` (new): a pure sequencer `speakBoard(steps, deps)` where
  `deps = { speak, stopSpeaking, onDrive, onDone, setTimeout }`; implements
  SPEC67 6 (order, pause/play/next/previous/replay, outcome fallback, watchdog,
  superseded, abort). No React, so it is unit-testable.
- `app/ai-tutor-chrome.tsx` (both message lists), `app/voice-tutor/page.tsx`,
  `app/solve/page.tsx`: send `board: true`; read the three optional fields from
  the existing `readApi<...>` generic; keep them on the message in memory only
  (strip from `history` and from anything persisted); mount TutorBoard via
  `next/dynamic` (`ssr: false`) only when a reply has a board.
- `lib/i18n/dictionaries/*.ts` (all ten): `whiteboard.moreSteps`
  ("{count} more steps on the whiteboard"), `whiteboard.unlockPro`
  ("Unlock the full whiteboard with Pro"), real translations.
- `HANDOFF-CONVERSION.md` key count 1,709 -> 1,711 (what tests/docs.test.ts reads).
- `tests/tutor-board.test.ts` (new), `tests/fixtures/tutor-board/*.json` (new:
  a chat reply with a full board, a locked one, a corrupt `board`, none).
- `tests/first-load-budget.test.ts` only if en.ts growth moves /upgrade over
  232,805; document the bytes there as w66 did.
Do NOT touch components/whiteboard/**, components/Whiteboard.tsx, lib/whiteboard/**,
the API routes, lib/rate-limit.ts (other items own them).

## Behaviour to keep
Voice tutor: mic-blocked handling, the webview strip/`BrowserHint`, paid walls,
barge-in, the `useLeaveSignal` signal on every speak, mic hand-back on the whole
reply's end (now the last step's `onEnd`). Typed tutor: `speak(reply)` only when
voice is on, stop-speaking button stops the board sequence too. Locked board:
speech is today's `speak(reply)`. Every existing test of these screens stays
green (grep tests/ for each file name before editing; source-shape tests are common).

## UI rules
Unlock row: `<Link href="/upgrade">`, 44 px tall, S.accent text, no price, only
when `boardLocked`. Board width 100%, max 520 px, centred in the bubble/column;
360 px with no horizontal scroll. Nothing new uses a colour outside the theme tokens.

## Tests (`tests/tutor-board.test.ts`, node:test)
- sequencer with a fake speak: steps spoken in order; durationMs = chars x 65;
  onDone only after the last onEnd; pause stops and holds; play re-speaks the
  current step; next/previous/replay; first outcome "unsupported" -> fallback
  callback, no further speaks; "superseded" stops; watchdog advances; abort stops.
- reading fixtures: full -> N steps laid; locked -> 1 step + `more`; corrupt ->
  null, no throw; degraded copied.
- source checks: each of the three screens sends `board: true`, imports
  TutorBoard through `dynamic(`, and never puts `board` into history.
- render TutorBoard (react-dom/server) locked: has the /upgrade link and the
  two keys; unlocked: no link.

## Checks
`npx tsc --noEmit`; your test file plus tests/i18n.test.ts, tests/docs.test.ts
and the existing tests naming your three screens; eslint on your files. Skip the
full build/suite. Optional harness shot at 360/1280: fake Supabase, kill switch,
/api/chat answered by your fixture, own Chrome profile and port. No live model
call. Commit on your branch with the Co-Authored-By line. Report in under 5 lines.
