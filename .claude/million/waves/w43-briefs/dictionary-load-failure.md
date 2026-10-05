# dictionary-load-failure — one failed download of the account's dictionary leaves the whole tab in English, silently

## Problem (verified on main c0345c2)
- lib/i18n/index.ts:49-66 `loadDictionary` swallows a failed import ("translate() keeps falling back
  to English") and clears `inflight` so a later call "retries". Under Turbopack that later import()
  returns the same rejected chunk promise (runtime `loadChunkCached`: `if (r.loadingStarted) return
  r.promise`), so it can never succeed in that tab.
- Auditor: account language si, abort the Sinhala dictionary chunk (~191 KB) once on a hard load of
  /dashboard -> html lang=en, English greeting, client nav to /review stays English, chunk requested
  once only. Nothing on screen says why; the language selector cannot fix it without a reload.
- Who: non-English students (Sinhala is the largest reader group) on flaky connections: review,
  upload errors and paywall copy all in English. Same root cause as chunk-load-recovery, separate code.

## Fix
- lib/i18n/index.ts: record a failed locale (a module-level Set) and export
  `dictionaryFailed(locale): boolean`; a later successful load clears it. Keep resolving (never reject).
- app/language-provider.tsx: when the wanted locale's dictionary failed, render one small line
  (role="status", not a modal) with the language's own name from LOCALE_NAMES and a button that calls
  `window.location.reload()`. Copy comes from a new key (e.g. `common.languageLoadFailed`
  "Couldn't load {language}." + reuse `common.retry`), added to all ten dictionaries with matching
  placeholders; the failing reader sees en's version, which is the point. Never reload automatically
  (offline loop). It must not shift layout for anyone whose dictionary loaded (render nothing then),
  and must not appear for "en".
- Expose the flag to React so the line appears when the failure lands after mount (state set in the
  provider's existing load path, which already awaits the dictionary via `adoptLocale`).

## Owned files
lib/i18n/index.ts, app/language-provider.tsx, tests/dictionary-load-failure.test.ts (new), plus the
new key in the ten dictionaries (shared-exempt).
Not lib/chunk-error.ts / components/LoadFailed.tsx (chunk-load-recovery owns them; do not import them).

## Reproduce before / measure after
- Fake-Supabase build, account language si, localStorage stydra-lang=si, kill switch on.
  `route(<chunk containing 'මගේ පැකේජ'>, abort once)`, hard-load /dashboard. Before: lang=en, English
  greeting, no notice. After: the line shows; pressing it reloads into lang=si with the Sinhala
  greeting (chunk requested a second time). Control run without the abort: no line, CLS unchanged.
- 320 px si and en: the line fits with no horizontal overflow.

## Tests that must fail on main
- A rejected loader marks the locale failed; a later success clears it; loadDictionary still resolves.
- The provider renders the retry line only when the wanted locale failed (source or render test,
  in the style of existing language-provider tests).
- tests/i18n.test.ts parity covers the new key automatically.

## Do not change
- The resolve-not-reject contract of loadDictionary (server callers: LocalizedLanding, reminders,
  unsub, error.tsx rely on it). `pageLocale`/wanted-vs-shown logic. Heavy steps only under flock
  heavy.lock; the four AGENTS.md checks.
