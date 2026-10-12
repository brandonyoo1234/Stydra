# case-typed-paths — /Try, /Upgrade and /Auth answer with a redirect instead of a 404

Size S. Base: main 112a1b29. Session 67 (d) 3 lists /Try as still 404.

## Problem (verified in code; production status is the auditor's curl)
Page routes match by exact case: GET /Try, /TRY, /Upgrade, /Auth are 404 on
production, while /Login -> 307 /auth because redirect sources match
case-insensitively. `next.config.ts:114` records why /Try cannot be a
redirect row ("sources match case-insensitively, so it would take the page
itself"). `proxy.ts:116` already runs on every page path with no dot.

## Who and cost
Traffic is video captions and word of mouth, where an address is retyped,
and phone keyboards capitalise the first letter after a slash in some
fields. A capitalised /Try lands on not-found instead of the demo that is
the top of the funnel. Unmeasured and small; the fix is a few lines.

## Fix (proxy.ts only)
Before the consent-cookie work: if the first path segment contains an
uppercase letter and its lowercase form is in a short literal set of static
page names, answer a 308 to the same URL with only that segment lowercased,
query string kept. The set: try, auth, upgrade, upload, dashboard, terms,
privacy, feedback, review, solve, notes, the five use-case pages if they are
single segments, and the locale homes from `LOCALES` (lib/i18n/config.ts,
minus en). Build it as an exported constant so the test can check each name
against a real directory under app/.
- Never touch later segments: share ids, invite tokens and pack ids are
  case-sensitive (/share/AbC123, /invite/ToKeN pass through untouched, and
  /Share/AbC is not in the set unless you also keep `AbC` byte-for-byte; if
  you add `share`/`invite`/`pack`, test that the tail is unchanged).
- A lowercase path takes exactly the code path it takes today:
  `NextResponse.next()` plus the cookie. Read the file's header comment:
  nothing here may make a static page dynamic, and the build gate is 87/87.
- Read node_modules/next/dist/docs for `proxy` before writing (AGENTS.md).
- Mind a trailing slash and an empty segment ("/", "//").

## Not in this item
/blog. tests/next-redirects.test.ts:204 pins /blog, /docs and /careers as
deliberately unanswered (w57's decision). Leave next.config.ts and that test
alone.

## Owned files
- proxy.ts
- tests/proxy-case.test.ts (new)

## Reproduce before / measure after
Unit, calling `proxy()` with a NextRequest: /Try?utm_source=x -> 308 to
/try?utm_source=x; /TRY, /Upgrade, /Auth?mode=signup, /Si -> 308 lowercased
with the query kept; /try, /, /si -> pass through with the consent cookie as
today; /share/AbC123, /invite/ToKeN, /pack/XyZ -> pass through unchanged;
/Blog and /Nonsense -> pass through (not in the set). On a local production
build, curl -I the same paths. After the integrator's deploy, curl GET only.

## Tests that must fail on main
tests/proxy-case.test.ts with the table above, plus: every name in the set
is a real page directory or a locale, and no entry has a dynamic segment.
Mutation: lowercase the whole pathname instead of the first segment; the
/Share/AbC123-style row (or a set member followed by a mixed-case tail) must
fail. Restore by shasum.

## Do not change
- next.config.ts, tests/next-redirects.test.ts, the matcher, the consent
  cookie logic and its test (tests/consent.test.ts must stay green).
- Hard rules: no production browser, curl GET only on production, never
  push.
