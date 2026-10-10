# handoff-copy-link — "Copy link" on the finish strip copies a link that signs the owner back in, not one that calls their pack someone else's (S)

## Problem (reproduced by the auditor on a local production build, faked Supabase)
components/BrowserHint.tsx:215 `setHref(urlWithLangParam(window.location.href, locale))`; copyLink (:267-269) copies it. The `return` variant is embedded on the pack finish strip (components/SessionNextSteps.tsx:177): "Your sign-in lives in this app. Copy the link to come back in Safari or Chrome.", and the stuck fallback (`growth.handoff.fallback`) says paste it and sign in there. Opening the copied /pack/902?lang=en signed out in Safari renders PackNotYours (app/loading-wrapper.tsx ~:838-846/:909): "This pack belongs to someone's account", primary button to /try, Log in secondary. The same copy from /review lands on /auth?redirect=%2Freview in login mode, which is right. tests/handoff.test.ts:446 pins the current expression.
Shots: scratchpad/w50-iab/shots/L3-igios-390-en-hint.png, L4-packlink-cleared-safari-390-en.png (session 4f05facd).

## Who / cost
Every paid Instagram/TikTok visitor who signs up finishes the first session on this strip. Whoever taps Copy link, or whose Open-in-browser press is swallowed (likely on TikTok), pastes a link that tells them to start over. It is the one bridge from a webview whose storage is cleared to a browser where reminders work: a lost day-2 return.

## Fix
At :215, when `variant === "return"` (signed-in student): copied href = `urlWithLangParam(window.location.origin + signInHref(pathname + search), locale)` (`signInHref` from lib/safe-path.ts:71 gives `/auth?redirect=<encoded>`; confirm safeInternalPath accepts the pack path with its query and that urlWithLangParam puts `lang` on the /auth URL, not inside the redirect). Keep the raw address for the signed-out variants (`full`, `line`), where utm and lang must survive. If the page is already /auth, keep the raw address. Check what else reads `href` state (the fallback's visible address, the escape URL): only the clipboard value should change unless the visible one is the same string, in which case both change together. BrowserHint is in /auth's first chunk: lib/safe-path.ts must not pull anything heavy (check its imports; the gate's first-chunk test reads the build).

## Owned files
- components/BrowserHint.tsx
- tests/handoff.test.ts

## Reproduce before / measure after
Harness: headless Chrome, Instagram iOS UA, signed in against a faked Supabase, finish a session on /pack/<id>, press Copy link, read the copied value (stub navigator.clipboard.writeText). Before: /pack/<id>?lang=en. After: /auth?redirect=%2Fpack%2F<id>...&lang=<locale>; a fresh signed-out Safari-UA profile shows the login form ("Welcome back") in that language, and the redirect param returns to the pack. /try and /auth (signed-out variants) still copy the page's own URL with utm and lang intact; en, ko and si.

## Tests that must fail on main
Update the pin at tests/handoff.test.ts:446 to the two-branch expression and add: the return branch goes through signInHref; the copied value never carries a token (the existing no-token assertions stay). Mutation: collapse back to the raw location and it fails.

## Do not change
The escape/handoff URL logic (/api/handoff, checkedHandoffUrl, escapeKind), dismissal, prepaint. components/ReviewSession.tsx and SessionNextSteps.tsx (not yours). No dictionary change. PackNotYours stays as is for real strangers.

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
