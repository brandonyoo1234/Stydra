# bottom-nav-guard — the phone tab bar leaves a dead Back press after a rated review (+ tutor import catch)

## Problem (verified in code on main)
- app/loading-wrapper.tsx:265 renders each tab as a plain `<Link href={item.href} prefetch=...>` with no onClick. The bar
  shows on /review and /weak-spots (lib/bottom-nav.ts: only "/" and OWNS_SCREEN are excluded).
- The first rating pushes the Back guard entry (lib/session-back-guard.ts ~:128-137). w43 fixed the top nav only:
  components/SessionNavLink.tsx:31-44 (`if (!replacesGuard(e, window.history.state)) return; e.preventDefault();
  router.replace(href)`). A tab press still pushes over the guard: Session 53 (a)8 measured the identical push at
  3 Back presses, 1 dead.
- Rider, same file: app/loading-wrapper.tsx:73-78 `import("./ai-tutor-chrome").catch(() => { noteChunkFailure(); return
  { default: NoTutor }; })` takes no error argument: a module-evaluation bug in the tutor silently removes it, sets the
  tab-wide chunk flag (every later Try again reloads) and logs nothing.

## Who / cost
Every phone user who rates a card and leaves by the tab bar (the main way out on a phone): one Back press that does nothing.

## Fix
1. BottomNav: add an onClick mirroring SessionNavLink: `if (replacesGuard(e, window.history.state)) { e.preventDefault();
   router.replace(item.href); }`. Soft navigation, so a rating still in flight lands. Off the guard it stays a plain push.
2. Tutor catch: take the error. `isChunkLoadError(e)` (lib/chunk-error.ts) -> today's behaviour. Otherwise
   `console.error("[shell] tutor failed to load:", e)`, still return NoTutor, do NOT call noteChunkFailure.
Two commits, nav first.

## Owned files
app/loading-wrapper.tsx, tests/review-exit-summary.test.ts, tests/chunk-load-recovery.test.ts
(The empty-state Links on app/review/page.tsx and app/weak-spots/page.tsx are NOT yours this wave: outbox-reread owns
those pages. Leave them; note them as still open.)

## Before / after (harness, 390x844)
/review with 5 due cards, rate one, tap the Upload (or Home) tab, press Back until off the app. Before: 3 presses, 1
changes nothing. After: 2 presses, 0 dead. Nothing rated: still a push. Repeat on /weak-spots. Tutor: abort the tutor
chunk once -> screen up, flag set (as main); serve a tutor chunk that throws on evaluation -> screen up, one
console.error naming the tutor, a later Try again retries in place (no reload).

## Tests that must fail on main
- history-model case for the bottom nav in tests/review-exit-summary.test.ts and a pin on the BottomNav handler that is
  not a bare substring (Session 53 noted the substring pin lets two mutants live). Mutants: handler removed,
  replace->push, guard inverted.
- tests/chunk-load-recovery.test.ts: both arms of the catch (reads its argument, branches on isChunkLoadError).

## Do not change
Tab labels, aria-label/aria-current, prefetch behaviour, the bar's height or the screens it shows on.

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
