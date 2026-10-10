# weak-spots-first-pack — Weak spots with no packs sends the student to make one

## Problem (verified on main)
app/weak-spots/page.tsx:195-212 (emptyState): the glow is always `<Link href="/review">`
(:204) and the ghost is the dashboard. The page already reads the pack list (:88-119,
readStudyPacks -> packsRes.rows) but keeps no "has no packs" state; lib/weak-spots-empty.ts
decides only never-rated vs cleared. For a zero-pack account /weak-spots -> /review ->
dashboard is a loop with no door to /upload. Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51/onb/shots/empty-en-390_weak-spots.png.

## Who / cost
New accounts exploring the home's quick actions before building anything; a dead end at the
moment they are deciding whether the app does anything.

## Fix
Set a noPacks flag where the packs are read (packsRes.rows.length === 0 and the read complete
and error-free; a failed load keeps its could-not-load screen). When set, the glow goes to
/upload with an existing string (quiz.noPacksCta "Create a pack" or review.newPack) instead of
/review; keep the explanatory sentence and the dashboard ghost. If cleaner, put the decision in
lib/weak-spots-empty.ts as a third answer. No new dictionary keys. Buttons min-h-11.

## Owned files
app/weak-spots/page.tsx, lib/weak-spots-empty.ts, tests/weak-spots-empty.test.ts (new)

## Reproduce before / measure after
Zero-pack account, en 390x844 and ko 320x568. Before: one btn-glow, href /review. After: href
/upload, label in the page's language, no sideways scroll. An account with packs and no Forgot
cards still gets "Go to Daily Review"; a cleared list still gets clearedSub.

## Tests that must fail on main
Value test of the decision (no packs -> first-pack door; packs + never rated -> review; failed
-> neither) and a source pin that the /upload href exists in the empty panel. Keep green:
weak-spots-cleared, weak-spots-due, weak-spots-retired, weak-spots-tile.

## Do not change
app/review/page.tsx and the dictionaries (review-first-pack owns the new keys), the drill itself.

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
