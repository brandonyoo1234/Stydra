# chunk-load-recovery — one failed chunk download crashes every signed-in screen and "Try again" does nothing

## Problem (verified on main c0345c2)
- Turbopack's runtime never re-requests a chunk that failed once: in .next/static/chunks/turbopack-*.js,
  `loadChunkCached` does `let r=D(t); if (r.loadingStarted) return r.promise;` and the script's
  onerror only rejects that cached promise. Every later `import()` of that chunk gets the same
  rejection for the life of the tab (confirmed by reading the built runtime).
- lib/supabase-lazy.ts:24-58 (`cachedWhileItWorks`) assumes the opposite ("the next caller starts a
  real request again"); its test passes only with a fake loader.
- app/loading-wrapper.tsx:61-63 `importTutorChrome = () => import("./ai-tutor-chrome")`, mounted on
  every signed-in screen (:862 area). Auditor aborted that chunk once on hard loads of /review,
  /dashboard, /upload, /pack/101: the whole app became app/global-error.tsx; its Try again
  (`unstable_retry`, global-error.tsx:240; app/error.tsx:105 likewise) re-crashed with 0 new requests.
- '/' signed in (the PWA start_url): aborting the Supabase SDK chunk once shows LoadFailed
  (app/landing-page.tsx:783, `onRetry={() => void readSession()}`); Try again never re-requests the
  chunk, and the installed app has no reload button. Stuck until the app is killed.
- Who: any signed-in student whose connection blips during a hard load, most likely on mobile data
  and on the first load after a deploy. A total dead end in the habit loop.

## Fix
1. app/loading-wrapper.tsx: `importTutorChrome` catches a rejection and resolves to
   `{ default: () => null }` (the tutor is optional chrome). `loadTutorChrome`'s warm keeps its catch.
2. New lib/chunk-error.ts: `isChunkLoadError(e)` (name "ChunkLoadError", or message matching
   /Failed to load chunk|Loading chunk .* failed|error loading dynamically imported module/), plus a
   tab-wide record `noteChunkFailure(e)` / `chunkFailed()`.
3. lib/supabase-lazy.ts: in `cachedWhileItWorks`' rejection path, `noteChunkFailure(err)`; correct the
   doc comment (dropping the promise is still right for webpack/dev, but under Turbopack recovery
   needs a reload).
4. components/LoadFailed.tsx: the retry button calls `window.location.reload()` when `chunkFailed()`,
   else `onRetry` as now. This fixes '/' (and every LoadFailed screen) without touching
   app/landing-page.tsx. Never reload automatically (offline loop).
5. app/error.tsx and app/global-error.tsx: Try again reloads for a chunk error, `unstable_retry()`
   otherwise. global-error.tsx must stay import-free beyond React — inline the check there.

## Owned files
app/loading-wrapper.tsx, app/global-error.tsx, app/error.tsx, components/LoadFailed.tsx,
lib/chunk-error.ts (new), lib/supabase-lazy.ts, tests/chunk-load-recovery.test.ts (new).
Not app/landing-page.tsx (home-locale-links owns it) and not lib/i18n/index.ts or
app/language-provider.tsx (dictionary-load-failure owns them).

## Reproduce before / measure after
- Build with a fake Supabase URL; playwright/puppeteer at /opt/pw-browsers/chromium-1194/chrome-linux/chrome
  with a kill switch; `route(<tutor chunk>, abort once)` (find it: `grep -l '"tutor.collapse"' .next/static/chunks/*.js`)
  before a hard load of /review, /dashboard, /upload, /pack/1. Before: global-error text, Try again
  -> request count stays 1. After: screen renders, tutor absent.
- '/' signed in, abort the chunk containing `GoTrueClient` once. Before: LoadFailed, Try again ->
  count 1. After: Try again reloads, count 2, signed-in home renders.
- Throw a non-chunk error in a scratch copy: Try again still calls unstable_retry (no reload).

## Tests that must fail on main
- isChunkLoadError cases; LoadFailed/retry choice (reload when chunkFailed, onRetry otherwise);
  source pin that importTutorChrome has a catch; supabase-lazy records a chunk failure.

## Do not change
- Success caching in cachedWhileItWorks; the single shared import() in loading-wrapper (see its
  comment about duplicate chunks). Heavy steps only under the flock heavy.lock. Four AGENTS.md checks.
