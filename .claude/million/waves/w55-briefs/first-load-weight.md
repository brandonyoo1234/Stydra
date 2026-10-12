# first-load-weight — /upgrade, /auth and the nav logo stop shipping code they do not use at first paint

Three changes, one shared test file. Auditor's numbers are from a production build of main
(gzip -9 of the non-nomodule <script src> in .next/server/app/<route>.html): / 243.5 kB,
/try 256.3, /auth 246.2, /upgrade 294.0-294.5.

## A. /upgrade ships supabase-js (about 53 kB gz) + the Buffer polyfill (about 7 kB gz) before paint
Verified: app/upgrade/page.tsx:5 and components/CheckoutLink.tsx:4 both
`import { supabase } from "@/lib/supabase"`. Uses are post-paint: page.tsx:169
`await sharedGetUser(supabase)` and :194 `readProfile(supabase, ...)` in a mount effect;
CheckoutLink.tsx:219 `await supabase.auth.getSession()` in the click handler. lib/supabase-lazy.ts
(loadSupabase) is the house pattern. /upgrade is public (left PROTECTED_ROUTES), cold-landed from
ads, shares and mail: the page where money changes hands.
Fix: drop both static imports; `const supabase = await loadSupabase()` inside the effect (keep the
cancelled guard after the await) and at the top of the click handler. loadSupabase can reject (a
failed chunk): the effect must fall to the same state a failed session read does today, and the
click must still navigate the way it does when getSession fails. CheckoutLink is also on
dashboard/upload/settings/pack/profile where the client is static anyway: behaviour unchanged.

## B. NavLogo is the only next/image user: about 5.2 kB gz on every route for a 26-56 px logo
Verified: components/NavLogo.tsx:3 is the sole `next/image` import in app/, components/, lib/.
public/logo-224.webp and logo1..4-224.webp exist (what the splash draws). The logo is requested
through /_next/image from 80-142 kB PNGs (lib/themes.ts).
Fix: a plain <img> with the same alt, width/height={size}, className,
loading={eager ? "eager" : "lazy"}, decoding="async", src the theme's -224.webp (add a `logo224`
field beside `logo` in lib/themes.ts); the house disable line
`// eslint-disable-next-line @next/next/no-img-element -- <reason>` (precedent
components/InstallPrompt.tsx:289). Update the stale comments (NavLogo, themes.ts:4). If NavLogo
passed `priority`, keep an equivalent (fetchPriority="high" where eager). tests/splash-logo.test.ts
must stay green.

## C. /auth ships the LaTeX cleaner + pack-shape validator (about 9 kB gz) to read one number
Verified: app/auth/page.tsx:43 `import { readStashedPack } from "@/lib/pending-pack"`, used only at
:347 in a mount effect. Chain: pending-pack -> pack-shape -> model-json -> math-plain.
Fix: remove the static import; in the effect
`void import("@/lib/pending-pack").then(({ readStashedPack }) => { if (cancelled) return; ... })`
with a cleanup flag and a catch that leaves the strip absent. Read tests/handoff.test.ts first
(its assertions about what /auth's first chunk may import, near :539 and :590) and update them to
the new contract; do not delete them.

## Owned files
app/upgrade/page.tsx, components/CheckoutLink.tsx, components/NavLogo.tsx, lib/themes.ts,
app/auth/page.tsx, tests/handoff.test.ts, tests/first-load-budget.test.ts (new). Any existing test
that reads these sources for the removed import (grep tests for `next/image`, `readStashedPack`,
`from "@/lib/supabase"` beside upgrade/CheckoutLink): move the pin, list it.

## Tests that must fail on main
tests/first-load-budget.test.ts in the style of tests/auth-streaming-headroom.test.ts (reads the
build; under STYDRA_GATE/CI fails when .next is missing or stale, otherwise t.skip with the
`✖ not run:` line). Source half (always runs, red on main): no file under app/, components/, lib/
imports next/image; app/upgrade/page.tsx and components/CheckoutLink.tsx do not statically import
@/lib/supabase; app/auth/page.tsx does not statically import @/lib/pending-pack; a -224.webp exists
for every theme. Build half: no initial script of /upgrade contains `GoTrueClient`; none of /,
/try, /auth contains `getImgProps`; none of /auth contains a distinctive math-plain literal.
Budgets with headroom over what YOU measure after (about: /upgrade <= 240 kB gz, / <= 240,
/try <= 253, /auth <= 238); state the measured numbers in the handoff.

## Reproduce before / measure after
This item needs builds: NODE_OPTIONS=--max-old-space-size=3072 npm run build (if it dies of memory
wait two minutes, retry; a Google-font fetch failure is a known flake, retry the same source).
Record the four route totals before and after. Mutation: restore each static import in turn,
rebuild once with all three restored if time is short, the test must fail. Local production build
with Supabase faked + kill switch, headless Chrome: /upgrade signed out and signed in (payer line
still arrives), a plan button press still reaches the checkout URL (intercept; never touch Lemon
Squeezy); /auth with a /try stash seeded shows the card count, without one shows nothing; the nav
logo in each of the five themes at 1x and 3x.

## Do not change
next.config.ts (the Buffer alias idea is dropped), the dictionaries, lib/supabase-lazy.ts,
lib/pending-pack.ts, the checkout URLs.
