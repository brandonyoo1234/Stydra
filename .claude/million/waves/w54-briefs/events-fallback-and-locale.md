# events-fallback-and-locale — seven funnel events stop vanishing at the production CHECK, and every event carries the page's language

## Problem A (verified in source and SESSIONS.md; production itself not read)
app/api/events/route.ts:423-430 inserts the row and, on error, only logs `[events] row dropped: <code>`. SESSIONS.md (~:2220-2235, repeated ~:3074, :5044; owner item 6 still open in Session 63 (c)) records that production's `funnel_events_event_check` admits only page_view, view_content, lead, complete_registration, initiate_checkout, purchase, upgrade_shown, demo_refused, claim_lost, first_pack. So demo_sample, signup_submitted, share_created, share_saved, first_study, return_visit, checkout_intent answer 204 and store nothing (23514), in logs Vercel keeps about an hour. first_study fires once per account ever (lib/first-study.ts) and cannot be re-sent later; return_visit (lib/return-visit.ts) is the only row carrying a reminder/push return. tests/funnel-log.test.ts checks the repo's SQL against FUNNEL_EVENTS, never the live list, so the gate is green. Auditor's repro: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w54m/live-check.mts (9 stored, 7 refused). The measurement read due 10-17 is built on these rows.

## Problem B (verified)
lib/funnel.ts:661-695 `trackFunnel` fills anon id, path, webview, fbp/fbc and first-touch utm but never `locale`; it lands only where a call site passes it. Every upgrade_shown, initiate_checkout, checkout_intent, first_pack, first_study, return_visit, claim_lost and share_created row has a null locale, and a signed-out row cannot be joined to profiles.language — so the paywall rate per language has no denominator for strangers.

## Fix A (route)
When the insert error is code 23514 AND its message names the event check (`funnel_events_event_check` / the event column), insert once more with `event: "page_view"` and `refusal_code: "ev_<name>"` (append ":<original refusal_code>" when there was one, e.g. `ev_checkout_intent:pricing_page`), keeping event_id, anon_id, user_id, path, locale, utm columns and webview. Log only if the second insert also fails. Self-healing: once the owner runs the DDL the first insert succeeds and rows land under their own names. Never retry on 42P01 or any other code. The Meta relay is untouched and still keyed on the original name (none of the seven has a CAPI name; assert it). Do not move or edit `requestConsent` in this file (try-refusal-consent copies it to a lib this wave).
Document, in lib/funnel.ts's refusalCode note and db/funnel-events.sql's column comment (comment only, no DDL change): while the CHECK is narrow these seven live on page_view rows labelled `ev_*`, so page-view counts must add `(refusal_code is null or refusal_code not like 'ev\_%')`, and each event is `event = '<name>' or refusal_code like 'ev_<name>%'`.

## Fix B (lib/funnel.ts)
In trackFunnel, default `locale: extra.locale ?? pageLocale()`, where pageLocale reads `document.documentElement.lang` and keeps it only if it is one of LOCALES (lib/i18n/config.ts); first confirm the app keeps `<html lang>` in step with a language switched in the client, and if it does not, read the same source the LanguageProvider persists. A call site's own locale wins. No new column; the route already accepts locale on any event.

## Owned files
app/api/events/route.ts · lib/funnel.ts · db/funnel-events.sql (comments only) · tests/funnel-log.test.ts · tests/funnel-wiring.test.ts · tests/funnel-locale-default.test.ts (new, optional).

## Tests that must fail on main
- tests/funnel-log.test.ts: a stub mode "live-check" answering 400 `{ code: "23514", message: …funnel_events_event_check… }` for any event outside the ten admitted names. POST first_study, return_visit, checkout_intent (with a refusal code) through the real handler with consent granted: exactly one stored row each, event page_view, refusal_code ev_<name>[:code], same event_id and user_id (main: 0 rows). An admitted name is still one row under its own name with one insert attempt; a 42P01 stores nothing and makes one attempt; a 23514 on another constraint makes one attempt.
- Locale: with window/document/navigator.sendBeacon stubbed, consent granted and documentElement.lang = "ko", `trackFunnel("upgrade_shown", { refusalCode: "wall" })` sends locale "ko"; an explicit "si" sends "si"; lang "xx" or "" sends no locale key. Red on main.
- Mutants: delete the retry → red; retry on 42P01 → red; let the default override an explicit locale → red.

## Measure after
`npx tsx /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w54m/live-check.mts` (stub only): before 9 stored / 7 refused; after 16 stored, seven as page_view with ev_* labels. `npx tsx --test tests/funnel-log.test.ts tests/funnel-wiring.test.ts tests/retention.test.ts` 0 fail.

## Do not change
No DDL, no production read or write, FUNNEL_EVENTS itself, lib/capi.ts, consent rules, app/auth/page.tsx (not passing a user id from the body: the route trusts only the bearer token), any call site.

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
