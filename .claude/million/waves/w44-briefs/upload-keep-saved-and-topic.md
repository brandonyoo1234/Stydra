# upload-keep-saved-and-topic — /upload keeps "your pack is saved" through a failed run; /try's topic reaches /upload

Two changes on app/upload/page.tsx, as TWO commits (A first) so the integrator can take A alone.

## A. A failed or refused generate erases the saved-pack row (S, verified in code)
- app/upload/page.tsx:1757-1760: every run start does `clearLastSavedPack(uid); setLastSaved(null)` "its own save writes
  the marker again". Writers: a successful save (:1991, :2233) and arrival (:1188). No failure path puts it back, so a
  429, a quota 403, an overloaded provider or a dropped stream leaves an error and no row naming the pack that IS saved
  (lib/last-saved-pack.ts:3-12 describes that state as reading "it is gone").
- Fix (preferred): do not clear storage at run start. Hide the row in state while the run streams
  (lastSavedRowOnArrival already takes `streaming`) and let the successful save overwrite the marker; on every exit
  that ends without a saved pack (catch, refusals, early returns after :1759, guarded by `!abandoned()`) show it again.
  A reload mid-failure then also finds it. The dismiss button's clear (:2378) stays.
- Harness: seed the sessionStorage marker, load /upload -> row present. Generate with the interceptor answering 429,
  then 403 quota, then a stream cut mid-way: before, `[data-last-saved-pack]` gone and the key removed; after, row and
  key both present beside the error. Then a 200 stream + save -> the row names the NEW pack. /api/generate is always
  the interceptor.
- Tests (tests/last-saved-pack.test.ts): source/behaviour pin that a failed run restores; mutant removing the restore.

## B. A topic typed on /try is lost at signup (M, verified in code)
- app/try/page.tsx:680-683: the topic is "kept for this visit only", deliberately not written to lib/pending-notes.
  The stranger's topic cards are stashed and claimed, and the claimed pack's first-pack offer links /upload?draft=try,
  but app/upload/page.tsx:441 reads only readPendingNotes(): the visitor lands on an empty notes box (200-char floor).
  lib/pending-topic.ts is account-scoped and its reader auto-starts a generation: do not reuse it.
- Fix: new lib/try-topic.ts: device key `stydra-try-topic`, `{topic, savedAt}`, one hour (pending-notes' bound),
  topicFits-checked, written-then-read-back, shape-checked on read, storage and clock handed in for tests.
  /try writes it only for a stranger (!accountId) at a topic press; clears it when the visitor presses with notes
  instead and wherever clearPendingPack runs. /upload reads it ONLY at ?draft=try and ONLY when readPendingNotes() is
  null: opens topic mode with the field pre-filled, focus on Generate. It NEVER starts a generation (a free account
  has three packs). Clear it where /upload clears the /try notes draft after a saved generation (:1996, :2237 area).
  Never in the URL. Register the key as DEVICE in tests/user-scope.test.ts.
- Harness (/api/try intercepted with a canned stream): signed-out topic press on /try -> sign up on the fake ->
  /claim -> pack -> the bridge -> /upload?draft=try shows topic mode holding the typed subject, 0 requests to
  /api/generate until a press; with notes also stashed the notes win; a signed-in /try press writes nothing; a
  61-minute-old stash reads null.
- Mutants: auto-start on read; read without the draft=try mark; no expiry.

## Owned files
app/upload/page.tsx, lib/last-saved-pack.ts, tests/last-saved-pack.test.ts, lib/try-topic.ts (new), app/try/page.tsx,
tests/try-topic.test.ts (new), tests/user-scope.test.ts, tests/pending-topic.test.ts
(lib/unsaved-pack.ts, lib/pending-notes.ts, lib/pending-topic.ts: read only.)

## Do not change
Any word on /try (the copy freeze stands: no new text, no dictionary keys), the pending-topic auto-start rule, the
w38 last-saved arrival behaviour, the unsaved-pack flow, the 320x568 layout of /upload (w42).

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
