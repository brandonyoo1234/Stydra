# quiz-next-and-results: Next is live while the explanation loads, and the next action sits under the score

## Problem A (verified in source; timings are the auditor's)
app/quiz/[id]/page.tsx:826 `disabled={loadingExplanation}` on Next. The flag wraps the /api/quiz-explain call in handleAnswer (~394-441), whose deadline is AI_REQUEST_DEADLINE_MS = 150_000 (lib/fetch-deadline.ts:79). With the route answered after 6 s, Next sat disabled at 50% opacity for 5673 ms while the right option was already marked. Session 54's addendum lists this as unmeasured.
Who: every wrong answer on every quiz. A greyed primary button mid-quiz for as long as the model takes is where a phone user closes the tab.

## Problem B (verified in source)
On the results screen the order is icon, score, streak pill (~:862-870), the whole Review list, then the action row (~:940-985: Retake, Share, `missed.length > 0` study-the-missed link, Start studying). Measured at 390x844 on a 7/10 result: "Study the N cards you missed" top at 1564 px, about two screens down (2.5+ at 375x667).
Who: every student finishing a quiz with a miss, the common case. The one thing that keeps them studying is out of sight.

## Fix
A. Remove the disabled gate so Next works as soon as the answer is marked. Tie each explain request to its question: a request id or AbortController so a late reply cannot paint question N's explanation onto N+1, cannot clear N+1's loading state, and cannot land on the results screen. Put the "does this reply still apply" decision in a small pure helper in a new lib/explain-turn.ts (lib/study-fx.ts belongs to another item). Mind `nextRef = useFocusRescue(... && !loadingExplanation)` at :187 and the comment at :183: focus must still reach Next. The panel keeps its loading line for those who wait. A resumed quiz (:798 comment) behaves as today. Check whether an abandoned explain call is refunded or billed today and do not change that.
B. Move the primary next action directly under the score and streak pill, above the Review list: the study-the-missed link as the btn-glow primary when `missed.length > 0`, otherwise Start studying. Keep Retake and Share in the bottom row and do not render the primary twice. min-h-11, full width on a phone. It must not move when the streak pill resolves: reserve the pill's slot or place the action so nothing shifts.
No new strings.

## Owned files
app/quiz/[id]/page.tsx, lib/explain-turn.ts (new), tests/explain-turn.test.ts (new), tests/quiz-results-order.test.ts (new)

## Measure (harness, /api/quiz-explain intercepted)
- 6 s delay: ms from a wrong pick to Next enabled, before ~5673, after under 100. Press Next at 1 s, answer the next question wrong, let the first reply land (canned replies carry the question number): only the second explanation ever shows and its loading line is not cleared early. Finish the quiz with a reply in flight: nothing changes on the results screen.
- 7/10 result at 390x844 and 375x667, en and ko: the missed link's top is inside the viewport and at least 44 px tall; 10/10: Start studying likewise; layout-shift entries on the results screen not worse than main; reduced motion same positions; no sideways scroll at 320 (tests/quiz-overflow stays green).

## Tests that must fail on main
explain-turn: a reply for an earlier turn is refused, the current one accepted. Source pins: Next carries no `disabled={loadingExplanation}`; the primary link appears before the Review list in the results block. Mutant: remove the stale-reply guard.

## Do not change
lib/study-fx.ts, components/study-fx/*, lib/quiz-missed.ts, the share text or `shareResult`, the streak write and day-claim logic, app/api/quiz-explain, dictionaries.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
