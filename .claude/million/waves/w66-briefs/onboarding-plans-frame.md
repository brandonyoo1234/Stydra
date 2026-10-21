# w66 onboarding-plans-frame: no blank frame between the name step and the plans

Carried from Session 75 (d) in `.claude/million/SESSIONS.md`. Small and separate
from the whiteboard; it shares no file with it.

## The defect (evidence re-checked on 43038120)

`app/onboarding/page.tsx:58` loads the plans step as
`dynamic(() => import("@/components/OnboardingPlans"), { ssr: false })` with no
`loading`. The chunk is first requested only when the step flips: the name save
runs `const plan = await readPlan(supabase, uid); if (plan === "free") { setStep("plans"); return; }`
(around 375-379) and the render at 468-469 mounts `<OnboardingPlans ... />`.
Between the flip and the chunk arriving the page draws nothing: the name form
has gone, the plans have not come, and on a phone that is a few hundred ms of an
empty screen on the step that sells Pro.

## You own

- `app/onboarding/page.tsx`
- `tests/onboarding-plans-frame.test.ts` (new)

Nothing else. `components/OnboardingPlans.tsx` is not yours; leave it alone.

## Do

1. Warm the chunk early: when the name save starts (before `await readPlan`),
   call the same `import("@/components/OnboardingPlans")` once and ignore its
   promise (catch and drop a failure; the dynamic() will retry). A paying
   account just wastes one cached fetch; a free one gets the chunk during the
   save's own round trip.
2. Give the `dynamic()` a `loading` that draws the frame the plans step sits in
   (the same `min-h-screen` wrapper and `S.bg` background, nothing that moves,
   no spinner text that needs a key), so the worst case is a calm empty frame
   in the right colours, not a flash.
3. Keep the name form's own chunk free of checkout code: the warm-up must stay a
   dynamic `import()`, never a static one. tests/onboarding-plans.test.ts already
   scans this page; it must stay green unchanged.

## Test

`tests/onboarding-plans-frame.test.ts`, a source scan like
tests/onboarding-plans.test.ts: the `dynamic()` for OnboardingPlans has a
`loading`; the warm-up `import("@/components/OnboardingPlans")` appears in the
save path textually before `await readPlan`; no static import of
OnboardingPlans or of anything under `lib/` that the plans use for checkout.
Mutation-test: delete the warm-up line and the `loading` in turn (shasum
backup, restore byte for byte) and see each fail.

## See it (optional, only with the full harness)

If you walk it in a browser: installed Google Chrome, headless, your own
`--user-data-dir`, a remote-debugging port from your range; the local dev or
start server gets your fake Supabase URL, never the real one; a kill switch
fails every non-local request before Chrome starts; your fake answers the
profile read with a free plan. Throttle to Fast 3G and record when the name
form leaves and the plans paint, before and after. Never load a production
page; never touch Lemon Squeezy (intercept anything checkout-bound).

## Done when

`npx tsc --noEmit` 0, `npx eslint app components lib scripts tests` silent,
both onboarding tests pass, the full `npm test` once, and
`NODE_OPTIONS=--max-old-space-size=3072 npm run build` 87/87 (death by memory:
wait two minutes, retry). Commit on your branch; never push.

**Report:** the diff in a few lines, test counts, mutation results, and the
before/after timings if you walked it.
