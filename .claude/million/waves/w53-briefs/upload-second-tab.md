# upload-second-tab (M) — a second /upload tab calls a pack that is still generating "stopped partway"

Main: d75ac8f3.

## Problem and evidence
app/upload/page.tsx:1188-1196 `restorableUnsavedPack({ pack: readUnsavedPack(uid), streaming, onScreen })` knows only
about THIS tab's stream. lib/unsaved-pack.ts:177-184 returns any held pack; the record (:57-79) carries `startedAt` and
`complete` and nothing that says another tab is still writing it (the streaming tab writes at most every
`UNSAVED_PACK_WRITE_EVERY_MS` = 1000 ms, and only when an item arrives).
The audit walked it (one context, two tabs, en 390x844 and ko 320x568, /api/generate answered in the page): tab A is 9 s
into a stream; tab B opens /upload and is told "That pack stopped partway — The connection dropped or the AI stopped…"
with Keep what's here / Try again. Keep in B inserts a pack with 0 cards; A then finishes and inserts the real one: two
rows with one title, [0 cards] and [12 cards]. Try again in B would buy a second generation for the same notes.
Who: a laptop student who opens a second tab during the 30–60 s of their first pack. Cost: a false failure at the
first-pack moment, an empty duplicate that counts against the free 3, or a second metered generation.

## Fix
- Add `writtenAt?: number` to `UnsavedPack`, stamped by `saveUnsavedPack` callers on every write. The streaming tab also
  refreshes it on a ~1 s heartbeat for as long as its stream is open (so a model stall does not look dead) and on every
  arriving item (stream callbacks are not timer-throttled in a background tab; timers are, to about 1 per second).
  Stop the heartbeat when the stream ends, fails, or the page unloads.
- `restorableUnsavedPack` takes `now` and returns null for a pack that is `!complete` and was written within a freshness
  window (start at 5 s; export the constant). A record with no `writtenAt` (written before this change) is not fresh. A
  `complete` pack is returned as today.
- /upload: while a fresh incomplete pack is held by another tab, re-check on a short timer and on `visibilitychange`,
  so a tab that really died is offered within a few seconds, and one that completes elsewhere is offered as complete
  (or found already saved by the existing `findSavedPackRow` lookup). Check `lastSavedAtFirstPaint` at :825, which also
  reads `readUnsavedPack(uid) !== null`, and give it the same answer.

## Owned files
lib/unsaved-pack.ts, app/upload/page.tsx, tests/unsaved-pack.test.ts.

## Tests that must fail on main (tests/unsaved-pack.test.ts)
`restorableUnsavedPack` with an incomplete pack written 1 s ago → null; written 10 s ago → the pack; no `writtenAt` → the
pack; a complete pack → returned whatever its age; `streaming`/`onScreen` still win. Mutation: ignore `writtenAt` → red.
A source pin that the stream's heartbeat is cleared on every exit of the run.

## Reproduce before / measure after (harness: production build, fake Supabase, kill switch, /api/generate canned in the page)
Repeat the two-tab walk at en 390x844 and ko 320x568. After: tab B shows the empty form while A streams; the fake ends
with exactly one new `packs` row holding 12 cards; closing tab A mid-stream still produces the "stopped partway" offer in
B within about 6 s; a reload of the single streaming tab still gets its pack back (w35's behaviour) after the window.
Count POSTs to /api/generate: one.

## Do not
Call /api/generate through a server. Change `savePackOnce`, `findSavedPackRow` or the saved-pack arrival rules. Add the
"scroll the starting line into view" change (dropped: unmeasured). No DDL, no dictionary changes.

## Rules for every w53 item
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch failing every non-local request before Chrome starts. No production writes, no /api/generate or /api/try through a server, no production page in a browser, no cron/push/email, no Lemon Squeezy/Meta/Vercel env/DDL, no live Anthropic calls, never print secrets, never push. Mutation-test with a shasum backup and restore byte-for-byte.
Machine: up to sixteen siblings build at once. Iterate with `npx tsc --noEmit` and `npx tsx --test tests/<name>.test.ts`; build with `NODE_OPTIONS=--max-old-space-size=3072`, retry after two minutes if it dies of memory; headless installed Chrome with its own --user-data-dir and a debugging port from your range.
