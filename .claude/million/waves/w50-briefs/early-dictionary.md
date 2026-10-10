# early-dictionary — a non-English reader's dictionary is asked for when the provider module is evaluated, not after hydration (S)

## Problem (measured: local production build, faked Supabase, Slow 4G + 4x CPU, cold, ko, 390x844)
app/language-provider.tsx:153-211: the saved locale is read and `adoptLocale(chosen)` (lib/i18n/index.ts:167, i.e. `loadDictionary`) is called inside the provider's mount effect, so the 32.7 kB (gz) locale chunk leaves only after every first-wave script is in and React has hydrated; the splash then holds for the words. Before: ko chunk requested at 5018-5166 ms, landed 5915-6234; /upload's paste-notes tile at 6078/6169 ms (English reader: 5390). With a module-scope early call (scratch build): requested 3704-3799 ms, landed 4481-4896; /upload 5508; /review 6073 (from 6302). Paint times carry +/-300 ms noise; the request start (5.0 s -> 3.7 s) is the reliable part. Waterfalls: scratchpad/perf/out/uploadBko-2.json vs uploadCko-2.json (session 4f05facd).

## Who / cost
Every reader in es/fr/pt/de/hi/zh/ja/ko/si on every cold open: 0.6-1.0 s extra behind the splash versus English, on the phones the ads reach (Sinhala, Korean). It also shortens the English flash on public pages without a first-paint table (/upgrade).

## Fix
In app/language-provider.tsx at module scope, client only (`typeof window !== "undefined"`, try/catch around storage): resolve the same choice the effect makes first, in the same order (`localeFromSearch(location.search)` then `localStorage.getItem(STORAGE_KEY)`, and whatever else the effect consults before those: read :153-211 and mirror it exactly, including a locale path like /ko if the effect or a server prop decides that), and if it `isLocale` and is not English call `void loadDictionary(locale)`. It never rejects and dedupes through its `inflight` map, so the effect's later `adoptLocale` joins the same download. No state at module scope, no write to storage, nothing about which locale is claimed changes; a browser with no saved locale behaves exactly as now. Put the choice in a small exported pure function so the test can call it.

## Owned files
- app/language-provider.tsx
- tests/early-dictionary.test.ts (new)

## Reproduce before / measure after
Slow 4G + 4x CPU, cold, localStorage language ko then si, /upload and /review at 390x844 (faked Supabase, kill switch): the locale chunk's request start moves from after the last first-wave script (about 5.0 s) to inside the first wave (about 3.7 s); exactly ONE request for it; time to the paste-notes tile / first card not later than before. An en reader requests no locale chunk; /?lang=ko wins over a saved es; a failed chunk still ends on the English page with the existing Try again (w43); 0 hydration warnings on /, /try, /auth in si and ko.

## Tests that must fail on main
The module asks for the saved locale once at evaluation (stub window/localStorage, import the module, count loads); the effect's call reuses it (one fetch); en and no-saved-locale ask for nothing; ?lang beats storage. Mutation: delete the module-scope call and the first fails.

## Do not change
lib/i18n/index.ts semantics (loadDictionary/adoptLocale/localeToClaim), lib/i18n/first-paint-script.ts, the splash wait, the english-link behaviour from w49 (a reader who picked English must not get a chunk request). Dictionaries.

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
