# vs-turbo-name — /vs/turbolearn names the rival as the rest of the site does and stops saying July (S)

## Problem (verified on main)
app/vs/turbolearn/page.tsx: :118 JSON-LD `datePublished: "2026-07-01"` and no dateModified; :150 label
"Comparison · July 2026"; :288 "Written July 2026…"; :102 an FAQ answer "as of July 2026"; :17 a comment.
Title, H1 and description say only "TurboLearn"; `grep -c "Turbo AI"` on the page is 0.
lib/comparison.ts:189-191 names the same rival "Turbo AI", site https://www.turbo.ai, `checked:
"2026-08-31"`; the landing table's column is "Turbo AI" ("Compared on publicly listed features, August and
September 2026"); tests/comparison.test.ts:56 already maps "Turbo AI" → this page.
lib/og-copy.ts:131-136 (the route's social card) also says only TurboLearn.

## Who and cost
This is the page meant to catch people searching the competitor by name, and it never contains the name
the competitor now trades under; a visitor from the landing table lands on a differently named product
dated two months earlier, on the page whose whole job is being credible about competitor facts. Traffic
is tiny (all GSC clicks are branded), so the upside is modest; the mismatch is plainly wrong.

## Fix
- Take the name and the date from lib/comparison.ts (`rivalNamed("Turbo AI")` or however the page already
  imports the matrix: it uses its `parity`): the visible month ("Comparison · August 2026", "Checked
  August 2026") and JSON-LD `dateModified` come from `checked`; `datePublished` stays 2026-07-01.
- Title, H1, meta description and the JSON-LD name say "Turbo AI" with the old name beside it once, e.g.
  "Stydra vs Turbo AI (TurboLearn)". Do not write "formerly" or any claim about the rename that the repo
  does not source; the body may keep "TurboLearn" where it reads naturally but must name "Turbo AI" in
  title, h1 and the first paragraph. The URL stays /vs/turbolearn.
- Title ≤ ~60 characters and still unique among the sitemap's pages; description ≤ ~155.
- lib/og-copy.ts "/vs/turbolearn": alt and headline name Turbo AI (check the headline still fits the card:
  other entries' line lengths are the guide; tests/og-*.test.ts may pin lengths).
- tests/comparison.test.ts: the page source contains the rival's `name` from lib/comparison.ts, has no
  hardcoded "July 2026", and its dateModified is derived from `checked`.
- Do not add or change any row about what the rival does or lacks (the page's own rule at :17).

## Owned files
app/vs/turbolearn/page.tsx · lib/og-copy.ts · tests/comparison.test.ts

## Reproduce before / measure after (one build)
Before: `grep -c 'Turbo AI' .next/server/app/vs/turbolearn.html` → 0; "July 2026" appears three times.
After: "Turbo AI" in <title>, <h1> and JSON-LD; no "July 2026"; JSON-LD has dateModified 2026-08-31;
the page renders at 320x568 and 390x844 with no overflow from the longer h1 (local `next start`, headless
Chrome, kill switch; a signed-out static page, no Supabase needed but keep the fake wired); the OG image
route for this page returns 200 image/png and, opened as a file, the headline is not clipped.

## Tests that must fail on main
The three assertions above in tests/comparison.test.ts. Keep green: the rest of that file (parity array
identity at :127-129), tests/sitemap.test.ts, tests/public-pages-are-not-blank.test.ts, any og-copy /
title-uniqueness / title-length test (grep tests for "og-copy" and "vs/turbolearn"). tsc; eslint silent.

## Do not change
lib/comparison.ts (facts and `checked` are the owner's; do not bump `checked`, nothing was re-checked),
lib/public-pages.ts (sibling `legal-and-sitemap-dates` bumps this page's `updated`), the other /vs pages,
the landing table, llms.txt.
