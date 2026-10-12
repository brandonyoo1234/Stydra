# legal-and-sitemap-dates — Terms, Privacy and the sitemap stop carrying dates older than their text (S)

## Problem (verified on main)
- app/terms/page.tsx:95 hardcodes "Last updated: July 28, 2026"; app/privacy/page.tsx:278 says "Last
  updated August 25, 2026"; lib/public-pages.ts:110-111 gives /privacy "2026-08-25" and /terms
  "2026-07-28" (sitemap lastmod).
- The Terms body is generated from lib/plan.ts, so it changed without the date: prices to $19.99/$39.99 on
  2026-09-23 (2d2a87d2), first-pack rule 09-18 (eb2db478), fair-use scope 09-26 (a9f6a1f1), the yearly
  $149.99 plan 10-02 (f49bfaea). Privacy text changed 09-02 (67d4a9e0), 09-08 (ab0afecd), 09-23
  (dcc44b22), 09-25 (7018ef7c): the Meta pixel, click ids, no-training wording. Confirm each with
  `git log -p --follow` on the two pages and lib/plan.ts before you set a date; use the date of the last
  substantive change you can show, not today's.
- Same file, same cause: lib/public-pages.ts:76 /try "2026-08-25" (changed through 2026-10-10) and :83-84
  /free-flashcard-maker and /pdf-to-flashcards "2026-07-28" (copy and prices rewritten 2026-09-23,
  863770ff). Also bump :88 /vs/turbolearn to the date sibling `vs-turbo-name` ships (today, 2026-10-12);
  that item does not touch this file.
- No test pins any of these dates.

## Who and cost
Every buyer is pointed at Terms and Privacy from the footer, /auth and /upgrade. The Terms promise notice
of price and material changes while the page says nothing changed since July; in a refund dispute or a
privacy complaint a document dated before the clause it contains is the weak point. It recurs silently on
every pricing change. Sitemap freshness is the small half.

## Fix
- One exported constant per document, e.g. `TERMS_UPDATED = "2026-10-02"` and
  `PRIVACY_UPDATED = "2026-09-25"` (ISO), in lib/public-pages.ts or a small lib/legal-dates.ts that it
  imports; both pages render their "Last updated" line from it (formatted in English as today: "October
  2, 2026") and PUBLIC_PAGES uses the same constant, so page and sitemap cannot disagree. The privacy page
  is a large pasted HTML string: change only the date span.
- tests/legal-dates.test.ts: a stored hash beside each date. Terms: hash of the generated contract strings
  the page prints from lib/plan.ts (find the real export names: billing terms, fair-use scope, first-pack
  terms, the plan contract, the yearly sentence, the prices). Privacy: hash of the page source minus the
  date line. A changed hash with an unchanged date fails with "bump TERMS_UPDATED / PRIVACY_UPDATED and
  the stored hash". The hash must be stable across machines (normalise line endings; no env-dependent
  values such as a checkout URL or NEXT_PUBLIC_* in the hashed text).
- The same guard for the sitemap rows you bump (/try, the two use-case pages): a stored hash of the page
  file's user-visible copy, or at minimum of the file, beside each `updated`. If hashing whole files makes
  every comment edit a date bump, hash only string literals; say what you chose. Do not shell out to git
  in a test (the suite runs in worktrees and shallow clones).

## Owned files
app/terms/page.tsx · app/privacy/page.tsx · lib/public-pages.ts · lib/legal-dates.ts (new, optional) ·
tests/legal-dates.test.ts (new)

## Reproduce before / measure after
Before (after one build): `grep -o 'Last updated[^<]*' .next/server/app/terms.html privacy.html` shows
July 28 / August 25; sitemap.xml lastmod matches the old dates.
After: both pages show the new dates; sitemap lastmod for /terms, /privacy, /try, the two use-case pages
and /vs/turbolearn follows; 87/87 static pages.
Mutant (shasum backup, restore byte-for-byte): change a price in lib/plan.ts → tests/legal-dates.test.ts
red until the date and hash are bumped; edit a sentence in the privacy page → red.
Run: the new test, tests/sitemap.test.ts, tests/priced-page-has-a-legal-floor.test.ts,
tests/crawl-contract.test.ts, tests/docs.test.ts; tsc; eslint silent.

## Do not change
Any legal wording other than the two date lines (the dates are corrections of fact; the text is the
owner's). lib/plan.ts. /try's copy or any use-case page's copy. app/vs/** and lib/og-copy.ts (sibling
`vs-turbo-name`). next.config.ts (sibling `guessed-paths`). Note for the owner in your report: the two
dates you set and the commit each rests on.
