# host-and-path-redirects — www is a second origin, and /login, /signup, /pricing are 404s

## Problem (verified)
1. `curl -sI https://www.stydra.xyz/auth` answers HTTP/2 200 with the app (planner re-ran it
   2026-10-11). next.config.ts has `headers()` at :81 and no `redirects()`. Everything per-student
   is origin-bound: the Supabase session and every scoped key in localStorage, the service worker,
   the push subscription; app/auth/page.tsx builds redirectTo from window.location.origin (Google,
   reset, confirmation) and the pack page builds share and invite links from it, while reminder
   mail, push and OG urls use SITE_ORIGIN = https://stydra.xyz (lib/public-pages.ts:56).
2. /login, /signin, /signup, /register, /pricing do not exist (app/ has auth and upgrade); the
   auditor's local production build answers 404 with the not-found page, whose two buttons (Back to
   home, My packs) lead neither to sign-in nor to prices.

## Who and cost
Anyone who types or is linked to www signs up on the www origin; every reminder, push click and
canonical share link then opens the apex where they are signed out with none of their local state
(pending /try pack, offline ratings). A visitor or an AI answer that guesses /login or /pricing
gets a not-found page. Low volume, a silent wall on the first-visit and return paths, close to free.

## Fix
READ node_modules/next/dist/docs first for `redirects` in next.config (AGENTS.md: this is not the
Next.js you know; confirm the `has: [{ type: "host" }]` shape and where redirects run relative to
proxy.ts in this version). Then add `async redirects()` to nextConfig:
- first rule: `{ source: "/:path*", has: [{ type: "host", value: "www.stydra.xyz" }],
  destination: "https://stydra.xyz/:path*", permanent: true }` (query string carried);
- `/login`, `/signin` -> loginPath() and `/signup`, `/register` -> signupPath() from
  lib/auth-intent.ts (INTENT_PARAM is "mode"; use the functions' output, do not hand-spell the
  query), temporary;
- `/pricing` -> `/upgrade` (public), temporary.
No rule without the host condition may match an existing route, a locale prefix (/ko, /si, ...) or
/api. If importing lib/auth-intent.ts into next.config.ts drags anything in or the config loader
refuses the alias, hard-code the two strings and pin them equal to loginPath()/signupPath() in the
test. Compiled into the route manifest like headers(): no page may become dynamic.

## Owned files
next.config.ts, tests/next-redirects.test.ts (new). tests/referrer-policy.test.ts only if a pin on
the config's shape moves. Do not touch proxy.ts.

## Tests that must fail on main
Call nextConfig.redirects() (main: not a function): exactly one rule carries a host condition, for
www.stydra.xyz, permanent, destination https://stydra.xyz/:path*, and it is first; the five path
rules are temporary and their destinations equal loginPath(), signupPath() and "/upgrade"; no
host-less rule's source equals or prefixes any directory under app/ (read app/ in the test) or any
LOCALES entry. Mutant (shasum backup, restore): drop the host condition -> red.

## Reproduce before / measure after
One local production build (NODE_OPTIONS=--max-old-space-size=3072; .env pointing at your fake, kill
switch): build must still say 87/87 static pages. `curl -sI http://127.0.0.1:<port>/login` before
404, after 307 with Location /auth...; /pricing -> /upgrade, and the destination renders 200 signed
out. `curl -sI -H 'Host: www.stydra.xyz' http://127.0.0.1:<port>/auth?redirect=%2Fpack%2Fx` ->
308, Location https://stydra.xyz/auth?redirect=%2Fpack%2Fx; without the header 200. /ko, /si,
/sw.js, /api/health/ai (no provider call: intercept or skip) unchanged.

## Handoff, for the owner
Production is only proven after the integrator's deploy (`curl -sI https://www.stydra.xyz/auth` ->
308). The cleaner alternative is Vercel Domains "Redirect www to stydra.xyz" (owner; do not touch
Vercel). Whether www is in Supabase's redirect allow-list was not verifiable.

## Do not change
headers(), securityHeaders, the Cache-Control of any route (the /api no-store idea is dropped),
package.json (the next bump is dropped from this wave).
