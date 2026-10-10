# notes-half-progress — a Live Notes Try again over a studied half pack clears its ratings; "keep" checks the row still exists

## Problem (verified)
- lib/notes-half-pack.ts:85-95: the update over the held half replaces `flashcards` with a different generation's cards and nothing touches `card_progress`, which addresses cards by (pack_id, card_index). A half the student opened and rated keeps those ratings and next_review dates on whatever card now sits at each index: a never-seen card is hidden for days as Easy, or sits in weak spots as Forgot.
- :76 `if (held && plan === "keep") return { id: held.id, held, wrote: false };` makes no request; app/notes/page.tsx:443-449 then links the saved row to `held.id` whether or not that row still exists (a half deleted from the library in between opens "pack not found").
- Both are w53 review notes (SESSIONS.md Session 63 (d)4, notes-retry-one-pack).

## Who / cost
Narrow: a student whose lecture stream dropped, who studied the half, then pressed Try again. Silent wrong scheduling is the one thing spaced repetition cannot afford. A correctness fix, not a funnel mover.

## Fix (lib/notes-half-pack.ts; the page already passes the client and user id)
1. After an update that matched the held row (`data.length > 0`): `await db.from("card_progress").delete().eq("pack_id", held.id).eq("user_id", userId)`, best-effort — a failure or throw does not fail the save (log it). Always clear; do not try to keep ratings for cards that happen to match. Never on the insert path, never on "keep".
2. On "keep": one `select("id").eq("id", held.id).eq("user_id", userId)` as a list (not `.single()`): rows → as today; a clean empty answer → fall through to the insert (the row is gone; this shorter half gets its own row and becomes the held one); an error → as today (id held, wrote false).
3. app/notes/page.tsx changes only if the shorter-half wording near :450 depends on `wrote` in a way the new fall-through breaks. No dictionary changes.

## Owned files
lib/notes-half-pack.ts · app/notes/page.tsx (only if needed) · tests/notes-cutoff-retry.test.ts (extend) or a new tests/notes-half-progress.test.ts.

## Tests that must fail on main (stub PostgREST, request log)
- held {id:326, cards:5}, a whole pack of 12 → log is PATCH packs?id=eq.326… then DELETE card_progress with pack_id=eq.326 and user_id=eq.<uid> (main: no DELETE).
- the DELETE answered 500 → still `{ id: 326, wrote: true }`.
- held {id:326, cards:5}, a half of 2, stub holds no row 326 → one GET then one POST; returned id is the new row; held is the new row (main: 0 requests, id 326).
- same with the row present → one GET, 0 writes, id 326. GET answered 500 → id 326, 0 writes.
- PATCH matching nothing (row deleted) → POST, and NO card_progress DELETE.
- Mutants: drop the user_id filter from the delete → red; delete on the insert path → red; skip the keep-path GET → red.

## Reproduce before / measure after (harness optional, as Session 63's notes walk)
Cut at 2, rate both cards in a second tab, Try again to 12. Before: fake holds 2 card_progress rows for 326 pointing at new cards. After: 0 rows for 326, /review deals the pack's cards as new.

## Do not change
The retry still spending a second pack of the free month, and a provider-stopped half being billed, are decided policy. No change to packWrite's plan rules. Deleting card_progress anywhere else is out of scope.

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
