# notes-retry-one-pack (S) — Live Notes: Try again after a cut-off stream leaves one pack, not two

Main: d75ac8f3.

## Problem and evidence (app/notes/page.tsx)
- The cut-off path saves the half pack: :915 `stored = await savePack(partial)`; `savePack` (:426-452) is a bare
  `.from("packs").insert(...)`.
- w52's "Try again" (`data-cutoff-retry`, :1412) calls `runGenerateFromTranscript` (:633), which resets
  `setPackId(null); setSaved(false)` (:641) and on success runs `savePack` again. Nothing remembers the half pack's id,
  so the retry inserts a second row with the same title.
Session 62 (c) records it: "leaves two packs with the same title in the library (the half one and the whole one)".
Who: any Live Notes student whose stream drops. Cost: a duplicate half pack to tidy up, and for a free account one more
row against the month's 3 saved packs' worth of library clutter, on a lecture that happened once.

## Fix (client only)
- Keep a ref (`halfPackId`) set when the cut-off partial save lands. Do not clear it in the retry's reset.
- When the retry finishes whole: write over that row — `update({ title, study_guide, key_concepts, flashcards })
  .eq("id", halfPackId).eq("user_id", uid).select("id")`; if it wrote nothing (row deleted meanwhile) fall back to the
  insert. Then clear the ref and set `packId` to the row written.
- When the retry is cut off again: never insert a second row; update the same row only if the new partial has at least
  as many cards as the stored one, otherwise leave the row as it is.
- Clear the ref on New recording (:969) and wherever the lecture is thrown away. Keep the single-flight, the
  ask-before-erasing confirmation and the draft rules exactly as w52 left them.

## Owned files
app/notes/page.tsx, tests/notes-cutoff-retry.test.ts.

## Tests that must fail on main
Extend tests/notes-cutoff-retry.test.ts in the style it already uses: the save decision as a small pure function or
source pins — a whole pack with a held half id → an update scoped by `id` and `user_id`, not an insert; an update that
wrote nothing → insert; a second cut-off with fewer cards → no write; New recording clears the id. Mutation: clear the
ref in the retry's reset → red.

## Reproduce before / measure after (harness: production build, fake Supabase, kill switch, /api/generate canned in the page)
en 390x844, Pro: first stream cut after 2 cards, Try again, second stream whole (12 cards). Before: 2 POSTs to
/rest/v1/packs, two rows with one title. After: 1 POST then 1 PATCH to the same id, one row with 12 cards, the saved
link opens that id, draft cleared. Second case: both streams cut → one row, the larger of the two.

## Do not
Touch app/api/generate/route.ts, tests/billed-when-kept.test.ts or tests/stream-stopped.test.ts: whether a
provider-stopped half pack is billed, and the free wall on a third pack's retry, stay an owner call (Session 62 (c)).
Never call /api/generate through a server. No dictionary changes.

## Rules for every w53 item
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch failing every non-local request before Chrome starts. No production writes, no /api/generate or /api/try through a server, no production page in a browser, no cron/push/email, no Lemon Squeezy/Meta/Vercel env/DDL, no live Anthropic calls, never print secrets, never push. Mutation-test with a shasum backup and restore byte-for-byte.
Machine: up to sixteen siblings build at once. Iterate with `npx tsc --noEmit` and `npx tsx --test tests/<name>.test.ts`; build with `NODE_OPTIONS=--max-old-space-size=3072`, retry after two minutes if it dies of memory; headless installed Chrome with its own --user-data-dir and a debugging port from your range.
