# w66 board-renderer: draw the tutor's whiteboard, stroke by stroke

**Read first:** `/Users/brandon/.stydra-waves/w66/spec/SPEC.md` (sections 1, 4's
"Strokes", 6 and 7) and `/Users/brandon/.stydra-waves/w66/spec/types.ts`. Owner's
ask: `.claude/million/waves/w66-owner-spec.md` item 1. Not mounted on any route.

## You own

- `lib/whiteboard/types.ts`: a **byte-for-byte copy** of spec/types.ts (`cp`,
  `shasum` both; the engine copies the same file). Never edit it; report a
  contract problem instead.
- `components/Whiteboard.tsx` (default export `Whiteboard(props: WhiteboardProps)`,
  `"use client"`) and any `components/whiteboard/*.tsx|*.ts` (suggested:
  `BoardSvg.tsx`, `BoardControls.tsx`, `timeline.ts` pure clock maths).
- A new `whiteboard` namespace in all ten `lib/i18n/dictionaries/*.ts`, and the
  key count in `HANDOFF-CONVERSION.md` ("1,701/1,701 keys", now 1,701 + yours;
  tests/docs.test.ts checks it).
- `tests/whiteboard-render.test.ts`, `tests/whiteboard-timeline.test.ts` and
  `tests/whiteboard-laid-fixtures.ts` (hand-written `LaidBoard`s).

Nothing in `lib/whiteboard/` but types.ts: you consume ONLY the laid-out
primitives and never import validate/layout, so you do not wait for the engine.

## Build

**Draw.** `<svg viewBox="0 0 360 {height}" role="img" aria-label={t("whiteboard.label")}>`,
width 100%, max 520 px, `aspect-ratio` from the board so nothing shifts. Two
layers: figure, and lines clipped to `board.lines` and translated by the
current step's `shift` (eased 300 ms; instant under reduced motion). Paths with
`STROKE[weight]`, round caps/joins, `fill` none or the accent at 12%; text at
its exact `x`/`y`/`size`/`anchor`, alphabetic baseline, `BOARD_FONT`; dots
filled or hollow. Colours only `var(--text)`, `var(--accent)`, `var(--muted)`,
`var(--surface)`, `var(--border)`. When `notToScale`, a small
`t("whiteboard.notToScale")` caption under the board. A visually hidden
ordered list of every step's `say` (and written text) for screen readers.
"Clean maths" is already typeset by the engine (stacked fractions, raised
powers, radicals); draw those strokes crisply and test that you do.

**Animate** (SPEC 6). One `requestAnimationFrame` clock; a step's timeline from
`strokeMs`/`TIMING` in types.ts (never your own numbers). Paths by
`stroke-dashoffset` with `pathLength="1"`; dashed paths through a mask whose
solid copy draws; text by a clip-rect wipe to `w`; dots pop. Earlier steps stay
whole. Reduced motion via `prefersReducedMotion()` (lib/reduced-motion.ts), read
in an effect, never during render: every step whole, play advances one step per
max(stepMs, 1500). The server render is the first step whole (no hydration
mismatch, nothing invisible without JS).

**Drive** (w67's hook): with `drive`, show `drive.step`, scale its timeline to
`durationMs` clamped to 0.6x..2.5x of `stepMs`, never behind `fraction`,
freeze when `playing` is false; button presses call `onControl` and change
nothing themselves. Without `drive`, the board keeps its own clock and still
calls `onControl` and `onStepEnd`.

**Controls.** Previous, Play/Pause (one toggle, `aria-pressed`), Next, Replay
(from step 1), and "Step n of N" (`aria-live="polite"`). Every button 44 x 44
px minimum with an `aria-label` from `t()`; previous disabled on step 1, next on
the last. Glyphs as small inline `<svg aria-hidden="true">` (Icon.tsx has no
play/pause; do not add to it). No emoji, no text glyphs such as a triangle
character (tests/decorative-emoji.test.ts). One row that fits 320 px.

**Keys** (all ten locales, real translations, `t()` called with literal keys):
`whiteboard.label` "Whiteboard", `play` "Play", `pause` "Pause", `replay`
"Replay from the start", `previous` "Previous step", `next` "Next step",
`stepOf` "Step {n} of {total}", `notToScale` "Not to scale". Add the namespace
after `tutor`. Sinhala and Hindi in their own scripts.

## Tests

`renderToStaticMarkup` (as tests/upload-phone-header.test.ts does) on your hand
fixtures: at least one with a stacked fraction (numerator, bar, denominator)
and a power, a dashed path, an open dot, a figure plus a shifted lines layer,
and a 1-step board. Assert: viewBox and aspect ratio; every stroke drawn with
the right element, ink variable and width; the clip and shift; four controls
with labels in en and si; previous/next disabled at the ends; the hidden list.
timeline.ts: durations equal `stepMs`; scaling clamps at 0.6x and 2.5x; a
`fraction` of 0.5 never draws less than half; reduced motion gives progress 1.
Mutation-test the clamp and the `pathLength` reveal (shasum backup, restore).

## See it

Bundle a scratch entry (in your own scratch dir, never the repo) that mounts
`Whiteboard` over your fixtures with `node_modules/.bin/esbuild`, open it as a
`file://` page in the installed Google Chrome, headless, its own
`--user-data-dir`, a remote-debugging port from your range, every non-file
request failed. Screenshot 360x740 and 1280x800, two themes (`data-theme`
forest and ember), mid-stroke and finished, and reduced motion. No server, no
Supabase, no production page.

## Done when

`npx tsc --noEmit` 0, `npx eslint app components lib scripts tests` silent,
your tests and `tests/i18n.test.ts`, `tests/i18n-vars.test.ts`,
`tests/docs.test.ts`, `tests/tap-target.test.ts`,
`tests/decorative-emoji.test.ts` pass, then the full `npm test` once, then
`NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87; a death by
memory: wait two minutes, retry). Commit on your branch; never push.

**Report:** files, key count before/after, test counts, types.ts shasum, the
screenshots' paths, and anything in the contract that made drawing awkward.
