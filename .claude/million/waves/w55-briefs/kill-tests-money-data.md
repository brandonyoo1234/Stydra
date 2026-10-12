# kill-tests-money-data — six test files for mutants that survive on the money and data code

No source change. On main 037d7473 these mutants leave the whole suite green; each file below was
written by the auditor, and the planner ran all six against main in a symlinked tree: 21 pass,
0 fail. Copies: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/kill-tests/
Copy each into tests/ (they import ../lib/... and ./fake-write-client, so they sit in tests/ as is),
read it, make it house style (eslint silent, no real network: the webhook file has its own stub
PostgREST on 127.0.0.1 and a fetch kill switch that records any non-local request; env restored in
after()), then prove every kill yourself.

| file | mutant(s) it must kill (line on main) |
|---|---|
| webhook-test-mode-and-portal.test.ts (5 tests) | app/api/webhooks/lemonsqueezy/route.ts:145 `if (payload.meta?.test_mode && process.env.LS_ALLOW_TEST_MODE !== "1")` applied anyway / loosened to any truthy value; :257 `if (portalUrl) fields.customer_portal_url = portalUrl;` deleted |
| flush-keeps-a-newer-rating.test.ts (2) | lib/outbox-flush.ts:165 `dropRating(userId, entry.packId, entry.cardIndex, ratedAt)` with the fourth argument dropped |
| outbox-days-one-at-a-time.test.ts (3) | lib/rating-outbox.ts:292 `box.days = box.days.filter((d) => d !== day)` -> `box.days = []`; :283 `if (box.days.includes(day)) return;` removed |
| error-message-edges.test.ts (4) | lib/api-response.ts:133-134 pro_required / max_required keys swapped; the >=500 boundary in transportKey moved; the status-0 -> errors.offline branch dropped; the transport line put ahead of an uncoded failure.error sentence |
| list-cap-boundary.test.ts (4) | lib/input-limits.ts:196 `value.length > maxItems` -> `>=`; :206 `total > maxChars` -> `>=`; cap constants shrunk (MAX_HISTORY_TURNS, TUTOR_PACKS, STUDY_PLAN_CARDS) |
| fair-use-last-call.test.ts (3) | lib/rate-limit.ts:530 `if (month > fairUseCap(route, plan))` -> `>=` |

## Why (what each guards)
- test_mode: the only thing between a signed Lemon Squeezy test delivery and a free paid plan plus
  a reported sale. Portal link: how a paying student cancels or changes a card.
- Outbox: a landed replay deleting a newer rating of the same card is silent loss of the student's
  last press; losing the second of two offline study days is a broken streak.
- apiErrorMessage: the Pro-vs-Max paywall sentence is the upgrade pitch; the others decide whether
  an offline student reads "you're offline" or a generic failure.
- Caps: the client sends exactly the cap (12 packs, 12 cards, 20 turns); an off-by-one refuses the
  fullest legitimate request after counting it. Fair use: the last call a subscriber paid for.

## Owned files (all new, tests only)
tests/webhook-test-mode-and-portal.test.ts, tests/flush-keeps-a-newer-rating.test.ts,
tests/outbox-days-one-at-a-time.test.ts, tests/error-message-edges.test.ts,
tests/list-cap-boundary.test.ts, tests/fair-use-last-call.test.ts.
You commit NO change to app/ or lib/. Siblings are editing lib/rating-outbox.ts (adding
dropPackRatings) and lib/rate-limit.ts (the createClient options only) in their own worktrees: pin
behaviour through exports, never by line number or by reading those two files' source.

## Procedure (the measurement)
For each mutant: `shasum` the source file, apply the one-line mutant, run
`npx tsx --test tests/<file>.test.ts`, record which test went red, restore, confirm the shasum
matches and `git diff --stat` shows only tests/. A mutant that stays green means the test is too
weak: strengthen it, do not drop the row. Each file must be green on main unmutated. In the
fair-use file assert that at least one route per plan was exercised so the loop cannot pass empty.
In the webhook file assert the recorded non-local request list is empty. Then `npx tsc --noEmit`
and `npx eslint tests` (silent). No build, no full suite (the integrator gates once).

## Handoff
A table: mutant, file:line, the test that went red, restored shasum. Any mutant you could not kill.

## Do not change
Any source file. tests/fake-write-client.ts (import it as is). Never post to a real webhook, never
touch Lemon Squeezy, no live provider call.
