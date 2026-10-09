# desktop-chrome — the Themes pill covers the header's right-hand button on every signed-in desktop screen, and the tutor rail opens at 320 px on an iPad-width window

## Problem A (verified in source; auditor reproduced with real clicks)
app/loading-wrapper.tsx:906-911 draws `<div className="fixed top-4 z-50 hidden md:block" style={{ right: clearOfRail(showSidebar, collapsed) }}><ThemePicker /></div>` over the page header row. Auditor, local production build, signed in, en and ko, 1440x900 / 1280x720 / 768x1024: the 108x30 pill covers 50-62% of "+ New pack" on /dashboard, "<- My packs" on /pack/[id], "<- Dashboard" on /upgrade, /review, /weak-spots, and links on /friends, /profile, /knowledge, /deepdive; elementFromPoint at the centre of New pack returns the Themes button and a real click opens the theme menu. In place since 02f78d19 (2026-06).

## Problem B (verified in source)
:430 `const [collapsed, setCollapsed] = useState(false)`: the rail always starts open, from `md` (48rem). :887 reserves railReserve(showSidebar, collapsed) = 320 px. Page grids key off viewport md:, not what is left. Auditor: content is 394 px wide at 768 on every signed-in route; on /upgrade 442/494/574/698 px at 768/820/900/1024 with three plan columns colliding ("$12.50 / month" into "$39.99", words split mid-word); clean from 1100.

## Who / cost
Every signed-in student on a laptop or tablet. A: the dashboard's primary action (the route to pack two and to the free ceiling that sells Pro) has a dead centre. B: the page that takes money is unreadable on an iPad or a half-screen laptop window.

## Fix
A. Move the desktop pill out of the header row: `fixed bottom-4 left-4 z-50 hidden md:block` with the `dropUp` prop (components/ThemePicker.tsx:10, used by the phone copy at :314; its popover is `right-0`, so check it stays on screen from the left corner and, if not, anchor the wrapper so it does without editing ThemePicker). Check the new corner on every signed-in route at the three sizes: it must overlap no control, no sticky bar and not the install prompt; if bottom-left collides somewhere, use the bottom edge just left of the rail (clearOfRail) and say why. If clearOfRail ends with no caller, remove it and its assertions in tests/tutor-rail-band.test.ts (:111-117, :161) and the chrome's use if any.
B. Start the rail collapsed when the viewport is under 1100 px: a named constant and pure helper in lib/tutor-rail.ts (e.g. railStartsCollapsed(width)), applied before the rail first paints (the wrapper shows a splash first; use an effect or layout effect that lands before splash ends, no hydration mismatch, and measure that the content column does not jump after first paint). The open-ai-tutor handler (:694-697) and the rail's own toggle still open it; a student's toggle is never overridden by a later resize.
No copy, no dictionary change.

## Owned files
app/loading-wrapper.tsx, lib/tutor-rail.ts, tests/tutor-rail-band.test.ts. Read-only: app/ai-tutor-chrome.tsx, components/ThemePicker.tsx (tests/skip-link.test.ts:100 pins the order of children in the wrapper: keep it).

## Before / after (harness, signed in, fake Supabase, en and ko)
A at 1440x900, 1280x720, 768x1024 on /dashboard, /pack/[id], /upgrade, /review, /profile: elementFromPoint at the centre of the header's right-hand button returns that button (before: Themes); a real CDP click on "+ New pack" lands on /upload (before: stays, menu open); the pill overlaps nothing in its new corner and its menu opens fully on screen.
B at 768x1024, 820x1180, 900x720, 1024x768 on /upgrade: content width before 442/494/574/698, after about viewport minus the collapsed rail; no element in a plan card with scrollWidth > clientWidth; at 1280 and 1440 the rail opens expanded as today; pressing the toggle at 900 opens it; CLS after first paint 0.

## Tests that must fail on main
tutor-rail-band: the helper at 767, 768, 1099, 1100; a source check that the desktop ThemePicker wrapper is not `top-` positioned and passes dropUp; the wrapper's initial collapsed state comes from the helper. Mutant: threshold 0 -> red; `top-4` back -> red.
Run tests/skip-link.test.ts, tests/theme-claim.test.ts, tests/dropdown-keys.test.ts, tests/tutor-*.test.ts.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
