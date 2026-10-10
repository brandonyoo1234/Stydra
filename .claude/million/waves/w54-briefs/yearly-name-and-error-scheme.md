# yearly-name-and-error-scheme — a monthly variant with "year" in its name is not reported at the yearly price; the crash screen is dark

## Problem (verified)
(a) lib/subscription.ts:111 `const YEARLY_NAME = /\b(year|yearly|annual)/i;` and :118 tests the variant NAME before any id. A monthly variant named "Pro – first year offer", "New Year promo" or "Back to school year 2026 monthly" is read as yearly, and its Purchase goes to Meta at 104.99/149.99 instead of 13.99/19.99 — on the one event the ad optimiser weights by value. No test drives a `subscription_created` whose variant maps to the free plan (Session 63 (d)4).
(b) app/global-error.tsx:203 renders its own `<html lang={lang}>` with no color-scheme, while app/layout.tsx and globals.css set dark everywhere else (w53 color-scheme-dark). Scrollbars, focus rings and form controls on the crash screen come up light on the dark background.

## Who / cost
(a) Nobody until the owner names a variant with "year" in it; then every monthly sale is reported 7x. Cheap to close before the first paying customer. (b) Cosmetic, on a screen seen after a crash.

## Fix
(a) Tighten the name rule: yearly when the name matches `/\b(yearly|annual(ly)?|per year|1[- ]year|12[- ]months?)\b/i`, or `/\/ ?(yr|year)\b/i`, or ends in the bare word year allowing closing punctuation (`/\byear\s*[)\]]?\s*$/i`). A name that also says "monthly" or "month" (not "12 months") is monthly. The LS_VARIANT_PRO_YEARLY id match still decides when the name says nothing — check the order so a monthly-by-name variant whose id is in the yearly list is still yearly by id (id is the stronger signal for period when present; keep whatever precedence the existing tests pin and say which you kept).
(b) `<html lang={lang} style={{ colorScheme: "dark" }}>` and `<meta name="color-scheme" content="dark" />` in its head (global-error renders its own document; read node_modules/next/dist/docs on global-error first).

## Owned files
lib/subscription.ts · tests/subscription.test.ts · tests/purchase-reported-once.test.ts · app/global-error.tsx · tests/global-error-scheme.test.ts (new; or extend the w53 color-scheme test if one already lists files — grep tests for "color-scheme").

## Tests that must fail on main
- Name table: "Stydra Pro Yearly", "Annual", "Pro (year)", "Pro / year", "Pro 1-year" → yearly; "Pro – first year offer", "New Year promo", "Back to school year 2026 monthly", "Promo", "" → monthly. Red on main for the three middle ones.
- tests/purchase-reported-once.test.ts, through the real POST handler against the stub PostgREST and the stubbed Meta fetch (no network): a monthly created named "Pro first year offer" relays 13.99 (main: 104.99); "Stydra Pro Yearly" still relays 104.99.
- New: a created whose variant maps to no plan writes no purchase row and makes no Meta call (may already pass — then it is a pin, say so).
- Source/behaviour test: app/global-error.tsx's html carries colorScheme dark and the head carries the meta. Red on main.
- Mutants: restore the old regex → red; drop the colorScheme style → red.

## Measure after
Test output only. Optional: force the global error on a local build (fake Supabase, kill switch) and read `getComputedStyle(document.documentElement).colorScheme === "dark"`.

## Do not change
No Max yearly price is invented (owner call). No webhook ledger, no unique index (DDL is the owner's). Do not post anything to Lemon Squeezy or Meta. Not app/upload/page.tsx (the waitForOtherTab mutants are not in this item).

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
