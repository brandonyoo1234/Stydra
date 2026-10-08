# notes-paid-wall — Live Notes keeps the free wall and two buy links after the student has paid

Read `_common.md` in this folder first.

## Problem (verified on main 6728a457)
- `app/notes/page.tsx:242` is `usePlanRefresh(userId, plan, setPlan);` — a bare setPlan. Nothing clears the quota
  error or the usage when the plan turns paid.
- `app/notes/page.tsx:1227` `{!wallAtTop && freeWall}` is not gated on the plan. The arrival variant at :1051 is
  (`wallAtTop && plan === "free"`).
- `app/notes/page.tsx:1039-1045` draws `UsageMeter` + `LastFreePack` from `usage` with no plan gate.
- Sibling screens do it right: `app/upload/page.tsx:851-859` (`onPlanChange`: `justPaid(plan, next)` →
  `setError(null)` when `quota === "free"`, `setUsage(null)`, `setNowPaid(paidPlanName(next))`, then `setPlan`),
  also app/solve/page.tsx ~329-340 and app/voice-tutor/page.tsx ~208-215. Helpers live in `lib/paid-return.ts`.
- Auditor's harness read 8 s after the plan flipped to pro: `{"buy":2,"wall":true,"meter":"Free packs 3/3 this month"}`
  at en 390x844 and ko 320x568. Screenshots and repro script `s7.mjs`:
  scratchpad/w47/paid/ (notes-press-refused-en-390.png, notes-press-paid-en-390.png, notes-flip.png).

## Who and cost
A free student walled on Generate in Live Notes who buys and returns to the tab: the page still says they are out
of free packs and offers a $13.99 button seconds after being charged, over a transcript they cannot re-record.
Risk is a second checkout press or a refund on the first sale. Pressing Generate again does work.

## Fix (app/notes/page.tsx only)
1. Replace the bare setPlan with a handler modelled on /upload's `onPlanChange`: on `justPaid(plan, next)` clear the
   free-quota refusal (this page's own error/cap state; read how `freeWall` decides to draw), `setUsage(null)`, and
   show the existing `upload.nowPaid` line (already in all ten locales; see how /upload draws it) above Generate.
   Then `setPlan(next)`.
2. Belt and braces: gate the :1227 wall on `plan === "free"` when the refusal is the free quota, and gate the
   UsageMeter/LastFreePack block on `plan === "free"`.
3. Keep the transcript, the recorder state and any draft untouched. No new i18n keys.

## Owned files
- app/notes/page.tsx
- tests/quota-visible.test.ts (add beside the existing /notes assertions)

## Reproduce before, measure after
Flow: free at 2/3 with a transcript → usage 3/3 → press Generate (intercepted, answers quota_packs_free) → set
sessionStorage `stydra-upgrade-started`, flip the faked profile to pro, dispatch visibilitychange, wait 8 s.
Before: 2 checkout links, wall text, meter "Free packs 3/3 this month". After: 0 checkout links, no wall text, no
"Free packs" meter, the paid line visible, textarea value unchanged, a second Generate press reaches the intercepted
/api/generate. Run en 390x844 and ko 320x568, plus the arrival variant (open already at 3/3, then flip): meter gone.
No horizontal overflow at 320. A student who stays free must see exactly what main shows.

## Tests that must fail on main
- /notes does not pass a bare `setPlan` to `usePlanRefresh`.
- Both `freeWall` render sites and the UsageMeter block are plan-gated.
- Mutant: revert the handler to bare setPlan → the new test fails.

## Do not change
- The press-time quota check, the wallAtTop logic, lib/use-plan-refresh.ts, lib/paid-return.ts, /upload, prices or
  any checkout href. No copy changes.
