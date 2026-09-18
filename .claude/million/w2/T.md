# T: packs.source_text (grounded quiz and chat)

Goal: keep the notes a pack was built from, then use them so the quiz and the tutor answer from the document instead of from 10 cards. The feature stays dark until the owner adds one column.

Findings: product#3 (MILLION-PLAN.md:413), product#4 (:419), product#16 (:429).

## Schema verdict
This needs a new column, `packs.source_text`. The code can't do anything useful before the paste: there is nowhere to store the notes, and nothing can be backfilled because the notes are discarded today. So "code-only" here means the code ships dark and is safe:
- every read and write probes for the column
- on 42703 or PGRST204 it memoises "absent" and falls back to today's behaviour
- once the owner pastes the SQL, new packs start carrying source text on the next deploy's cold start, with no code change

Existing packs never gain source text, so the features apply to packs created after the paste.

## Files and design

1. lib/pack-source.ts (new, shared).
   - `SOURCE_TEXT_MAX = MAX_NOTES_CHARS`, imported from lib/notes-limits.ts:69 (80,000).
   - `const MISSING_COLUMN = new Set(["42703", "PGRST204"])`, the same set as lib/pack-counts.ts:88. Export it from pack-counts rather than copying it.
   - Browser, `saveSourceText(supabase, packId, notes)`:
     - If the module-level `absent` flag is set, return.
     - Otherwise run `supabase.from("packs").update({ source_text: notes.slice(0, SOURCE_TEXT_MAX) }).eq("id", packId)`.
     - On a MISSING_COLUMN error, set `absent` (and sessionStorage `stydra-no-source-text`) and return silently. Any other error is a `console.error` only.
     - Never await it on the save path. The pack is already saved and the student already sees "Saved".
   - Server, `readSourceText(admin, packId, userId): Promise<string | null>`:
     - `admin.from("packs").select("source_text").eq("id", packId).eq("user_id", userId).maybeSingle()`
     - Owner only, via an explicit `user_id` filter; members of shared packs get the cards-only behaviour.
     - MISSING_COLUMN: memoise and return null. Any other error: null plus `console.error`.
   - Why a separate UPDATE and not a field in the INSERT: all pack inserts are client-side under RLS. An unknown column in the insert payload fails the whole insert with PGRST204, which loses a pack the student paid a generation for.
   - RLS: the owner's client-side UPDATE on packs already works; app/pack/[id]/page.tsx:1635 edit-save uses it.

2. app/upload/page.tsx. `notes` state (:327) holds pasted text and extracted file or YouTube text (setNotes at :608 and :643).
   - After the success branch of the first insert at :846-847 and the retry insert at :986-987, add `void saveSourceText(supabase, savedData.id, notes)`.
   - The notes page, app/notes/page.tsx:300 `savePack`: after a successful insert, `void saveSourceText(supabase, savedData.id, transcriptRef.current)`.
   - Skip /try, /claim, DemoPackOffer and SharePackView. They carry no user notes (claim holds a demo pack; share is a copy).

3. app/api/quiz/route.ts.
   - Body gains an optional `packId: number`. After `requireAuth` (:19) and the existing checks, if `packId` is a positive integer and `adminClient` is available, run `const source = await readSourceText(admin, packId, user.id)`.
   - When `source` is present, the prompt at :78 becomes:
     `...on "${title}"...\n\nSOURCE NOTES:\n${source.slice(0, Math.max(0, MAX_PACK_TEXT_CHARS - flashcards.length))}\n\nFLASHCARDS (cover these too):\n${flashcards}`
     This keeps source plus cards within `MAX_PACK_TEXT_CHARS` (40k), today's input bound.
   - Without `source`, the prompt is byte-identical to today's.
   - Client, app/quiz/[id]/page.tsx:276: add `packId: pack.id` to the body. Its select at :176 stays `id, title, flashcards` and never names source_text.

4. app/api/chat/route.ts.
   - Body (:78) gains an optional `packId`. When it is present and `readSourceText` returns text, add a system-prompt section after the packs context: `"The document this pack was made from (answer from it first, quote it when useful):\n" + source.slice(0, 20_000)`.
   - Callers:
     - app/voice-tutor/page.tsx already has `?pack=` (see app/pack/[id]/page.tsx:2166 `/voice-tutor?pack=${id}&mode=lecture`). Pass it through near :762.
     - app/ai-tutor-chrome.tsx:456: derive `packId` from `usePathname()` matching `^/pack/(\d+)`. When it matches, send `packId`.
   - Label: when on a pack page, the tutor's empty-state line becomes `tutor.askAboutDocument` ("Ask about this document"). It is shown only when the pack has source (see 5). New key in 10 locales.

5. Knowing whether a pack has source, without selecting the column in the main pack read (which would break every pack page before the paste):
   - Add GET app/api/pack-source/[id]/route.ts returning `{ hasSource: boolean }` via `readSourceText`. It has no body, and absence reads as false.
   - Or skip the label and keep only the silent grounding. Recommended: skip in the first pass.

Deferred, and a named follow-up once the column is live:
- "Generate 15 more cards" (Pro, reuses /api/generate with `source_text` plus the existing card questions as exclusions).
- product#4's Pro 20-question exam practice test graded through /api/grade.
Both are M-sized and need plan gating and copy.

## Owner paste (required for any effect; idempotent)
```sql
alter table public.packs add column if not exists source_text text;
notify pgrst, 'reload schema';
```

Detection: 42703 when named in a select, PGRST204 when named in an update payload. Both are memoised per instance and per tab. The `notify` line refreshes PostgREST's schema cache so PGRST204 stops at once.

Privacy: lib/account-export.ts:35/:45 uses static select strings (`EXPORT_SELECTS.packs`). Do NOT add `source_text` there, because that would break every export before the paste. Instead, read it separately through the same probe and merge it per pack. Delete is covered because the row is deleted.

Env: none.

## Tests to add
tests/pack-source-text.test.ts (tests/source-text.test.ts already exists and is unrelated):
- `saveSourceText` truncates to 80k
- PGRST204 memoises, so a second call makes no request
- other errors do not memoise
- no request when `absent` is set
- `readSourceText` filters on id AND user_id
- 42703 gives null and memoises

Also:
- Quiz route (stub PostgREST): no packId gives a prompt identical to a golden string; packId with source gives the SOURCE NOTES section, capped; packId for another user's pack gives no source.
- Chat route: source capped at 20k; absent column means today's prompt.
- Source guard: no `from("packs")` select string in app/ or lib/ contains `source_text` except lib/pack-source.ts.
- Source guard: no `.insert(` payload contains `source_text`.

## Wave 1 conflict risk
- app/upload/page.tsx: W1-D (activation#13/#14, onboarding flow, UsageMeter). T adds two one-line calls in the save success branches. Medium textual risk, so land after D.
- app/api/quiz/route.ts, app/api/chat/route.ts: W1-E quota reorder (risk#2) edits meter and quota calls near the top of these routes. Low risk; T edits the prompt build.
- app/ai-tutor-chrome.tsx, app/voice-tutor/page.tsx, app/notes/page.tsx: no W1 owner.

## Effort
M.

## Revenue impact
3. A tutor and quiz grounded in the student's own document is the clearest Pro differentiator over pasting into free ChatGPT, but it only pays once the paste lands and new packs accumulate.
