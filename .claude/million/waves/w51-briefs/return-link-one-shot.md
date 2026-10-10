# return-link-one-shot — the copied return link does not replay a finished checkout

## Problem (verified on main)
lib/return-link.ts:34-44 copyLinkFor builds the redirect from `url.pathname + url.search`
whole: `copyLinkFor("https://stydra.xyz/?upgraded=1&lang=ko", "ko", true)` yields a redirect of
`/?upgraded=1&lang=ko` (failing test "4" in /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51-loose/w51-loose-evidence.test.ts).
components/BrowserHint.tsx:~220 reads window.location.href at mount; lib/plan-refresh.ts
(~:282-300) shows `upgraded` is the one-shot mark app/signed-in-home.tsx turns into a checkout
mark and strips with replaceState, so whether it is still in the address depends on effect
order. Session 60 (d)4 lists it.

## Who / cost
A buyer who finished Lemon Squeezy's checkout inside an in-app browser and copies the link:
every later paste signs in to /?upgraded=1 and replays "payment received, waiting for your
plan". Rare (needs a payer) but it is the first minute of the first paying customer, and it is
a one-line fix with the test written.

## Fix (lib/return-link.ts)
Delete one-shot parameters from the inner address before it goes into signInHref: `upgraded`
(import UPGRADED_PARAM from lib/plan-refresh.ts if it is exported; do not edit that file — if
it is not exported, use a local constant and a test that pins the two equal by reading the
source). Keep lang, study, sample, plan and every other parameter: they make the pasted page
the same page. Apply the same strip in the signed-out branch (the bare own URL).

## Owned files
lib/return-link.ts, tests/handoff.test.ts

## Measure
Before: evidence test 4 fails. After: it passes, moved into tests/handoff.test.ts, plus:
signed-out copy of /?upgraded=1&lang=ko has no upgraded; ?study=1&sample=1 are kept; a URL
whose only parameter was upgraded has no stray "?"; /auth still never returns to /auth; no
token and no hash. tests/webview.test.ts and the handoff-copy-link cases stay green.

## Do not change
lib/plan-refresh.ts, components/BrowserHint.tsx, signInHref / lib/safe-path.ts.

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
