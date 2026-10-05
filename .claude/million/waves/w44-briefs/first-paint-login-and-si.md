# first-paint-login-and-si — /auth login visit shows its form before React; Sinhala home hero stops jumping

Two changes in lib/i18n/first-paint-script.ts, as TWO commits (A first) so the integrator can take A alone.

## A. Sinhala hero jumps 83 px (S, reproduced by the auditor)
- lib/i18n/first-paint-script.ts:163-167 `FONT_WAIT.si = var(--font-geist-sans), "Sinhala Sangam MN", ...`: while
  `<html data-fp-font>` is set, Sinhala is drawn in the raw system face. The stack that follows (app/globals.css
  :289-294) is Noto or "Stydra Sinhala Fallback", a local() alias of Sinhala Sangam MN with size-adjust 140-145%.
  So the h1 re-wraps when the attribute is lifted.
- Measured (throttled 560 ms / 1.44 Mbps, cache off): `/?lang=si` 360x740 CLS 0.129 in three runs, one shift at ~4.1 s,
  hero CTA row y 378 -> 461, h1 125 px -> 208 px. 375x667 0.135 or 0. /auth and /try si measured 0. Apple fonts only;
  Android unmeasured.
- Fix: put the alias first in the waiting stack: `var(--font-geist-sans), "Stydra Sinhala Fallback", "Sinhala Sangam MN", ...`
  (use SINHALA_FALLBACK_FAMILY from lib/i18n/sinhala-fonts.ts if exported). It is a local() face: no request added.
  Check `.font-display` under the attribute still behaves (shareFirstPaintStyle shares FONT_WAIT).
- After: CLS < 0.01 at 360x740 and 375x667, five runs each; h1 height equal at 3 s and 12 s; the Noto Sans Sinhala file
  still requested only after `load`; /auth?mode=signup&lang=si, /try?lang=si and a /share page in si stay at their main values.
- Test (tests/auth-first-paint.test.ts): the si waiting stack names the fallback family before the raw family.

## B. /auth login visit shows only "Loading…" until hydration (M)
- lib/auth-prepaint.ts:17-22, PREPAINT_CSS :59-66: the static form is display:none unless
  `html[data-auth=out][data-auth-early=signup]`; prepaintScript (:101-103) sets data-auth-early only for mode=signup.
  authIntent() defaults to login, so bare /auth and every /auth?redirect=... shows "Loading…" (app/auth/page.tsx ~:751)
  for the whole JS download (w25 measured 9.7 s on Slow 4G for the signup visit before it was prerendered).
  app/auth/page.tsx ~:705 replays a queued early submit only for intent === "signup".
- Constraint: tests/auth-streaming-headroom.test.ts holds the page's Suspense boundary under 12,800 bytes. Keep that
  boundary byte-identical. app/auth/layout.tsx:36-41 already sends the first-paint script and style in their OWN
  boundary after the page: add everything there.
- Fix, in the layout-boundary script: a login remap {auth.createAccount→auth.welcomeBack, auth.signupSubtitle→
  auth.subtitle, auth.signup→auth.login}; carry those keys in every row INCLUDING an English row used only for the
  remap (the script returns early for English today, ~:232); for mode !== "signup" run the same "address carries no
  sign-in" test as prepaintScript (no ?code, no #access_token, no error_description), swap the words via put() so
  settle() still works, THEN set data-auth-early="login". In authFirstPaintStyle add
  `html[data-auth=out][data-auth-early=login] [data-auth-prepaint=form]{display:block}`, the matching wait{display:none},
  and hide the haveAccount paragraph for login (give it a data attribute in app/auth/page.tsx). The form appears only
  after its words are right: never a frame of "Create your account". In app/auth/page.tsx replay a queued early
  submit for login too, as a LOGIN. The second ghost "Sign up" button may arrive at hydration: measure that shift and report it.
- After (Slow 4G, en and si): time to a visible #email on /auth and /auth?redirect=/dashboard before vs after; first
  visible heading is "Welcome back"; /auth?code=x and a browser holding a token still show "Loading…"; a press on
  submit before hydration signs IN (intercept the auth POST on the fake: grant_type=password, never /signup);
  the headroom test's page-boundary byte count equals main's.
- If B cannot be made safe (any frame of the signup words, or any early press that signs up), ship A alone and say why.

## Owned files
lib/i18n/first-paint-script.ts, app/auth/page.tsx, app/auth/layout.tsx, tests/auth-first-paint.test.ts,
tests/auth-prepaint.test.ts, tests/auth-streaming-headroom.test.ts
(lib/auth-prepaint.ts: read only. tests/landing-first-paint.test.ts belongs to landing-nav-overflow.
app/invite/[token]/layout.tsx belongs to invite-title-font.)

## Tests that must fail on main
A: the stack-order pin. B: the login remap exists for all ten locales; data-auth-early=login is set only after the
swap; the sign-in-carried test guards it; the early-submit replay covers login. Mutants: drop the sign-in-carried
test; set the attribute before the swap; replay login as signup.

## Do not change
The signup visit's first paint and bytes; the hi stack; any dictionary text.

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
