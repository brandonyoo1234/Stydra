# auth-login-first-paint: "Forgot password?" and the second button in the reader's language from the first paint of a login visit

## Problem (verified in source on ad9affb0; not timed this wave)
app/auth/page.tsx:225 `loginWord(key)` returns a held word until the dictionary is ready, and is used for auth.welcomeBack (:815), auth.subtitle (:824) and auth.login through `actionLabel` (:777-779). Two labels on the login form still go through plain `t()`: `t("auth.forgotPassword")` at :963, and the second button `actionLabel(other)` at :993, which on a login visit is the sign-up label. lib/i18n/first-paint-script.ts AUTH_FIRST_PAINT_KEYS (:57-) has auth.signup but not auth.forgotPassword; read AUTH_LOGIN_REMAP and `heldLoginWord` to see which keys a login visit can hold. Session 54 (d)5 lists this residual.
Who: returning users signing in on a slow phone in ko/es/si/hi and the other six: two English labels among translated ones for the seconds before the dictionary chunk lands (w31 measured up to ~10 s on Slow 4G). Polish on the form every returning user meets.

## Fix
Add auth.forgotPassword to the first-paint keys and the login held-word path; route the second button's label through the held word when `intent === "login"` (its key is whatever `actionLabel(other)` resolves to: confirm it, do not assume). Mark the two elements exactly as the login button is marked so the pre-hydration script fills them, and so React's hydration does not warn or flip them back to English. Mind the loading state at :963 (`auth.resetSending` stays on plain `t`).

## Owned files
app/auth/page.tsx, lib/i18n/first-paint-script.ts, lib/auth-prepaint.ts (only if the login remap lives there), tests/auth-first-paint.test.ts

## Reproduce before / measure after
Local production build, fake Supabase, CDP holding the dictionary chunk back 5 s on /auth?mode=login&lang=ko (and si, es): sample the text of the forgot-password control and the second button every 250 ms. Before: English for the whole hold. After: the locale's words from the first sample, no flash of English at hydration, no hydration warning in the console, CLS not worse than main. /auth?mode=signup unchanged in all ten languages. English visit byte-identical HTML apart from markers.

## Tests that must fail on main
tests/auth-first-paint.test.ts: both keys are in the table for all nine non-English locales and the page source marks both elements. Mutant: remove a key from the list.

## Do not change
The /auth first-chunk budget (the `STYDRA_GATE=1` build test must pass; report the chunk's size before and after), tests/auth-streaming-headroom, any dictionary string, the signup form's first paint, Google button and webview hint behaviour.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
