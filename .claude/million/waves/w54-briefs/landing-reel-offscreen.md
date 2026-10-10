# landing-reel-offscreen — the hero's demo reel stops re-rendering once it is scrolled out of view

## Problem (verified in source; measured by the auditor)
app/landing-page.tsx:191 `const [{ phase, stepCount, cardCount }, show] = useState<ReelFrame>(REEL_BEATS[0].frame);` and :214 `useEffect(() => startDrawing(K, () => playReel({ show }), () => show(REEL_END)), [K]);`. lib/preview-reel.ts:142-148 re-arms itself every REEL_CYCLE_MS (`at(REEL_CYCLE_MS, cycle)`), each beat calling `show`. Nothing checks visibility, so with the panel 11,000 px above the viewport the hero keeps setting state and animating: signed-out `/` scrolled to the footer, 10 s idle, 4x CPU throttle = 1.26 s of task time, 184 rAF, 256 style recalcs (1x: 0.30 s) — the only page in the app that does not idle. Probe and screenshots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w54-perf (d2.mjs, d2-landing-footer-390.png).

## Who / cost
Every signed-out visitor to the English landing while they read pricing, FAQ and the footer: about an eighth of a slow phone's core taken from scrolling a 13,000 px page, plus battery. Indirect and unmeasured in money; plainly wasted work.

## Fix (app/landing-page.tsx only)
- A ref on the preview panel's root and one IntersectionObserver writing `onScreen` into a ref (default true, so the reel is never held before the observer reports; no observer support → stays true).
- Rename the raw state setter (e.g. `setFrame`) and define `show` as a stable wrapper (useCallback, or a ref-backed function) that calls the setter only while on screen. Off screen it does nothing: the reel's seven timers per cycle keep ticking, which costs nothing; no state change means no render and no Framer animation.
- Remember the last frame that was skipped and apply it when the panel comes back on screen, so re-entry shows the reel's current beat instead of a stale one until the next beat.
- `show(REEL_END)` for the settled kit (reduced motion / failed chunk) must always apply, on or off screen.
- Keep line 214 textually identical: tests/still-motion.test.ts:359 pins `useEffect(() => startDrawing(K, () => playReel({ show }), () => show(REEL_END)), [K]);` and :360 pins exactly one `playReel(`. Do not edit lib/preview-reel.ts or components/still-motion.tsx.
- Mind the effect's deps: `show` must be stable or the reel restarts on every render (the pinned deps are `[K]`; eslint must stay silent with no disable comment unless one is already there).

## Owned files
app/landing-page.tsx · tests/landing-reel-offscreen.test.ts (new).

## Tests that must fail on main
tests/landing-reel-offscreen.test.ts: source pins (comments stripped, as tests/still-motion.test.ts does) that the panel creates an IntersectionObserver and disconnects it on cleanup, that `show` is not the raw useState setter, and that the gate is consulted inside it; if the wrapper is lifted into a small pure function in the same file or exported, a behavioural test: off screen → setter not called; back on screen → the last skipped frame applied once; REEL_END applied regardless. tests/still-motion.test.ts and tests/preview-reel.test.ts stay green untouched. Mutant: make the wrapper always call the setter → red.

## Reproduce before / measure after (harness: production build, fake Supabase, kill switch, signed out, 390x844, CDP 4x CPU throttle)
Scroll to the bottom, wait 2 s, then 10 s of Performance.getMetrics deltas plus a MutationObserver on the hero panel. Before: ~1.2 s TaskDuration, ~250 RecalcStyleCount, ~130 style writes in the panel. After: under 0.1 s, about 0 recalcs, 0 mutations. Scroll back to the top: the reel shows the current beat at once and advances within one cycle. At the top without scrolling the reel plays as before (compare three beats). Check /ko at 320x568 the same way, and 0 hydration warnings on `/`.

## Do not change
The marquee, the hero hold for signed-in readers (lib/hero-hold.ts), the still kit, any copy.

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
