# guessed-paths — /en and the other addresses a visitor guesses answer with one redirect, not a 404 (S)

## Problem (auditor: curl GET against the local production build behind a kill switch)
/en, /en/, /demo, /plans, /faq, /contact, /help, /support, /about, /terms-of-service, /privacy-policy,
/tos return 404. next.config.ts:113-119 GUESSED_PATHS already sends /login, /signin, /signup, /register
and /pricing to the right page in one hop (w55), pinned by tests/next-redirects.test.ts. /en is the only
one of the ten hreflang codes with no path (/es /fr /pt /de /zh /ja /ko /si /hi are 200). The 404 page's
two exits are Home and a sign-in-gated "My packs".

## Who and cost
A visitor who edits /es to /en, or types /demo or /plans from an ad or a reel caption. No log evidence
these are requested: cheap insurance at ~5 visitors a day, one config table and its test.

## Fix (next.config.ts GUESSED_PATHS, all `permanent: false` as the existing rows)
- /en → /
- /demo → /try
- /plans → /upgrade
- /terms-of-service, /tos → /terms
- /privacy-policy → /privacy
- /faq → /#faq (the anchor exists: app/landing-page.tsx:1502 `id="faq"`). Confirm Next emits the fragment
  in Location and that the hop count is one; if not, use /.
- /help, /support, /contact, /about → the page that answers them. Look first: if a contact address or
  page exists (grep the footer and /terms for mailto/contact), send /contact, /help and /support there or
  to /#faq; /about → /. Do not invent a page.
- Leave /blog a 404 (nothing to send it to). Do not add /Try or any case variant: sources are matched
  case-insensitively (see the test's header), so a rule for "/Try" would catch /try itself.
Before adding each row, confirm no page, route, locale or file in public/ lives at that path (redirects
are checked before the filesystem; a rule that names a real page replaces it for everybody): the existing
test has a guard for exactly this. Make sure every new row is covered by it. /en in particular: check
app/[locale] and lib/i18n `localeHomePath` do not serve or link /en, and that hreflang for English still
points at /.

## Owned files
next.config.ts · tests/next-redirects.test.ts

## Reproduce before / measure after
Before: local production build (`next start` on a port from your range, kill switch, the fake Supabase
URL in env), `curl -sI` each path → 404.
After: each returns a single 307 whose target is a 200 page (`curl -sIL` shows exactly one redirect; for
/en/ note honestly if the trailing-slash 308 makes it two, as /pricing/ already is); /es, /try, /upgrade,
/terms, /privacy, /api/health/ai and one /logo-224.webp still answer as before with their headers; the
five w55 rows unchanged. 87/87 static pages.

## Tests that must fail on main
A row per new path in tests/next-redirects.test.ts's table (resolved the way the file already resolves
`redirects()`), plus: none of the new sources matches an existing app route, a locale path or /api; /blog
is not redirected. Mutant: remove one row from next.config.ts → red.
Run: npx tsx --test tests/next-redirects.test.ts tests/sitemap.test.ts tests/crawl-contract.test.ts; tsc;
eslint silent. Read node_modules/next/dist/docs on redirects first (AGENTS.md: this Next has breaking
changes).

## Do not change
The www → apex rule, LANGUAGE_HEADERS, NAV_LOGOS, security headers, the five existing rows,
lib/public-pages.ts (sibling `legal-and-sitemap-dates`), the sitemap (redirect sources never go in it),
the 404 page.
