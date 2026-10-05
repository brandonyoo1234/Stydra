# refund-pins — pin the refund on AI routes that throw before the model answered (tests only)

## Problem (auditor: mutation runs at c98456a; sites verified)
Deleting `else await refundRateLimit(...)` leaves the FULL suite green (7676 pass at the time) at:
- app/api/chat/route.ts:277, app/api/quiz-explain/route.ts:146, app/api/solve/route.ts:279.
The same drop AND the refund->void swap survive the focused meter tests (tests/ai-void.test.ts) at:
- app/api/deepdive/route.ts:145, app/api/grade/route.ts:117, app/api/quiz/route.ts:234, app/api/podcast/route.ts:143
  (not re-run against the full suite).
- app/api/handoff/route.ts:91, :97, :103 (`await refundRateLimit(user.id, "handoff")` on a failed magic-link mint, an
  unbuildable URL, a throw): drop and swap survived tests/vision-void.test.ts + tests/refund.test.ts; NOT run against
  the full suite, and tests/handoff-route.test.ts exists: check it first.
For contrast, generate's equivalents (app/api/generate/route.ts:634, 683, 749) and extract-youtube:189 are killed:
the pattern is in tests/generate-void.test.ts and tests/escaped-throw.test.ts. tests/ai-void.test.ts drives only the
`billed` (void) arm of each catch.

## Who / cost
Today the code is right. A future edit to any of these catches can start charging a student a tutor/solve/quiz attempt
for a request where nothing was spent, or hand back attempts the meters should keep, with nothing red.

## Fix (no route code changes)
1. First run each mutant (drop; swap to voidRateLimit) at all ten sites against the FULL suite
   (`STYDRA_GATE=1 npm test` after a build) and record which survive. Skip any site an existing test already kills,
   and say which test kills it.
2. tests/ai-void.test.ts: one case per surviving AI route (chat, solve, quiz-explain, deepdive, grade, quiz, podcast):
   the stubbed provider fetch throws before any response; call the route handler; assert against the stub PostgREST
   that the api_usage row for that route was DELETED (refund) and NOT renamed `<route>:void`.
3. tests/handoff-refund.test.ts (new, only if step 1 shows survivors): stub admin.auth.admin.generateLink to
   (a) return an error, (b) return a token for a different user id / an unbuildable link, (c) throw; call the handoff
   POST handler against the stub PostgREST; assert the handoff api_usage row is gone each time.
The provider stub is a local fetch stub: no live Anthropic call, no real Supabase (the suite pins its stub env since w39).

## Owned files
tests/ai-void.test.ts, tests/handoff-refund.test.ts (new)
Mutate route files only under a shasum backup, restored byte-for-byte; `git status` must show no route file changed.

## After
A table in your report: site x {drop, swap} -> killed by <test name>. Every row killed; clean tree fail 0.
If a case exposes a real route bug (a refund that does not happen), STOP and report it: do not edit the route.

## Do not change
Any file under app/ or lib/. The existing void-arm cases.

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
