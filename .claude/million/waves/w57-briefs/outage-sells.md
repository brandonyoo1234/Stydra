# outage-sells — the screens that sell Pro during an AI outage (size M)

## Problem (read on main 148d21f4; production /api/health/ai is 503 today)
1. Stale line. lib/use-ai-health.ts:143-156 `useAiDown` has an effect on `[when]` only. /upgrade passes
   `true` (app/upgrade/page.tsx:249), so health is asked once per mount and `down` is never re-asked. A tab
   left open says "paused on our side" for ever after credit is added. AI_HEALTH_TTL_MS (120 s) only helps
   if somebody calls aiHealth() again; nobody does.
2. Late shift. app/upgrade/page.tsx:806-814 draws `{aiDown && <AiDownNote className="mt-5" …/>}` in flow
   above the plan cards ("No room is held for it"). Session 66 (a): 68 px at 390, 91 at 320 (en, ko), 91/114
   in si. The health GET may take up to 20 s (DEADLINE_MS), so Get Pro / Get Max move under a thumb.
3. Offers still drawn. Nothing but /upgrade and /upload reads health: components/UpgradeNudge.tsx
   (dashboard + home), `ProOffer` and the capped panel in app/pack/[id]/page.tsx (CheckoutLinks at :242 and
   :333), components/UpgradePrompt.tsx:119 (quota wall on /upload, /notes, /solve, tutor, voice tutor).

## Who and cost
Every free account that opens the dashboard, a pack or a wall during an outage is one tap from Lemon Squeezy
with no word that what Pro buys fails on its first press. No payer exists yet: this is about not turning
the first sale into a refund request.

## Fix
- lib/use-ai-health.ts: while `when && down`, ask again after AI_HEALTH_TTL_MS and on
  visibilitychange → visible; clear the timer and listener in the effect cleanup. Health GETs stay ≤ 1 per
  2 min per tab; nothing is asked while `when` is false or the verdict is not "down".
- app/upgrade/page.tsx: the note's arrival must move the plan cards 0 px (out of flow: fixed/sticky status
  strip, or placed in room the header already has). Keep role=status, no link inside, one health GET,
  checkout untouched. Do not reserve a row for every visitor (tests/upgrade-buy-above-fold.test.ts).
  First-load budget: /upgrade is 229,716 of 231,500 B. Stay under.
- components/UpgradeNudge.tsx, and ProOffer + the capped panel in app/pack/[id]/page.tsx:
  `const aiDown = useAiDown(<the condition that already draws the offer>)`; render nothing while true, and
  do not fire upgrade_shown / onSeen for an offer that is not drawn. No health GET when the offer would not
  have been drawn anyway (paid plan, below threshold, dismissed).
- components/UpgradePrompt.tsx: keep the wall (the quota is real); draw
  `<AiDownNote text={t("upgrade.aiDownNote")}/>` above the checkout button while down. Existing key, no
  dictionary change.
- tests/ai-down-notice.test.ts: loosen the hook regex (:194-200) for the re-ask, and turn the users
  deepEqual (:263-267) into an allow-list (subset check) naming: app/upgrade/page.tsx, app/upload/page.tsx,
  lib/use-ai-health.ts, components/UpgradeNudge.tsx, components/UpgradePrompt.tsx, app/pack/[id]/page.tsx,
  app/quiz/[id]/page.tsx, app/ai-tutor-chrome.tsx, app/solve/page.tsx, app/voice-tutor/page.tsx,
  app/try/page.tsx (the last five belong to sibling items `outage-screens` and `quiz-failed-start`). The
  "only lib/use-ai-health.ts fetches the route" assertion stays exact.

## Owned files
lib/use-ai-health.ts · app/upgrade/page.tsx · components/UpgradeNudge.tsx · components/UpgradePrompt.tsx ·
app/pack/[id]/page.tsx · tests/ai-down-notice.test.ts

## Reproduce before / measure after
Local production build, fake Supabase, kill switch, /api/health/ai answered in the page with production's
answer (503 `{"ok":false}`), delayed 3 s.
Before: /upgrade plan-card top moves 68-114 px when the answer lands; a free account past the nudge
threshold sees the nudge with a checkout link; a pack page shows the Pro offer.
After, 390x844 and 320x568, en/ko/si: plan-card top y identical before and after the answer; nudge and
pack offers absent with 0 upgrade_shown events, present again with health 200; UpgradePrompt shows the note
above the button; flip the interceptor to 200 and the /upgrade line is gone within 130 s without a reload,
and at once on tab re-focus after the TTL.

## Tests that must fail on main
- hook: with fake timers, a "down" verdict is re-asked after AI_HEALTH_TTL_MS and on visibilitychange, and
  the timer is cleared on unmount (mutant: drop the re-ask → red).
- UpgradeNudge, UpgradePrompt and the pack page name useAiDown; the nudge and pack offers return nothing
  while down; UpgradePrompt draws AiDownNote before its CheckoutLink.
- /upgrade's note is not in the flow of the cards' container (source pin on whatever placement you choose).
Run: tsc, eslint (silent), tests/ai-down-notice.test.ts, tests/upgrade-buy-above-fold.test.ts, and
tests/first-load-budget.test.ts after one build.

## Do not change
Checkout URLs, prices, CheckoutLink, the quota wall's existence, upgrade.aiDownNote's text, any dictionary,
anything else on the pack page (exam row, Study buttons, editor). The sibling items own the quiz, tutor,
solve, voice-tutor and /try pages: do not touch them.
