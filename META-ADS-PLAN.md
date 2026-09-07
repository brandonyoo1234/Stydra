# Meta-ads readiness — the execution plan

**Written 2026-08-25.** This is the spec for making stydra.xyz convert and measure
Meta (Facebook/Instagram) ad traffic. It was produced by a 12-agent pass over this
repo — six recon readers, three rival planners, a judge, and two adversarial
critics — and every file:line reference below was verified against the tree at the
time of writing. Line numbers may drift as tasks land; the mechanism named next to
each number is the real reference.

A note on notation: files that do not exist yet are written in **bold** rather
than backticks, because `tests/docs.test.ts` verifies every backticked path in
root markdown against the tree. When a task creates one of these files, later
edits to this document may promote it to a real reference.

## Why this exists (the "before spending a dollar" facts)

The owner will run the ads. This plan's job is the site. Four facts drive it:

1. **There is no tracking of any kind on stydra.xyz.** No pixel, no analytics,
   nothing. Meta can only optimize on events a pixel/CAPI reports, retargeting
   audiences only accrue while a pixel is live, and iOS attribution needs the
   Conversions API. Until measurement ships, every ad dollar buys the cheapest
   clickers, not buyers — so measurement ships first.
2. **The demo caps would refuse the exact traffic being bought.** The /try demo
   is capped at one per IP, lifetime (`lib/anon-quota.ts`), and mobile carriers
   put thousands of phones behind one CGNAT IP — Meta traffic IS mobile. The
   200/day global ceiling is hardcoded and fails closed; one good ad day trips
   it and every later paid click sees "temporarily unavailable" while ads keep
   billing.
3. **The monetization moment is undecided.** ~100 users, zero paying, no trial
   (the owner removed it; trial copy was purged and `tests/trial-length.test.ts`
   enforces its absence — never reintroduce trial language anywhere, including
   ad copy, where no test can protect you).
4. **Nobody knows the real funnel rates.** So the first spend is a $10–20/day
   traffic test to /try that exists to produce data, not ROAS — and nothing
   downstream (wall timing, pricing surface, activation work) gets decided
   before that readout.

Event taxonomy, fixed across all tasks:
**ViewContent** (/try view) → **Lead** (demo pack generated — the ad-set
optimization event; purchases can never reach Meta's ~50 events/adset/week
learning threshold at this scale) → **CompleteRegistration** (signup completed)
→ **InitiateCheckout** (upgrade click) → **Purchase** (Lemon Squeezy webhook,
server-side only). Plus first-party-only events: page_view, upgrade_shown,
demo_refused, claim_lost, first_pack.

## Non-negotiables (violating any of these is a failed task)

- **The four gates, in AGENTS.md order** (build before test), on every task.
  ESLint's baseline is silence.
- **Env-gated inert.** With no new env vars set, production behavior is
  byte-identical to today. This is the repo's established pattern
  (`RESEND_API_KEY` in `REMINDERS-SETUP.md`, `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED`
  in `app/auth/page.tsx`) and it is what makes every task below finishable
  without the owner.
- **/try stays fail-closed.** `lib/anon-quota.ts` fails closed on purpose — a
  public unmetered AI endpoint is a billing incident. No new branch may weaken
  it. The first-party event log is the opposite — fail-soft, logging must never
  break the product — and the distinction gets documented where both live.
- **Ten-locale parity.** Every new UI sentence costs ten dictionary entries
  (`lib/i18n/dictionaries/en.ts` is source of truth). AND: `tests/docs.test.ts`
  recomputes `en.ts`'s leaf count at run time and pins it to the "keys present
  in each" sentence in `HANDOFF-CONVERSION.md` — **any task that adds dictionary
  keys must update that sentence in the same change** or `npm test` fails. The
  number is deliberately not quoted here: it moved three times during the boss
  loop, and a second copy of it is a second thing to go stale. Read it off the
  failing assertion, which prints the count it wants.
- **New db migrations** must be registered in `HANDOFF-CONVERSION.md` the way
  `tests/docs.test.ts` enforces: the "waiting on you" table rows are numbered
  1..N with a matching `## N.` section each. R2 (first migration to land) owns
  restructuring that table; R6/R7 add rows to the structure R2 established.
- **Profiles are written only via `saveProfile`/`saveProfileIfNewer`**
  (`lib/profile.ts`) — a bare write races the webhook and the duplicate row
  reads back as an unsubscribed account.
- **New server error codes** go through `CODE_KEYS` in `lib/api-response.ts`
  and the SENT_VARS table in `tests/i18n.test.ts`.
- **No trial copy, ever.** No fake testimonials, no invented numbers; every
  stated price/quota comes from `lib/plan.ts` (pinned by
  `tests/price-truth.test.ts`, `tests/plan-quota.test.ts`,
  `tests/stated-limit.test.ts`).
- **Pack privacy.** `next.config.ts` sets Referrer-Policy specifically to keep
  pack ids from third parties. The pixel must never see a /pack/* URL — see R3.
- **This Next.js differs from training data.** Read the relevant guide in
  `node_modules/next/dist/docs/` before writing code.

## The backlog, in execution order

Every task except R15 is **AUTONOMOUS**: finishable end-to-end by a Claude
session with zero owner input, because it is env-gated or gracefully degrading.
R15 is the owner's. Impact/effort tags are from the judged merge.

### R1 — Env-tunable global demo cap `critical / hours`

Replace the literal `GLOBAL_PER_DAY = 200` (`lib/anon-quota.ts:41`) with a
value parsed from `ANON_TRY_GLOBAL_PER_DAY`. Export a **pure parser** —
`globalPerDay(raw: string | undefined): number` — with the const defined as
`globalPerDay(process.env.ANON_TRY_GLOBAL_PER_DAY)`, because
`tests/anon-quota.test.ts` imports the const at module level and cannot vary
env per test; the parser gets the test matrix (valid / absent / garbage).
Garbage falls back to 200, **never Infinity** — the fail-closed billing
protection survives. Refusal copy names no number, so zero dictionary work.
Do NOT touch `ANON_PACKS_PER_IP = 1` (singular grammar in ten locales;
`claimAnonPack` assumes one row). Leave a budget-math comment (demo cost ×
cap = worst-case daily AI spend). Acceptance: parser matrix tested,
fail-closed branches untouched, var unset ⇒ behavior byte-identical.

### R2 — First-party funnel log + /api/events ingest + CAPI relay `critical / days`

The plan's backbone: one first-party event pipe the owner can query directly,
doubling as the server-side transport to Meta.

- **db/funnel-events.sql** (new, idempotent, modeled on `db/anon-try.sql`: RLS
  on with no policies, service-role only, no FK to auth.users). Columns: event
  (closed union: page_view, view_content, lead, complete_registration,
  initiate_checkout, purchase, upgrade_shown, demo_refused, claim_lost,
  first_pack), event_id uuid, anon_id, user_id, path, locale, utm_source /
  utm_medium / utm_campaign / utm_content / utm_term, fbclid, webview boolean,
  refusal_code, created_at. Indexes on (event, created_at) and (anon_id).
  Register it in `HANDOFF-CONVERSION.md` per the docs-test contract (R2 owns
  the table surgery — see non-negotiables).
- **app/api/events/route.ts** (new): service-role insert; hard body-size cap;
  closed event-name allowlist; per-anon_id velocity cap plus a cheap global
  daily ceiling (bots must not grow the table unboundedly); storage failures
  drop silently — fail-soft by design, unlike /api/try; document the contrast.
- **CAPI relay** (in a new **lib/capi.ts**): when `META_CAPI_ACCESS_TOKEN` +
  `NEXT_PUBLIC_META_PIXEL_ID` are set, forward the **enumerated allowlist —
  Lead, CompleteRegistration, InitiateCheckout** (ViewContent stays
  pixel-only to save volume; Purchase comes from the webhook in R5) — to
  graph.facebook.com with the same event_id the pixel used. **Match-quality
  spec (non-negotiable, this is what Meta learns from):** user_data carries
  client_ip_address + client_user_agent (from the incoming beacon request),
  `_fbp`/`_fbc` cookie values (sent in the beacon body by lib/funnel.ts),
  fbc synthesized as `fb.1.<timestamp>.<fbclid>` when the cookie is absent
  but fbclid is known, and sha256(normalized email) + external_id (Supabase
  user id) on authenticated events — CompleteRegistration especially.
  Support `META_TEST_EVENT_CODE`. Dry-run no-op without keys.
- **lib/funnel.ts** (new, client): persistent anon_id (localStorage + cookie),
  UUID event_id per event, `navigator.sendBeacon`, webview flag (IG/FB UA
  tokens) on every event so webview-vs-browser conversion is separable.
  Do NOT touch api_usage (closed union, billing semantics).
- Ship 4 copy-paste Supabase SQL rate queries in the runbook (R14): landing →
  demo, demo → signup, signup → checkout, checkout → paid, by utm_campaign and
  webview flag.
- Integration acceptance across R2/R3/R4: one shared UUID travels
  fbq → /api/events → funnel_events row under the stub PostgREST.

### R3 — Env-gated Meta Pixel loader `critical / day` (deps: R2)

Fifth pre-hydration head script in `app/layout.tsx`, logic in a new
**lib/pixel-boot.ts** per the `lib/theme-boot.ts` / `lib/install-boot.ts`
convention; async, never on the landing route's critical path; gated on
`NEXT_PUBLIC_META_PIXEL_ID` — unset means zero bytes shipped and a
byte-identical built head. **Must call `fbq('set', 'autoConfig', false,
PIXEL_ID)` before `fbq('init')`** — without it, Meta's automatic events
(SubscribedButtonClick, microdata scraping) report full URLs after a client-side
navigation to /pack/*, leaking pack ids no matter how the manual calls are
scoped; the boot-script test asserts autoConfig-off is present. Export
`track(event, params, eventId)` that calls fbq with the eventID option and
mirrors to /api/events — later tasks call this, never window.fbq. Scope: fire
only on funnel pages (/, /try, /auth, /onboarding, /claim, upgrade surfaces),
never on /pack/* or share routes. Advanced Matching (em: sha256(email),
external_id) when signed in.

### R4 — Wire the taxonomy `critical / day` (deps: R2, R3)

Verified hook points:

- **page_view** on / and /try via lib/funnel.ts (first-party only — without
  it the landing→demo query's denominator is permanently zero).
- **ViewContent** on /try mount.
- **Lead** at the stranger-stash / stream-completed guard
  (`app/try/page.tsx:450` area — fires exactly once per completed pack; never
  wrap the /api/try fetch: readApi consumes the failure body and the stream
  parser owns the success body).
- **demo_refused** (first-party only) on the /api/try 429/503 client branch,
  tagged with the refusal code (demo_ip_used vs demo_day_global vs
  demo_unavailable) — this is the CGNAT canary R14/R15 read; without it the
  cap dashboard queries rows nothing inserts.
- **CompleteRegistration** immediately after the successful saveProfile
  username write (`app/onboarding/page.tsx:170` area) — the one point that
  fires exactly once per account across email-confirm, instant-email, and
  Google OAuth paths. Its CAPI relay carries the metadata-persisted fbclid
  (see R7) synthesized into fbc, plus hashed em/external_id — otherwise the
  email-confirm browser switch orphans Meta-side attribution.
- **InitiateCheckout** in BOTH `components/CheckoutLink.tsx` branches — beside
  markUpgradeStarted() in the click-resolve path AND an onClick added to the
  NewTabLink path; one component covers all ten checkout entries. Value from
  `lib/plan.ts` PRICE_USD, never a hardcoded price.
- **upgrade_shown** (first-party only) on `components/UpgradePrompt.tsx` /
  `components/UpgradeWall.tsx` mounts and `components/UpgradeNudge.tsx`
  render/dismiss — the denominators for wall→checkout conversion.

Hard rules: never emit purchase-intent events on rate_burst/rate_month 429s
(fair-use refusals deliberately never sell); keep instrumentation OUT of the
notes-page guard if-blocks that `tests/quota-refusal-offers-the-upgrade.test.ts`
compiles from source text. **Acceptance is code-level only** (stubbed
fbq/fetch asserts one shared UUID per event; four gates) — Events Manager
verification is the owner's runbook QA step, not this task's.

### R5 — CAPI Purchase from the webhook + checkout round-trip `critical / days` (deps: R2)

Hook point: `app/api/webhooks/lemonsqueezy/route.ts` right after the profile
write succeeds (~line 199), only when `decision.kind === 'set' && !skipped &&
event === 'subscription_created'` — never subscription_updated, which fires on
every monthly renewal and would inflate Purchase 12×/yr/subscriber. Document
the accepted gap: a Pro→Max upgrade arrives as a plan-change event and sends
no value signal (optionally fire on a plan-raise with the price delta —
renewals never trigger that transition). Identity: external_id = userId; em =
sha256 of the **raw** `payload.data.attributes.user_email` — never the
forLog()-wrapped buyerEmail variable (recon-flagged corruption trap).
value/currency from PRICE_USD[newPlan] — a second price table is untested
drift. event_id = deterministic hash of subscription id + event_name so Lemon
Squeezy delivery retries dedupe at Meta. **Fire-and-forget with .catch(log):
a throwing CAPI call must never turn the webhook's 200 into a 500** (LS would
retry an applied event). Also insert a purchase row into funnel_events.
Round-trip: extend `lib/checkout.ts` checkoutUrl with
checkout[custom][fbp]/[fbc]; CheckoutLink reads `_fbp`/`_fbc` cookies at click
time; the webhook parses them back from meta.custom_data into user_data.
(The InitiateCheckout event_id is consumed by R2's IC relay — if the relay
allowlist ever drops IC, delete the param too; nothing else reads it.)
Tests: extend `tests/webhook-replay.test.ts` (CAPI fires exactly once on
created; never on updated/replay/skipped/unmatched; throwing stub leaves 200)
and `tests/checkout.test.ts` (keep the checkout[custom][user_id] invariant; a
no-cookie URL is byte-identical to today's).

### R6 — Cookie-first demo cap; IP demoted to velocity signal `critical / days` (deps: R1)

The CGNAT fix — the single biggest conversion killer for paid mobile traffic.

- **db/anon-try-cookie.sql** (new, idempotent): nullable anon_id text +
  (anon_id, created_at) index on the anon_try table; register in
  `HANDOFF-CONVERSION.md` (structure per R2).
- Route mints/reads an HttpOnly HMAC-signed cookie (`ANON_COOKIE_SECRET`) at
  the current hashIp call site in `app/api/try/route.ts`. **Unset secret ⇒
  skip cookie minting entirely and run today's IP-only behavior byte-for-byte**
  (same inert-until-env pattern as RESEND_API_KEY) — this branch goes in the
  `tests/anon-quota.test.ts` matrix; it is what keeps the task autonomous and
  what stops the merge day from being a 503 outage. **Invalid-signature cookie
  ⇒ treated as absent (mint fresh)**, not 503 — otherwise rotating the secret
  is a permanent funnel outage for returning visitors; rotation re-opens at
  most one demo per visitor, bounded by the velocity cap. 503 is reserved for
  genuinely uncounted state (DB unreachable).
- Lifetime count keys on anon_id. `claimAnonPack` lookup: **anon_id match
  first, fall back to the current ip_hash match** when no anon_id row or no
  cookie — an HttpOnly cookie set in Instagram's webview does not exist in
  Safari on the same phone, and R8 actively steers users through exactly that
  webview→browser hop; both lookups stay under the existing
  `.is('claimed_by', null)` race guard.
- ip_hash stays as a velocity ceiling: **default 25 demos/IP/hour**, env var
  `ANON_TRY_IP_PER_HOUR` (named in the owner checklist with the budget math) —
  a CGNAT egress serving a burst of real ad clicks must clear it.
- Refusal logging: the /api/try refusal path also logs a hash of the
  cap-cookie id to funnel_events so the cap stream and the page-view stream
  share a join key (the funnel anon_id and the cap cookie are different
  identities by design — HttpOnly vs JS-readable — document the split).
- Graceful degradation pre-migration: on 42703/PGRST204 fall back to today's
  IP-only behavior, so the code deploys inert before the owner pastes the SQL.
- Untouched: fail-closed on every new branch, claim-before-model-call
  ordering, refund-only-when-nothing-spent, ANON_PACKS_PER_IP = 1 semantics.
- Acceptance: two simulated visitors behind one IP each get their one pack;
  the same cookie never gets two; full suite green.

### R7 — UTM/fbclid attribution to the profile row `critical / days`

A new **lib/attribution.ts**: first-touch capture of utm_* + fbclid + landing
path into localStorage (never overwrite first-touch). **Pin with a test that
utm/fbclid survive the ?lang= stripper** (urlWithoutLangParam in
`lib/i18n/config.ts`) — a stripped fbclid silently breaks attribution for
every locale-targeted ad. At email signUp (`app/auth/page.tsx` ~line 245):
pass attribution as options.data (Supabase **user metadata** — the one store
that crosses the email-confirm browser switch with the account). Google OAuth
(same-browser): localStorage at onboarding, metadata as fallback. Merge
attribution into the SAME saveProfile call that writes the username in
`app/onboarding/page.tsx` — never a second write. New
**db/profile-attribution.sql** (nullable columns), registered in
`HANDOFF-CONVERSION.md`; degrade on missing columns (42703/PGRST204) like
`lib/profile.ts` does. Feed the metadata-carried fbclid into the
CompleteRegistration CAPI relay (R4). Payoff query: plan + signup_utm_campaign
from profiles answers "which campaign produced revenue" directly.

### R8 — Webview survival `high / day`

New **lib/webview.ts**: isInAppBrowser() UA sniff (Instagram / FBAN / FBAV /
FB_IAB tokens, conservative — false on ambiguity; test table includes
samsungbrowser negatives). Uses: (1) `app/auth/page.tsx` — in a webview,
suppress the Google button (Google throws disallowed_useragent in webviews —
the button errors on click for exactly the audience being bought) and steer to
email; (2) dismissible banner on /try and /auth: "for the smoothest signup,
open in your browser" with a copy-link button + visible fallback — honest
framing, iOS has no reliable programmatic escape from IG's webview; (3) audit
that the check-your-email message never promises the pack will be waiting when
the stash write did not verify (`tests/pack-carried.test.ts` pins this). Cost:
~3–4 keys × 10 locales, **plus the key-count sentence in `HANDOFF-CONVERSION.md`**,
which `tests/docs.test.ts` recomputes and will fail on if it is left behind. Acceptance: spoofed IG UA shows no Google button
and the localized banner; auth-path suites green.

### R9 — Checkout friction pass `high / hours` (deps: R8)

(1) `components/UpgradeNudge.tsx` and `components/UpgradePrompt.tsx` pass
userId but not email — thread the email prop so the Lemon Squeezy form arrives
prefilled at exactly the quota-refusal moment (signed-in-home, settings,
profile already do). (2) Using lib/webview.ts, CheckoutLink navigates same-tab
in webviews instead of NewTabLink — markUpgradeStarted()/`lib/plan-refresh.ts`
already handles the same-tab return poll; verify markUpgradeStarted fires on
the NewTabLink path too. Do NOT introduce the lemon.js overlay — the redirect
flow is more robust in webviews and keeps the single choke point. The
post-purchase return landing is the owner's Lemon Squeezy setting (checklist
item), and the runbook's QA includes one test-mode purchase attempted
**inside the IG webview end-to-end including the return**. Acceptance: all ten
checkout entries produce an LS URL with user_id + email when a session exists;
`tests/checkout.test.ts` extended.

### R12 — Carry-lost rescue + first_pack `high / day` (deps: R4) — **lands before launch**

`app/claim/page.tsx` routes empty-handed claims to /upload?carry=lost; add the
same localized one-click demo-pack offer that onboarding step 2 has (reuse the
existing builder in `app/onboarding/page.tsx` — insert into packs, open the
pack), so an ad-click user who lost their /try pack to the webview/email
detour reaches a real pack in one tap. Extend `tests/claim-empty-handed.test.ts`
(it pins the routing — extend, don't fight). Instrument **first_pack**
(first-party) wherever a first pack lands: onboarding demo insert, /claim
success, first /api/generate success — fire on insert success, not on auth
events. Instrument **claim_lost** on the carry-lost arrival. Verify
fbclid/utm survive signupDestination/landingFor (`lib/safe-path.ts`).

### R13 — /try message-match audit `medium / day` — **lands before launch**

Scalpel, not redesign: audit /try's first viewport as a cold 3-second ad
click — (1) "paste notes → flashcards, free, no signup" stated plainly;
(2) the singular one-pack framing visible (so the cap refusal never reads as
bait-and-switch); (3) the onward signup path. Fix only what the audit finds.
Every new sentence costs ten dictionary entries + the key-count line; no
numbers a constant owns; keep prices off /try's cold view — the demo sells,
pricing comes later. Bump the hand-set updated dates in `lib/public-pages.ts`
if copy changes. Output includes the ad→page matching rule for the owner: each
ad's hook line should be semantically the first line the lander shows, per
locale.

### R10 — Monetization-moment decision memo `high / hours`

**MONETIZATION-DECISION.md** (root; sweep-safe: every named path must exist,
no frozen counts). Options, each with mechanism, expected effect, ten-locale
copy cost, and which R2 funnel query evaluates it: (A) status quo — hard quota
wall sells at felt scarcity, now instrumented; (B) earlier soft ask — nudge at
2 packs instead of 3 (env-wired by R16); (C) post-demo/claim-success
interstitial showing what Pro unlocks (~10 keys); (D) Lemon Squeezy
launch-discount code — zero repo copy if kept to ad creative + checkout;
conflicts with price-truth pinning if ever stated in-app; (E) annual variants
(bigger LTV/click; variant names must keep the 'pro'/'max' substring the
webhook maps on — see `lib/subscription.ts`); (F) free-quota tightening
(3→2 packs) — high-risk pre-PMF, quota numbers test-pinned in ten locales.
Restate: NO trial framing anywhere including ads. Document the Supabase
email-confirmation tradeoff (OFF = instant session in the webview, pack claims
immediately, attribution survives; cost: unverified emails; recommendation:
OFF during paid acquisition). Note that options B/C/F move the en.ts leaf
count → the key-count line updates with them. Recommended default: A + B + D.
The decision line is the owner's.

### R11 — GDPR posture doc + privacy disclosure `medium / hours` (deps: R3)

Reduced scope (the critics cut the inert banner build as theater at 100
users): document the two postures and ship only the disclosure. **Option A
(recommended launch posture): geo-limit campaigns to non-EU markets**
(LK/IN/BR/LatAm/US — aligns with the cheap-CPM locale strategy). State
plainly what Option A does NOT cover: stydra.xyz stays public with es/fr/de
locales, so organic EU visitors would still get the pixel and — worse —
Advanced Matching sends sha256(email) of signed-in users with no consent
mechanism; either gate fbq init on an EU-indicating heuristic
(timezone/Accept-Language) with default-deny, or the owner accepts that
exposure with eyes open — the doc forces that choice explicitly. Option B
(full consent banner) is specced but NOT built until the owner chooses EU
spend. Ship now: the pixel disclosure paragraph on the privacy page
(`app/privacy/page.tsx` — English-only route, no dictionary cost). If any
dictionary keys do get added, update the key-count line.

### R14 — The Meta ads runbook `high / hours` (deps: R1–R7)

**META-ADS-RUNBOOK.md** (root, owner-facing, sweep-safe). Contents:

1. **Pre-flight:** env vars + REDEPLOY (NEXT_PUBLIC_ vars are build-time
   inlined; do NOT mark them "Sensitive" — that toggle broke the Google-auth
   rollout), SQL pasted, then with META_TEST_EVENT_CODE open /try in a normal
   browser AND the IG in-app browser; watch ViewContent/Lead/
   CompleteRegistration/InitiateCheckout arrive in Events Manager Test Events
   with **"Deduplicated" checked on Lead/CR/IC pixel+CAPI pairs only —
   Purchase is CAPI-only ("Server" connection) and will never show a dedup
   badge; that is correct, not a failure.** One LS test-mode purchase:
   exactly one Purchase, right value/currency. One more test purchase
   attempted inside the IG webview end-to-end including the return landing.
   **Event Match Quality target: > 5.0** on Lead/CR in Events Manager.
   Delete META_TEST_EVENT_CODE after QA.
2. **Campaign shape:** 1 campaign, 1–2 ad sets, **optimization event = Lead**
   (the only event that can plausibly reach ~50/week), Purchase as value
   signal only. Destination:
   stydra.xyz/try?lang=CODE&utm_source=meta&utm_campaign={{campaign.name}}&utm_content={{ad.name}}.
   The full ten-code ?lang= matrix with geo pairings (si→LK, hi→IN, pt→BR, …)
   and the rule "ad language = lang param = ad-set geo, always"; never point
   locale ads at the English-only routes (`lib/i18n/config.ts`). CPL math per
   geo: $10–20/day is $70–140/week, so Lead must cost ≤ ~$1.5–2.8 to exit
   learning — plausible in LK/IN, not guaranteed; **"Learning limited" is
   acceptable for this test — do not restructure ad sets mid-flight** (that
   resets learning and corrupts the data).
3. **Day one:** create the three website custom audiences (/try visitors,
   Lead-no-CR, CR-no-Purchase) — they populate from pixel data from that
   moment; a retargeting ad set becomes worth running once the seed clears
   ~1k. Snapshot a week of **pre-spend organic baseline** funnel rates first
   so ad-traffic quality is separable from site behavior.
4. **The test:** $10–20/day, 7–14 days — the point is DATA, not ROAS.
   **Freeze rule: no funnel-surface code changes between launch and readout**
   (R12/R13 land before launch for exactly this reason).
5. **Watch daily:** cost per Lead; the demo_refused rows by refusal code —
   the CGNAT canary is the **velocity-ceiling refusal count** (post-R6,
   lifetime-IP refusals are near-zero by design); a one-line SQL check for
   the global cap tripping (a tripped cap silently burns the rest of the
   day's budget — raise ANON_TRY_GLOBAL_PER_DAY from budget math whenever
   daily spend changes; keep it finite, it is the AI-billing circuit
   breaker). Note: funnel_events grows unboundedly — a periodic one-line
   delete of old rows (the repo already has the vercel.json cron +
   CRON_SECRET pattern if it ever needs automating).
6. **Readout + go/no-go:** the four SQL rate queries split by webview flag
   and locale, calibrated against Events Manager. Gates: demo completion
   rate, demo→signup, any purchase. Decision rule: if /try ViewContent→Lead
   < ~15% after 5+ days with CTR ≥ 1%, the next test is a 50/50 destination
   split of / vs /try — not more /try copy surgery. The biggest measured
   drop-off names the next sprint: activation (R12-class), wall timing
   (R16 flip), or pricing surface.
7. **Pixel-live-early rule:** everything deploys days BEFORE launch —
   retargeting audiences only accrue while the pixel is live.

### R16 — Pre-wall upgrade timing, env-wired `medium / day` (deps: R10; flip waits on R15)

The threshold is ALREADY a prop (`components/UpgradeNudge.tsx` takes
threshold = 3; `lib/upgrade-nudge.ts` takes it as an argument) — the work is
wiring a `NEXT_PUBLIC_UPGRADE_NUDGE_AT` override into the call sites, default
3, today's behavior unchanged until the owner flips it (**a flip requires a
redeploy** — build-time inlined; say so in the checklist and memo). Plus:
when remaining === 1 on free, a low-key "last free pack" upgrade line under
the already-drawn quota meter (`tests/quota-visible.test.ts` derives the
screen list), routed through CheckoutLink, behind the same env default-off;
one dictionary key × 10 locales + the key-count line. Keep instrumentation
out of the notes-page guard if-blocks. `tests/nudge-stands-down.test.ts`
already pins stand-down. Acceptance: env unset ⇒ zero behavior change.

### R15 — The $10–20/day traffic test `critical / days` — **OWNER**

Owner-run per the runbook. Success criteria after 7–14 days: stable cost per
Lead; Lead→CompleteRegistration (the webview-survival number — if it craters,
the email-confirmation-OFF decision and deeper carry work are next);
CompleteRegistration→InitiateCheckout (feeds the R10 decision); any
directional Purchase signal; demo-cap refusal counts under real traffic. The
test doubles as retargeting-audience seeding. No purchase-optimized
campaigns, no scaling, no polish verdicts until this data exists.

## Deliberately NOT in this plan (judged and dropped)

- Landing-page performance work — ads land on /try, which doesn't import
  motion/react and is already lean; revisit only if brand/retargeting
  campaigns ever point at /.
- Pricing-surface persuasion rework — ten-locale copy surgery on test-pinned
  sentences before funnel data exists is polish aimed at an unknown leak.
- Post-purchase retention UX — zero paying users; theater. The one real
  retention item needs no code: RESEND_API_KEY flips the already-built
  reminder emails live.
- Client-side purchase event — the webhook is ground truth; a browser twin
  adds reconciliation confusion, not signal.
- Server-side demo-pack carry — mostly obsoleted if the owner turns email
  confirmation OFF; the residue is covered by R12.
- The consent banner build — specced in R11, built only if EU spend is chosen.

## The owner checklist (nothing here blocks the code work)

1. **Meta side:** create Business Manager + ad account + Pixel/Dataset
   (Events Manager → Connect data → Web); copy the Pixel ID; generate a
   Conversions API access token (dataset Settings); note the Test Events
   code; verify the stydra.xyz domain (Brand Safety → Domains).
2. **Vercel env, then REDEPLOY** (NEXT_PUBLIC_ vars are inlined at build; do
   not mark them "Sensitive"): NEXT_PUBLIC_META_PIXEL_ID,
   META_CAPI_ACCESS_TOKEN, META_TEST_EVENT_CODE (temporary),
   ANON_TRY_GLOBAL_PER_DAY (start ~500; raise with budget),
   ANON_TRY_IP_PER_HOUR (default 25 is sane), ANON_COOKIE_SECRET (long
   random string), and later NEXT_PUBLIC_UPGRADE_NUDGE_AT per the R10/R15
   decision.
3. **Supabase SQL editor, in order:** the three new migrations (funnel
   events, anon-try cookie column, profile attribution) — each idempotent,
   each listed in `HANDOFF-CONVERSION.md`; the code runs inert until they
   exist.
4. **Supabase Auth → Email → "Confirm email": decide.** OFF is the single
   highest-leverage webview fix (instant session, immediate pack claim,
   attribution survives). Recommendation: OFF during paid acquisition.
5. **Lemon Squeezy:** set/verify the post-purchase redirect back to
   stydra.xyz (the buyer must not be stranded on lemonsqueezy.com inside
   Instagram). If choosing the discount option: create the code. If annual:
   variant names must contain "pro"/"max".
6. **Read MONETIZATION-DECISION.md and decide** (recommended: A + B + D).
   Never trial language anywhere — including ad copy.
7. **GDPR posture:** geo-limit to non-EU (zero code) or ask for the consent
   banner build before EU spend.
8. **Run the runbook QA pass before spending a dollar** — real phone, IG
   app + normal browser, Test Events, one test purchase (+ one in-webview),
   EMQ > 5.0, then delete the test code.
9. **Deploy days BEFORE launch** (audiences accrue from pixel-live date),
   create the three custom audiences on day one.
10. **Launch the $10–20/day test** to /try per the runbook: optimize on
    Lead, ?lang= + UTM matrix on every ad, 7–14 days, freeze rule in effect.
11. **RESEND_API_KEY** in Vercel flips the built reminder emails from
    dry-run to live — the cheapest retention loop available, zero new code.
12. **Readout:** run the four rate queries, compare with Events Manager,
    pick the next sprint from the biggest measured drop.
