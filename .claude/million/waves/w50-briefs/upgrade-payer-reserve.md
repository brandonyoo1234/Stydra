# upgrade-payer-reserve — the refund promise and the Max card stop jumping 117 px on /upgrade for a signed-in student (S)

## Problem (measured on a production build of b99ccc1d, fake Supabase, real CDP input, hadRecentInput excluded)
/upgrade signed-in free: CLS 0.057 (en 390x844), 0.053 (en 320x568), 0.064 (ko 390), 0.052 (ko 320), one entry at the moment the plan read lands. At en 390: "Try it risk-free" paragraph y403 -> 520, Max H2 937 -> 1053, Max CTA 1075 -> 1191. Cause: app/upgrade/page.tsx:418-423 `skeleton()` draws only the button; `buy()` (:336-367) adds `<CopyCheckoutLink>` (components/CheckoutLink.tsx, button minHeight 40 + mt-3 + note paragraph) once `userId` is set, in both paid cards. Signed-out visitors do not shift (CLS 0): they never get the copy block.
Evidence: scratchpad/w50-cls/shots/load-_upgrade-en-390.png, -ko-390.png, -en-320.png and w50-cls/upg.mjs in session 4f05facd.

## Who / cost
Every signed-in free student who opens /upgrade on a phone (the destination of every upgrade wall and the fifth tab), every visit. The jump lands on the risk-reversal line under the buy button. No paying customer yet: this is the money page.

## Fix
In `skeleton()` also draw an aria-hidden, visibility:hidden twin of the copy block with the real translated strings so it wraps exactly like the real one: read the actual markup/classes of CopyCheckoutLink (button classes, minHeight 40, the note `<p>`) and mirror them, holding `t("upgrade.payer.copy")` and `t("upgrade.payer.note")`, wrapped in a `payer-reserve` div. app/globals.css: `.payer-reserve{display:none}` and `html[data-auth="in"] .payer-reserve{display:block;visibility:hidden}` (`data-auth` is set pre-paint by app/layout.tsx:301-303) so a signed-out visitor reserves nothing. No comment inside the CSS blocks (Lightning CSS drops declarations after an in-block comment). No new copy. Check where else skeleton() is used (billing views, planFailed) so no state keeps a blank 117 px gap for good: when the plan read fails, or the student turns out to be paid, the page must not hold an empty reserve.

## Owned files
- app/upgrade/page.tsx
- app/globals.css
- tests/upgrade-payer-reserve.test.ts (new)

## Reproduce before / measure after
Before: as above. After: CLS <= 0.01 at 390x844 and 320x568 in en and ko, the risk-free paragraph's top identical before and after the plan read; signed-out /upgrade still CLS 0 with no gap under the button; the buy button still above the fold (tests/upgrade-buy-above-fold.test.ts green); a stored token the server refuses falls back without a permanent gap. Prices 19.99 / 39.99 untouched.

## Tests that must fail on main
Source-level, like tests/upgrade-buy-above-fold.test.ts: the skeleton renders both payer strings inside an aria-hidden .payer-reserve; its classes/minHeight equal CopyCheckoutLink's (read both files, do not hard-code twice); globals.css shows the reserve only under html[data-auth="in"]. Mutation: delete the reserve and the test fails.

## Do not change
components/CheckoutLink.tsx, checkout URLs, tracking, prices, dictionaries. Other rules in globals.css (rule order matters there: tests/nav-hit-area.test.ts). The desktop rail shift (0.14 at 1280) is a separate, dropped item.

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
