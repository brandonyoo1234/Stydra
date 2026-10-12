# home-outage-offers — the signed-in home stops selling Pro and Max while the AI is down

Size S. Base: main 112a1b29.

## Problem (verified on main)
`app/signed-in-home.tsx` never imports `lib/use-ai-health`. During an outage
(`/api/health/ai` answers 503 `{ok:false}` on production today) it still:
- fires `upgrade_shown` (:873-874, `offersUpgrade = ready && plan === "free" && !pending`),
- draws a `CheckoutLink` on each padlocked toolkit row (:1675-1691, Pro and Max),
- draws the plan banner with a Pro `CheckoutLink` (:1716) and `YearlyAlt` (:1744).
Only the embedded `UpgradeNudge` (:1430) is withheld, by its own
`useOfferClear` (components/UpgradeNudge.tsx). Session 67 (c) counted 4
checkout links on this screen with health down; w57 fixed the dashboard, the
pack page and the walls only.

## Who and cost
Every free account: `/` is the signed-in home. A purchase here buys a plan
whose every AI feature fails, so the first paying customer would open with a
refund. It also writes `upgrade_shown` rows the other screens deliberately
withhold.

## Fix (this file only)
- `const clear = useOfferClear(offersUpgrade)` from `@/lib/use-ai-health`
  (already exported; ask only when there is an offer, so a paid account
  causes no health request from this screen).
- Gate on `clear`: (a) the `useFunnelOnce("upgrade_shown", ...)` condition;
  (b) the row's price/checkout button (keep the padlock badge and row text);
  (c) the plan banner.
- When health is known down, draw one `AiDownNote` with the existing
  `upgrade.aiDownNote` where the banner was, so the locked rows are
  explained. Use `useAiDown(offersUpgrade)` or derive from the verdict; do
  not read the health route directly. No new dictionary key.
- Leave `reported={offersUpgrade}` on the nudge as is. Leave the header link
  (:950) and the phone banner (:1370): they go to /upgrade, which already
  says the outage. "unknown" (health 500 / rejecting) still draws offers,
  per `offerClear`.

## Owned files
- app/signed-in-home.tsx
- tests/home-outage-offers.test.ts (new)

## Reproduce before / measure after
Local production build against the fake Supabase, health intercepted in the
page, free account with one pack, 390x844 and 1280x720:
- health 503 `{ok:false}`: before 4 checkout anchors and one `upgrade_shown`
  POST to /api/events; after 0 anchors, exactly one `[data-ai-down]`, no
  `upgrade_shown`.
- health 200 `{ok:true}`: 4 links (3 with no yearly variant) and one
  `upgrade_shown`, drawn only after the answer.
- health 500: links drawn.
- paid account: no request to /api/health/ai caused by this screen.
- No layout jump on the first screen at 320x568 when the note replaces the
  banner (the banner is below the fold; say what you measured).

## Tests that must fail on main
tests/home-outage-offers.test.ts (source-level, like
tests/ai-down-notice.test.ts): the home imports `useOfferClear`, the
`upgrade_shown` condition, the row button and the banner each carry `clear`,
and an `AiDownNote` with `upgrade.aiDownNote` is drawn. Mutation: drop
`clear` from the banner condition, the test must fail; restore byte-for-byte
(shasum).

## Do not change
- lib/use-ai-health.ts and lib/hold-still.ts (owned by health-wait-bounded;
  its API `useOfferClear` / `useAiDown` / `offerClear` stays as it is).
- components/UpgradeNudge.tsx, components/CheckoutLink.tsx, the dictionaries.
- Guards to run yourself (seconds): tests/status-announced.test.ts,
  tests/pricing-truth*.test.ts (PLAN_AWARE), the 51 tests that read
  app/signed-in-home.tsx (`grep -l signed-in-home tests/*.ts`), tsc, eslint.
- Hard rules: fake Supabase only, kill switch for non-local requests, no
  production browser, no /api/generate or /api/try through a server, no push.
