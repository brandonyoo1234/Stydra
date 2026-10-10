# auth-forgot-tap — /auth's Forgot password gets a 44 px tap area on a phone (S)

## Problem (computed from the classes on main, not measured in Chrome)
app/auth/page.tsx:961-971: the button is `relative tap mt-2 text-xs underline`. text-xs is a 16 px line; `.tap::after` adds 6 px each way (app/globals.css:596-600), so the hit area is 28 px, with the password field 8 px above (mt-2) and the submit row 8 px below (:980 `pt-2`). w49's auth-login-tap gave the sibling "Log in" line `tap tap-tall` (44) and left this one (Session 59 (d)4).

## Who / cost
A returning student on a phone who forgot the password: a thumb 8 px low presses Login and gets a wrong-password error instead of a reset mail. Low volume, cheap.

## Fix
On the Forgot password button only, reach 44 px without the region overlapping the password field or the submit button. `tap-tall` alone (12 px each way) would overlap both 8 px gaps, and the later-painted neighbour takes the overlap, so add real vertical room: e.g. a few px of padding/margin plus an ::after inset that together sum to 44 and stay inside the gaps. Use Tailwind utilities in the className (`after:absolute after:content-[''] after:-inset-x-2 after:-inset-y-[..]`, padding), NOT a new rule in app/globals.css (owned by upgrade-payer-reserve this wave). Note the unlayered `.tap::after` in globals.css beats a layered Tailwind `after:inset` utility, so drop the `tap` class from this button rather than trying to override it. Keep the look unchanged for a mouse; the form may grow by at most the added padding and must not shift after paint.

## Owned files
- app/auth/page.tsx
- tests/auth-login-tap.test.ts

## Reproduce before / measure after
Headless Chrome on a local build at 390 and 320 with touch emulation, en and ko, login mode; nothing is submitted. Before: elementFromPoint about 15 px above/below the link's centre returns the input or the submit button. After: 21 px above and below returns the Forgot button; the password field and submit button keep their own centres and edges; signup mode unchanged (the button is not drawn there); /auth's first-paint fpText still matches; `STYDRA_GATE` /auth first-chunk test unaffected (no new import).

## Tests that must fail on main
In tests/auth-login-tap.test.ts: the arithmetic for Forgot (line height + padding + insets = 44, and the part outside the box <= the gap to each neighbour), and pin the downward 12 px on the Log in line that (d)4 says is unpinned.

## Do not change
app/globals.css. The Log in line's classes. The Terms/Privacy inline links (exempt). The forgot() handler and its copy.

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
