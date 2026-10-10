# sample-title-es-fr — the Spanish and French sample pack is a "pack", and old samples are still recognised

## Problem (verified on main)
- lib/demo-packs/titles.ts:34-35: SAMPLE_PACK_TITLES.es "La fotosíntesis (paquete de ejemplo)",
  fr "La photosynthèse (paquet d’exemple)" (lib/demo-packs/es.ts:4 and fr.ts:4 hold the same).
  Since w50 es/fr say "pack" everywhere (tests/one-noun-for-a-pack.test.ts bans
  paquetes/paquets in the dictionaries), so the one pack a new es/fr account has is named with a
  word the product no longer uses, under "Mis packs" / "Mes packs" (Session 60 (c)).
- Recognition is by exact string: TITLES set (:44), isSamplePackTitle, the server-side .notIn
  (~:92), and lib/open-demo-pack.ts:76 `.in("title", Object.values(SAMPLE_PACK_TITLES))`. The
  file's own comment says a changed title must keep the old string recognised.
- tests/crash-claim.test.ts:78-79 bans only `tus? paquetes` / `t(es|a) paquets`; a crash
  screen saying "tus packs" / "tes packs" would pass (Session 60 (d)4).

## Who / cost
Every Spanish or French account's first dashboard. Cosmetic; cheap and plainly right. The test
hole costs nothing until someone rewrites the crash copy.

## Fix
- New titles: "La fotosíntesis (pack de ejemplo)" / "La photosynthèse (pack d’exemple)" in
  lib/demo-packs/es.ts, fr.ts and SAMPLE_PACK_TITLES (keep the typographic apostrophe).
- lib/demo-packs/titles.ts: export RETIRED_SAMPLE_TITLES (the two old strings) and an
  ALL_SAMPLE_TITLES list; build TITLES from both so isSamplePackTitle and the .notIn filter
  keep reading saved rows as the sample.
- lib/open-demo-pack.ts:76: look up with the full list, so an account holding an old-title
  sample is not given a second one. grep for every other reader of SAMPLE_PACK_TITLES (reminder
  cron, generate sample-free, home momentum, owns-pack) and move each that means "is this the
  sample" to the full list.
- tests/crash-claim.test.ts: widen es and fr to `(?:packs|paquetes)` / `(?:packs|paquets)`.
- Rows already saved keep their old title on screen; only new inserts change. No migration.

## Owned files
lib/demo-packs/es.ts, lib/demo-packs/fr.ts, lib/demo-packs/titles.ts, lib/open-demo-pack.ts,
tests/sample-pack.test.ts, tests/crash-claim.test.ts (plus any other lib reader of
SAMPLE_PACK_TITLES you must touch: list it in your report; not components/DemoPackOffer.tsx).

## Measure
tests/sample-pack.test.ts: old and new es/fr titles both satisfy isSamplePackTitle; the
open-demo-pack lookup sends both; es/fr demo pack title === SAMPLE_PACK_TITLES entry. Must fail
on main: the new-title assertions and the widened crash pattern's mutation (put "tus packs"
into the es crash copy with a shasum backup, restore byte for byte: red where main is green).
Keep green: owns-pack, reminder-truth, generate-sample-free, home-momentum-truth,
one-noun-for-a-pack, the "sample decks without em dashes" test.

## Do not change
The Korean /solve duplicate (solve.solvesMeter): an owner wording call, not this item. The
other eight sample titles. The dictionaries. Card content of the sample decks.

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.

Note: readers of the title table on main are lib/reminder-queue.ts, lib/owns-pack.ts, lib/own-pack-count.ts, lib/open-demo-pack.ts and app/pack/[id]/page.tsx. You may edit the three lib readers if they read SAMPLE_PACK_TITLES directly; do NOT edit app/pack/[id]/page.tsx (owned by pack-edit-phone) or app/api/generate/route.ts: keep isSamplePackTitle signature so they need no change.
