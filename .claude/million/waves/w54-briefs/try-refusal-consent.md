# try-refusal-consent — a refused demo run writes no event-log row without consent

## Problem (verified)
app/api/try/route.ts:363-376 `logRefusal(status, capId)` inserts `{ event: "demo_refused", path: "/try", anon_id: capIdForLog(capId), refusal_code }` into funnel_events with no consent check; called at :499. capIdForLog (lib/anon-cookie.ts ~:175) is "cap:" + a sha256 prefix of the demo-cap cookie: a stable per-browser identifier. app/privacy/page.tsx:212 says that for EEA/UK visitors before an answer "our own event log records nothing either", and the page says the cap identifier and analytics are kept so they cannot be joined. Every other writer honours it: app/api/events/route.ts:323-336 `requestConsent(request)` re-derives consent server-side (cookie, Sec-GPC, x-vercel-ip-country) and :369 returns before the insert. logRefusal predates that and was never brought under it.

## Who / cost
Every visitor who hits a demo cap while declined, unanswered in the EEA/UK, or sending GPC. Low volume; it is the one place the written consent promise is false in code.

## Fix
- New lib/request-consent.ts exporting `requestConsent(request: Request): "granted" | "denied" | "pending"` with the same three inputs and the same `consentFrom` / `consentRequiredIn` / CONSENT_COOKIE / REGION_CONSENT_REQUIRED the events route uses (copy the function and its comment's substance).
- DO NOT edit app/api/events/route.ts — another w54 item owns it. Its private copy stays this wave; say in your report that the route should import the shared one next wave. Add a test that the two agree on a table of header combinations (import the lib; for the route, drive its POST and observe row / no row, or compare source text of the function body).
- In app/api/try/route.ts pass the request into logRefusal and write the row only when `requestConsent(request) === "granted"`. Otherwise write nothing to the database and emit one server log line with the refusal code only (no cap id, no IP) so an outage of caps is still visible in logs.
- The response to the visitor is unchanged in every case.

## Owned files
lib/request-consent.ts (new) · app/api/try/route.ts · tests/try-refusal-consent.test.ts (new).

## Tests that must fail on main
Drive the real /api/try POST handler against the stub PostgREST with the claim answered as refused (find how tests/anon-quota.test.ts or tests/try-*.test.ts reach a refusal with no model call; the model must never be reached):
(a) `x-vercel-ip-country: DE`, no consent cookie → 0 funnel_events inserts (main: 1);
(b) `Sec-GPC: 1` → 0; (c) consent cookie denied → 0;
(d) consent granted (cookie granted, non-EEA country) → exactly 1 row with event demo_refused, path /try, the refusal code and the cap: anon id;
(e) no cookie, country US → whatever `consentFrom` answers for the events route in that case; assert the two routes agree rather than hard-coding it.
Response status and body identical across (a)-(e). Mutant: remove the gate → (a)-(c) red; pass the body's claim instead of the request's headers → red.

## Measure after
Test output only. Do not call /api/try through a server.

## Do not change
The caps themselves, the refusal copy, lib/anon-cookie.ts, the privacy page text (owner wording), app/auth/page.tsx's attribution (owner call), app/api/events/route.ts.

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
