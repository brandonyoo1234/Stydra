# dashboard-row-and-return — the whole library row opens the pack, and coming back lands on that row

## Problem (verified on main)
A. app/dashboard/page.tsx:1568-1585: the row's `<Link className="group block">` wraps the h2
   alone; the meta line (card count, date, ExamPill, due badge) is a sibling div outside it.
   Auditor at 390x844: link box 344x28 in a 358x133 row; a tap on "24 flashcards" does nothing,
   the nearest live control is "Set exam date". The "Shared with me" rows (:1664-1679) already
   make the whole row the Link.
B. No scroll handling in the file (grep scrollRestoration|scrollTo|sessionStorage: none). The
   dashboard draws rows only after its client reads (loadAll, ~:457-523), so browser scroll
   restoration runs against a short loading page. Auditor, 34 packs, 390x844: list starts at
   y=1864, document 6,667 px; scrolled to row 21 (scrollY 4334), opened it, history.back() ->
   scrollY 202 and stays. The pack page's "← My packs" is a fresh nav to 0.
Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51-packs/shots/dash-390-rows.png, dash-back-390.png.

## Who / cost
Every phone student opening a pack (dead presses under a 28 px title), and every student with
more than a few packs on every open-and-return: the heaviest users, the likeliest payers.

## Fix
A. Move `</Link>` so the Link wraps the h2 and the meta div (the whole left block), keeping the
   exam editor column outside. ExamPill and the due badge are non-interactive spans (check).
B. New lib/dashboard-scroll.ts (pure functions over a Storage-like + numbers): remember
   {packId, scrollY} in sessionStorage (try/catch) when a pack link in either list is pressed;
   after loading is false and the rows are in the DOM, consume the entry once and
   window.scrollTo({top:y, behavior:"instant"}); if the document is now shorter (pack deleted)
   scroll the remembered row, else the list top, into view. Consume on first use, and ignore an
   entry older than ~30 min, so the tab bar / a cold load still open at the top. Covers both
   Back and "← My packs" with no pack-page change.

## Owned files
app/dashboard/page.tsx, lib/dashboard-scroll.ts, tests/dashboard-scroll.test.ts

## Reproduce before / measure after
Harness at 390x844 and 320x568, 34 seeded packs. Before: anchor 28 px tall; tap on the count
stays on /dashboard; back -> scrollY ~200, "← My packs" -> 0. After: anchor >= 56 px and spans
the meta line; tap on the count opens /pack/<id>; "Set exam date" still opens its editor and
does not navigate; both return paths land within ~50 px of the recorded scrollY with the row in
the viewport; a cold /dashboard and a tab-bar press land at 0; delete-then-land does not throw.

## Tests that must fail on main
tests/dashboard-scroll.test.ts: value tests of remember/consume/decide (consumed once, stale
ignored, storage that throws or answers null is harmless) + a source pin that the meta div is
inside the row's Link. tests/clickable-elements.test.ts and dashboard-asks-auth-once stay green.

## Do not change
The number or order of the dashboard's reads, the exam editor, the Shared-with-me rows' markup,
app/pack/[id]/page.tsx (owned by pack-edit-phone).

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
