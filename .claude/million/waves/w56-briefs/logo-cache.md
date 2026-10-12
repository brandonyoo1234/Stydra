# logo-cache — the nav logo is revalidated on every hard load

## Problem (auditor measured on production by GET-only curl, 2026-10-12)
`curl -sI https://stydra.xyz/logo-224.webp` -> `cache-control: public, max-age=0,
must-revalidate`, 6,328 bytes, etag present. The file is the header logo on every
screen via CSS: app/globals.css:103 `--logo: url('/logo-224.webp')` and
logo1..logo4 at :121/:138/:155/:172 per theme. next.config.ts `headers()`
(~:133-139) has only the security headers, the id-in-path Referrer-Policy and
the language headers: nothing sets Cache-Control for /public. Session 65 (c)
names it.

## Who and cost
Every visitor on every hard navigation pays a conditional round trip for the
above-the-fold logo (/, /try, /auth, /upgrade included), on a phone in an in-app
browser. Small per visit; one rule ends it.

## Fix
In next.config.ts `headers()` add one rule for the five files
(/logo-224.webp, /logo1-224.webp … /logo4-224.webp):
`Cache-Control: public, max-age=604800, stale-while-revalidate=2592000`.
Not `immutable`, not a year: the names are not hashed and a redrawn logo must
reach browsers within a week. Either one path-to-regexp source
(`/:logo(logo\\d?-224\\.webp)`) or five literal sources from an exported list;
prefer the exported list if the regex form is in any doubt, since the test can
then read it.

FIRST read node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/headers.md
(AGENTS.md: this is not the Next you know). Its Cache-Control section (~:395)
says only hashed immutable assets cannot be overridden; confirm on a real
`next start` that the rule is honoured for a /public file and that the catch-all
security headers are still on the same response. If a custom Cache-Control on
/public is overridden in 16.2.7, DROP the item and report why; do not work round
it with a route handler or a rename.

## Owned files
- next.config.ts
- tests/next-redirects.test.ts

## Must not change
- The redirects, `securityHeaders`, `ID_IN_PATH`, `LANGUAGE_HEADERS`.
- app/globals.css, public/*, any /api Cache-Control (dropped by the w55 planner).

## Tests that must fail on main
In tests/next-redirects.test.ts (it already imports the config): the five logo
paths each match a headers() rule carrying `max-age=604800`; `/logo.png`,
`/logo-224.webp.map`, `/logo5-224.webp`, `/` and `/try` do not; the value has no
`immutable`; every one of the five files exists in public/ (so a renamed logo
fails here). Mutation: remove the rule; the test fails. shasum backup, restore.

## Reproduce before / measure after
After `NODE_OPTIONS=--max-old-space-size=3072 npm run build` and `next start` on
a port from your range (fake Supabase env): `curl -sI localhost:PORT/logo-224.webp`
and `/logo3-224.webp` show max-age=604800 plus the security headers;
`/logo.png` and `/` unchanged from main. Record the three header dumps. The
integrator repeats the production curl after deploy.
Run: tsc, `npx tsx --test tests/next-redirects.test.ts`, eslint.
