# tutor-first-tab-and-small-wall — the first Tab lands on Skip to content, and the tutor's wall keeps its header on a small phone

You are the only w52 owner of app/ai-tutor-chrome.tsx. Two changes.

## Problem (verified on main dd54b93a)
A. app/ai-tutor-chrome.tsx:675-689 `useScrollAnchor` calls
   `el.scrollIntoView({ behavior: scrollBehavior(), block: "start" })` on mount for the on-screen tutor
   surface. Chrome moves the sequential-focus starting point to an element scrolled to with
   scrollIntoView. Audit at 1280x720 on /dashboard, /pack/<id>, /review, /upload, /settings: activeElement
   is BODY, yet the first Tab goes to the tutor chip "Quiz me", then five more tutor stops, and only
   then "Skip to content"; 11 Tabs to reach Show answer on /review. Public pages start at the skip link.
   tests/skip-link.test.ts only reads source. Shot: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-a11y/shots/dashboard-en-d-tabbed.png.
   (The sheet's own call at :1084 runs on open, after a press; it is not part of this.)
B. MobileAISheet (:1058+) is 70dvh with overflow-hidden. Free plan with 10/10 replies spent, ko,
   320x568: the wall block fills the sheet; the sheet's header, its close button and the earlier
   conversation are out of view. Shot: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-tools/shots/tutor-spent-free-ko-320-1open.png (I looked:
   the wall's top edge is cut and there is no header). At 390x844 en it fits.

## Who and cost
A: every keyboard and screen-reader student on a laptop, on every signed-in screen. B: a small-phone
student at the tutor's paywall sees no way to close it or re-read answers; the offer reads as a trap.

## Fix
A. In useScrollAnchor do not scrollIntoView on the first run (the greeting; nothing the student sent):
   skip it, or set the log container's scrollTop (scrollTop does not move the focus starting point).
   Keep scrollIntoView, in the call shape tests/motion-safe-scroll.test.ts pins, for every later turn.
   Beware the effect re-running for a new `dep` array identity with the same messages: gate on the
   messages having grown / the student having sent something, not only on a mount flag.
B. Make the sheet a flex column: header with the close button `flex: none`; the transcript plus wall
   region the one scroll container (`min-height: 0; overflow-y: auto`); composer `flex: none`. The wall
   then scrolls with the conversation at short heights and the header stays pinned.

## Owned files
app/ai-tutor-chrome.tsx, new tests/tutor-first-tab.test.ts

## Reproduce before / measure after
Harness: production build, fake Supabase, kill switch, headless Chrome own profile; /api/tutor canned.
A: 1280x720, load /dashboard, /review, /pack/<id>, press Tab once with a real key event. Before:
activeElement is the chip "Quiz me". After: the "Skip to content" link. Then send a tutor message and
confirm the log still scrolls to the new turn and a long answer opens at its first line (w48).
B: 320x568, ko and si, free with chat usage 10: open the tutor from the home toolkit. After: the
close button's box is inside the viewport, the wall's upgrade button is reachable by scrolling inside
the sheet, earlier turns can be scrolled to. 390x844 en and the on-screen-keyboard path
(useVisibleViewport) are unchanged.

## Tests that must fail on main
Source test: the anchor effect does not call scrollIntoView on its first run (red on main; mutation:
remove the guard -> red). A pin that the sheet's scroll region carries min-h-0 and overflow-y-auto and
that the header is outside it. Run tests/motion-safe-scroll.test.ts, tests/skip-link.test.ts and any
tests/*tutor* files that read this file.

## Do not change
The tutor's requests, metering, wall copy and prices; the desktop rail's layout; app/loading-wrapper.tsx;
the "open-ai-tutor" event name (two other items dispatch it).

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
