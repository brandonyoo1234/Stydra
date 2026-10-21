# w68 brief: voice-tutor-layout

Repo /Users/brandon/memora, your own worktree/branch from the wave script.
Read /Users/brandon/.stydra-waves/w68/spec/SPEC68.md section A first (the
wireframe, the one indicator, the controls, what is removed, what stays).

## You own (nobody else edits these)
- app/voice-tutor/page.tsx (and any new presentational file under app/voice-tutor/)
- lib/i18n/dictionaries/*.ts (all ten), HANDOFF-CONVERSION.md's key-count line
- tests/tutor-board.test.ts, and any test that reads app/voice-tutor/page.tsx
  (`grep -l voice-tutor/page tests/`) that your markup change breaks
- new tests/voice-tutor-calm.test.ts

Do NOT edit components/TutorBoard.tsx, components/whiteboard/*, lib/whiteboard/*,
app/ai-tutor-chrome.tsx (board-drawing-fixes) or lib/whiteboard/reply.ts,
app/api/* (board-reply-fixes). If you need a change there, write it in your
report instead.

## Do
1. Rewrite only the JSX return of VoiceTutorInner (from `return (\n    <main id="main"`
   to its end) and delete TutorOrb/SoundWave/keyframes. Keep every hook,
   handler and state as is: `handleOrbClick`, `orb` (OrbAction), `toggleSession`,
   `shownStatus`, `micBlocked`, `latestBoard`/`boardSpeechFor`, `usage`,
   `aiDown`, `shownMessages`, the pack menu (listbox + useDropdownKeys).
   The `!speechSupported` panel keeps its structure (BrowserHint under
   `inAppBrowser`, TextTutorOffer); only drop decoration there if a test allows.
2. Layout per SPEC A: top bar (logo + pack pill), Free meter + amber quota
   box, board stage (TutorBoard when `latestBoard?.boardId`, else the last
   tutor sentence or `voiceTutor.stageIdle`), the indicator pill
   (`role="status"`, still the only live region), live transcript, the
   TextTutorOffer when micBlocked, control dock (72px talk/stop circle = the
   orb button, 48px End while active), Conversation `<details>` with the last 4
   turns and AiDownNote. Single column, max-w 640 at >= 768px. The dock sits
   in flow above the app's bottom nav (clear it as the current `pb-16` does).
   Phone first: 360x740, 390x844, then 1280x800. Hit targets >= 44px
   (tests/tap-target.test.ts rules: `tap`/`relative`).
3. Only existing colour tokens (`S.*`, `var(--…)`); no gradient, glow, shadow,
   emoji or glyph arrows. prefers-reduced-motion: no pulse.
4. i18n: en.ts is the source. Change `voiceTutor.tapToStart` text (no "orb"),
   add `voiceTutor.stageIdle` and `voiceTutor.conversation` (and nothing
   else you can avoid), translate in all ten locales, remove keys no longer
   used anywhere (grep app components lib first), fix the count line in
   HANDOFF-CONVERSION.md so tests/docs.test.ts and tests/i18n*.test.ts pass.
5. Tests: a test that pinned removed markup (orb, SoundWave, Start-talking
   button) is rewritten to pin the new markup equally strongly, never
   deleted or weakened. New tests/voice-tutor-calm.test.ts (source scan):
   exactly one `role="status"` on the page; no `btn-glow`, `gradient`,
   `boxShadow`, `@keyframes soundBar`, TutorOrb or SoundWave; the big button
   carries `onClick={handleOrbClick}` and `aria-label={t(orb.labelKey)}`;
   End renders only under `active`; TutorBoard is inside the stage; the
   `<details>` holds `shownMessages.slice(-4)`. Mutation-test two of its
   asserts (shasum backup, restore byte-for-byte).
6. Before/after PNGs. Before: ~/.stydra-waves/w68/before/{idle,board}-{360,1280}.png.
   After: build your tree as a copy (the symlinked node_modules breaks
   Turbopack: `git archive HEAD | tar -x -C DIR; cp -cR /Users/brandon/memora/node_modules DIR/`,
   commit first or copy the working files), with
   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:4072, fake key, ANTHROPIC_API_KEY=
   ELEVENLABS_API_KEY=disabled-local-harness, NODE_OPTIONS=--max-old-space-size=3072.
   Reuse ~/.stydra-waves/w68/before/h/ (copy it; set fake 4072, app 4071,
   Chrome DBG 9871 with its own --user-data-dir and the host-resolver kill
   switch; shots.mjs fakes SpeechRecognition and answers /api/chat with a
   board). Capture the viewport only (captureBeyondViewport false) for
   idle/listening/board at 360 and 1280, plus 390 board; save to
   ~/.stydra-waves/w68/after/. Report: 0 console errors, 0 blocked, no sideways scroll.
   Stop every server you started.

## Gate (yours)
npx tsc --noEmit; npx eslint app components lib scripts tests (silent);
every test file in `grep -l voice-tutor tests/` plus i18n, i18n-vars, docs,
tap-target one at a time (`npx tsx --test tests/<f>.test.ts`). The integrator
runs the full build and suite.

Hard rules: SPEC68 header and the wave's rules (fake Supabase only, no live
model call, never /api/generate or /api/try, never a production page in a
browser, no push). Be token-efficient: plan briefly, cheapest capable model
for sub-agents (sonnet/haiku, one at a time), open only the files you need,
don't re-read, keep the report short. Commit ends with the Co-Authored-By line.
