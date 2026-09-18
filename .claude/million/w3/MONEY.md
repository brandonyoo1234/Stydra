# MONEY — what in the money path is stopping $1M/year

Audit date 2026-09-18. Read-only pass over the pricing, quota, checkout and
upgrade surfaces. Ground truth (99 accounts / 37 pack-makers / 27 active in 30d
/ 59 packs / 0 real sales / 12 accounts ever shown a price) is taken as given
and not re-derived.

Findings are M1…M9, ranked by expected revenue impact. `OWNER` marks anything
needing a Lemon Squeezy dashboard action, an env var or a DB migration.

---

## Executive summary

1. **At 27 active users no change to the money path earns real money.** $1M/yr
   at $7.99 is ~10,400 subscribers; the paywall's job today is to be correct and
   measurable so it converts when volume arrives, not to be optimised against a
   denominator of 12.
2. **M1 (OWNER, highest leverage overall): there is nothing a student without a
   recurring-payment card can buy.** Two checkout URLs exist, both monthly USD
   subscriptions (`lib/checkout.ts:20-23`). A one-time exam pass is the product
   this audience actually buys and it does not exist.
3. **M2 (no owner action, highest leverage without one): every buy button in the
   app quotes $7.99 while the form it opens charges $5.59.** LAUNCH30 is on every
   URL (`lib/checkout.ts:267`) and named on no button.
4. **M3: the app's busiest price surface — the pack-page offer — carries no
   refund line, no "we never see your card", no discount.** Every *other*
   upgrade surface renders `CheckoutTrust`; `ProOffer` does not.
5. **M4: the wall is in the wrong place, but not the way it looks.** The 3/month
   pack quota is reached by 3 of 37 people ever; the 10-vs-25 card cap bites on
   pack 2 for everyone. The paywall is priced on the limit nobody hits.
6. **M5: `upgrade_shown` fires from six surfaces under one name**, so "did the
   paywall work" is unanswerable. `refusal_code` already takes free text on any
   event with zero owner action — this is a pure code fix.
7. **M6: a signed-out reader who presses "Get Pro" is routed to signup and fires
   no `initiate_checkout`** (`app/upgrade/page.tsx:265`) — the highest-intent
   click on the pricing page is invisible in the funnel. Fixing it cleanly needs
   a one-line migration; every workaround corrupts a denominator or lies to Meta.
8. **M7: the refund promise is unreachable where it is made** (landing page
   states it with no address) **and reads amateur where it is reachable**
   (/upgrade shows a personal Gmail behind a clipboard button with English-only
   failure text in all ten locales).
9. **M8: "Cancel any time from your account" is false ~29 days in 30** —
   `managePlanUrl` falls back to Lemon Squeezy's email-lookup form.
10. **M9 (cosmetic): /upgrade has no FAQ** while the landing page does, and the
    deliberate no-testimonials stance is correct and should stay.

**Implement first (no owner action): M2 + M3 together.** They are the same edit
session — put the real first payment on the button and put the trust line under
the pack-page offer — and they are the only two changes that alter what a
student is actually offered without touching a dashboard, an env var or the DB.

---

## M1 — There is no product a student without a recurring card can buy · OWNER

### Evidence

`lib/checkout.ts:20-23` is the complete catalogue of things anyone can buy:

```
const CHECKOUT_BASE: Record<PaidPlan, string> = {
  pro: "https://stydra.lemonsqueezy.com/checkout/buy/863b1269-…",
  max: "https://stydra.lemonsqueezy.com/checkout/buy/45142fc4-…",
};
```

Two monthly subscriptions. `PRICE_USD` (`lib/plan.ts:389`) is `{ free: 0, pro:
7.99, max: 24.99 }` and every locale prints it as a dollar figure — Sinhala
included: `lib/i18n/dictionaries/si.ts:251` is the literal string `"$7.99"` next
to a translated `/ මසකට`. There is no local currency anywhere in the codebase;
Lemon Squeezy is merchant of record and adds VAT/GST at the form
(`app/upgrade/page.tsx:342-349`), which moves the number the buyer is asked for
*up*, never down.

Yearly Pro is fully coded and dark. `PRICE_YEARLY_USD = 59.99` (`lib/plan.ts:407`)
with `yearlyPerMonthUsd()` → 5.00 and `yearlySavingsPercent()` → 37
(`lib/plan.ts:420,424`). It is gated by `YEARLY_AVAILABLE`
(`lib/checkout.ts:62`), false until `NEXT_PUBLIC_CHECKOUT_PRO_YEARLY` holds an
https URL, so `billingChoice` (`app/upgrade/page.tsx:291`) never renders and
nothing anywhere mentions a year.

`TRIAL_DAYS` is all zeros (`lib/plan.ts:496`) and `tests/no-trial.test.ts`
enforces that the first-pack-at-Pro-size rule (`FIRST_PACK_TERMS`,
`lib/plan.ts:130`) is never called a trial.

### The argument from the existing plan structure

The plan tables already say the product is felt per *pack*, not per month:
`PLAN_CARDS` (`lib/plan.ts:78`) is the only quota a normal user ever touches
(see M4), `PLAN_PACK_QUOTA` (`lib/plan.ts:166`) is `{ free: 3 }` and 3 of 37
people have ever reached it, and `PLAN_PODCAST_QUOTA` (`lib/plan.ts:193`) gives
Pro zero of the one feature that distinguishes Max. A student's purchase event
is an exam, not a month. Yearly at $59.99 is *more* commitment than $7.99, not
less — it is the right instrument for an adult professional and the wrong one
for a 19-year-old deciding whether this week's revision is worth a card their
parent owns.

The structure that fits is the one `lib/plan.ts` is already shaped for: a
fixed-length Pro grant. `plan` is a string on the profile row that
`planFromVariant` (`lib/subscription.ts:53-58`) maps by substring — `"max"`
first, then `"pro"` — so a Lemon Squeezy one-time product named
**"Stydra Pro — 30-day exam pass"** maps to `pro` with no code change at all,
and `LS_VARIANT_PRO` gives an id-based fallback for the day somebody renames it.

### Concrete change

**Owner (the part I cannot do):** create one *one-time* (non-subscription)
product in Lemon Squeezy, "Stydra Pro — 30-day exam pass", around **$6.99**, with
`pro` in the variant name. Then set its URL in an env var.

**Code (~30 lines, mine):** a third entry beside `PRO_YEARLY_BASE`
(`lib/checkout.ts:45`) reading `NEXT_PUBLIC_CHECKOUT_PRO_PASS`, an
`EXAM_PASS_AVAILABLE` flag next to `YEARLY_AVAILABLE` (`lib/checkout.ts:62`), a
third `Billing` value, and one extra button in `buy()`
(`app/upgrade/page.tsx:262-277`) and in `ProOffer` (`app/pack/[id]/page.tsx:111`).
A one-time purchase arrives at the webhook as `order_created` rather than a
subscription event, so `lib/subscription.ts` needs an expiry write and the plan
needs to fall back to free when it lapses — that is the only genuinely new logic.

### Honest note on what could go wrong

- A one-time pass that never expires is a $6.99 lifetime Pro. The expiry is the
  whole feature and it lives in code that currently only handles subscription
  webhooks; get it wrong and every buyer is permanently Pro.
- $6.99 once vs $7.99/month cannibalises the subscription for anyone who would
  have bought it. At zero current subscribers that is a free trade; it stops
  being free the moment monthly starts selling.
- It is an owner action first, so it cannot be shipped by an engineer alone.
- This is a hypothesis about purchasing behaviour, not a measured fact. Nothing
  in the data distinguishes "wrong price shape" from "only 12 people ever saw a
  price" (M5), and it will stay undistinguishable until M5 ships.

---

## M2 — Every buy button quotes $7.99; the form charges $5.59 · no owner action

### Evidence

`DISCOUNT_CODE` is `process.env.NEXT_PUBLIC_LS_DISCOUNT_CODE ?? "LAUNCH30"`
(`lib/checkout.ts:267`) with `DISCOUNT_PERCENT = 30` (`lib/checkout.ts:275`), and
`checkoutUrl` (`lib/checkout.ts:325-359`) appends `checkout[discount_code]` to
**every** checkout URL the app builds. `firstPaymentUsd` (`lib/checkout.ts:297`)
already computes 5.59, and `launchPriceLabel` (`lib/launch-price.ts:20`) already
renders it in the translator's own notation ("$5.59", "5,59 $") without a
numeral being typed into any dictionary.

What the buttons say:

| surface | file:line | label |
|---|---|---|
| dashboard nudge | `en.ts:95` | "Upgrade to Pro — $7.99/mo" |
| quota refusal (`UpgradePrompt`) | `en.ts:45` (`common.upgradePro`) | "Upgrade to Pro — $7.99/mo" |
| feature wall (`UpgradeWall`) | `en.ts:1163` (`upgradeWall.upgradePro`) | "Upgrade to Pro — $7.99/mo" |
| pack offer (uncapped) | `en.ts:1574` `pack.offer.cta` | "Get Pro — {price} a month" → $7.99 |
| pack offer (capped) | `en.ts:1574` `pack.offer.capCta` | "Unlock all 25 cards — Pro" (no price at all) |
| /upgrade Pro card | `en.ts:324` `proCta` | "Get Pro" |

$5.59 appears in exactly one place: `upgrade.discountLine`
(`en.ts:1187`), rendered by `CheckoutTrust` (`components/CheckoutTrust.tsx:50-52`)
and by `discountLine()` on /upgrade (`app/upgrade/page.tsx:403-411`) — small,
muted, *below* the button, and (see M3) absent from the pack page entirely. The
file's own comment at `app/upgrade/page.tsx:388-396` states the case correctly
and then the button above it still says the undiscounted number.

So the single most persuasive true sentence this product owns — a 30% lower
first payment, no deadline, no cap — is the one thing the decision surface does
not say. A reader who does press the button sees the price *drop* on the next
screen, which is the same discontinuity as a bait-and-switch run backwards and
is the exact thing `app/upgrade/page.tsx:379-386` says it was trying to avoid.

### Concrete change

Add one key per surface that computes the first payment through
`launchPriceLabel(PRICE_USD.pro, t("landing.pricing.pricePro"))` and falls back
to the existing label when it returns null (no discount configured, or a locale
label with no numeral). Three keys, ten locales, no new numbers typed anywhere:

- `nudge.ctaFirst` → "Get Pro — {first} first month, then {price}"
- `common.upgradeProFirst` → same, for `UpgradePrompt`/`UpgradeWall`
- `pack.offer.capCtaFirst` → "Unlock all 25 cards — {first} first month"

Guard each behind `DISCOUNT_PERCENT > 0` exactly as `CheckoutTrust` already does,
so retiring the code retires the sentence. `tests/price-truth.test.ts` and
`tests/pricing-truth.test.ts` already hold this computation to `PRICE_USD` and
`DISCOUNT_PERCENT`; extend `SENT_VARS`-style coverage to the new keys.

### Honest note on what could go wrong

- "$5.59 first month, then $7.99" is *two* numbers on a button, and two numbers
  is a decision. It may convert worse than one clean number. The safest version
  puts the first payment on the button and the recurring price in the trust line
  directly under it, which is where it already is.
- A discount with no deadline and no cap is a permanent 30% price cut that the
  buyer now sees advertised. Naming it loudly makes retiring it a visible price
  rise later.
- Ten locales means ten chances for a translator to spell a number, which
  `tests/a-number-is-sent-not-spelled.test.ts` exists to catch — route
  everything through `{first}`.
- Zero measured effect is possible and should be expected at this volume: with
  12 lifetime price-viewers this change will not be distinguishable from noise
  for months. It is worth doing because it is *true*, not because it is
  measurable.

---

## M3 — The busiest price surface carries no trust line at all · no owner action

### Evidence

`CheckoutTrust` (`components/CheckoutTrust.tsx:28`) renders the three answers a
buyer needs — `upgrade.trustShort` ("7-day refund on your first payment. Cancel
any time from your account.", `en.ts:1175`), `upgrade.paymentTrust` ("Payments
are handled securely by Lemon Squeezy — we never see your card number. Taxes are
calculated at checkout.", `en.ts:1176`) and the discount line.

It is rendered by four components:

- `components/UpgradeNudge.tsx:202`
- `components/UpgradePrompt.tsx:92`
- `components/UpgradeWall.tsx:122`
- `components/LastFreePack.tsx:64`

It is rendered by **neither** of the two surfaces a real free user actually
meets:

- `app/pack/[id]/page.tsx` — `ProOffer` (`:111`) is imported with `CheckoutLink`
  only (`:49`); there is no `CheckoutTrust` import in the file. The panel draws a
  heading, a body, up to 15 padlocked tiles (`:176-177`, `:190-203`), a
  `btn-glow` buy button (`:205-209`) and a "Compare plans" link — and stops.
- `app/upload/page.tsx:1514-1521` — the post-generation line ("Pro would make 25
  cards" / "your first pack was built at Pro size") with an inline `CheckoutLink`
  and, again, no trust line.

`ProOffer` is drawn in five places on the pack screen (`:2314, :2325, :2338,
:2351, :3112`) and is the surface `offersUpgrade` (`:2250`) counts as
`upgrade_shown` for every free owner who opens a pack. It is, after Wave 1, the
highest-volume place a price appears in this product — and it is the only price
in the app with no refund promise beside it.

### Concrete change

Import `CheckoutTrust` into `app/pack/[id]/page.tsx` and render it at the bottom
of `ProOffer`'s panel branch (after the button row, around `:210`), and after the
`app/upload/page.tsx:1514` line. For the one-line `proSizeLine` branch
(`:155-168`) use the shorter `upgrade.trustShort` alone rather than the full
block — that branch is deliberately quiet and a four-line legal note under it
would fight the "Start studying" it sits below.

Cost: two imports, two JSX lines, no new copy, no new locale keys, no test
changes.

### Honest note on what could go wrong

- The capped panel is already tall (15 padlocked tiles on a 375px screen); three
  more lines of small print pushes "Compare plans" further off-screen. Put the
  trust line *above* the fold-risk, i.e. directly under the button, not under
  the compare link.
- It is possible the panel converts better naked — fewer words, one action. I do
  not believe it, because the two questions it answers are the two a refusal
  raises, but nothing here measures it and M5 is what would.
- `CheckoutTrust`'s default `className="mt-4"` will need overriding to `mt-3` to
  match the panel's rhythm; cosmetic.

---

## M4 — The wall is in the wrong place, but not the way it looks

### The actual walk, pack 1 → 4, for a free student

**Pack 1.** `/upload` renders no usage meter at all — `app/upload/page.tsx:1155`
is guarded by `usage && Boolean(usage.used)`, so "0 of 3" is never shown. The
generate route calls `isFirstFreePack` (`lib/rate-limit.ts:266`, doc at `:237`)
which counts the caller's own all-time `api_usage` rows, and
`cardCountInstruction` (`app/api/generate/route.ts:103-104`) builds at
`PLAN_CARDS.pro` = 25. After the stream, `app/upload/page.tsx:1513-1521` prints
`upload.firstPackWasPro` — "Your first pack was built at Pro size. Free packs
make 10 cards." — with an inline "Upgrade to Pro" link. **This is where a price
first appears on screen: one muted line under a 25-card pack.** Opening the pack
shows the same thing again through `ProOffer`'s `cards > PLAN_CARDS.free` branch
(`app/pack/[id]/page.tsx:155-168`): `pack.offer.proSizeLine` + `pack.offer.cta`,
"Get Pro — $7.99 a month". No panel, no tiles, deliberately below "Start
studying" in weight.

**Pack 2.** Built at 10 cards. Three things fire at once:
- `ProOffer`'s capped branch (`app/pack/[id]/page.tsx:176-209`): heading "This
  pack stopped at 10 cards", 15 padlocked tiles, button "Unlock all 25 cards —
  Pro".
- `LastFreePack` on /upload and /notes: `lastFreePackShows` requires
  `remaining === 1` exactly (`lib/upgrade-nudge.ts:104-114`), true at used=2 of
  3 → "This is your last free pack this month." + "Upgrade to Pro — $7.99/mo".
- `UpgradeNudge` on the dashboard: `nudgeApplies(plan, packsCount, threshold)`
  is `plan === "free" && packsCount >= threshold` (`lib/upgrade-nudge.ts:22`) and
  `NEXT_PUBLIC_UPGRADE_NUDGE_AT=2` in production (`lib/upgrade-nudge.ts:73`,
  default 3 at `:44`), so the panel appears — "You've built 2 packs — you're in a
  groove", dismissible for 7 days.

**Pack 3.** Identical to pack 2 minus `LastFreePack` (remaining is now 0, not 1).
`UsageMeter` reads "3 of 3" in red (`components/UsageMeter.tsx:43`).

**Pack 4 — the refusal.** Two paths, same sentence.
- Client pre-flight, `app/upload/page.tsx:728`:
  `setError(t("upload.errQuotaFree", { quota: allowance.quota }), "free")`.
- Server, if the client's read was stale: `enforceGenerateQuota`
  (`lib/rate-limit.ts:796-817`) returns 403 with `code: "quota_packs_free"`
  (`:813`), mapped at `lib/api-response.ts:100` to `upload.errQuotaFree` and
  caught at `app/upload/page.tsx:797-801`.

The copy, verbatim (`lib/i18n/dictionaries/en.ts:470`):

> "You've used all {quota} free packs this month. Resets on the 1st. Upgrade to
> Pro for unlimited packs — your existing packs are safe."

Below it, `<UpgradePrompt kind="free" />` (`app/upload/page.tsx:1421`) draws one
button, "Upgrade to Pro — $7.99/mo", plus `CheckoutTrust`
(`components/UpgradePrompt.tsx:84-92`). Deliberately one price, no Max.

### The finding

This path is well built. The refusal is honest, names the reset date, reassures
about existing packs, offers exactly one tier, and carries a trust line. Nothing
here is broken.

It is also almost never reached. **3 of 37 pack-makers have ever built 3 packs
in a month.** `PLAN_PACK_QUOTA.free = 3` (`lib/plan.ts:166`) is a wall in a field
nobody walks through. The limit that *is* felt is `PLAN_CARDS`
(`lib/plan.ts:78`) — free 10, pro 25 — and it bites on pack 2, for everyone,
every time.

And the refusal copy sells the wrong thing: "Upgrade to Pro for **unlimited
packs**" is offered to a population in which 25 of 37 never wanted a second pack.
The pack-page offer already got this right (`pack.offer.capTitle` leads with the
cards that were cut); the quota refusal and `nudge.body` (`en.ts:94`) still lead
with volume.

### Concrete change

Do **not** move the wall and do **not** change `PLAN_PACK_QUOTA` — a tighter pack
quota punishes the twelve people who use the product most, and a looser one
changes nothing for the twenty-five who stopped at one.

Instead, change what the offer is *about*, in copy only (no owner action):

- `upload.errQuotaFree` (`en.ts:470`): keep the reset date and the "your packs
  are safe" clause, change the middle clause from "unlimited packs" to the card
  cap — "Pro builds {cards} flashcards from the same notes, and doesn't count
  packs." The `{cards}` var comes from `PLAN_CARDS.pro` through `vars`, which
  `SENT_VARS` in `tests/i18n.test.ts` already knows how to carry for this code.
- `nudge.body` (`en.ts:94`) already leads with cards; leave it.

Longer-term, and this is the honest version of "is the wall in the right place":
the wall is in the right place and the *quota* is the wrong instrument. The
paywall that matches this product is the card cap, which is already enforced,
already visualised as padlocked tiles, and already has copy. The pack quota
should eventually be relaxed (or removed) so that the card cap is the only thing
a free student ever feels — but that is a pricing decision with an owner's name
on it, not an engineer's, and it should not be made against a denominator of 12.

### Honest note on what could go wrong

- Relaxing the pack quota raises AI spend with no matching revenue.
  `FAIR_USE_HEADROOM` (`lib/plan.ts:250`) is `{ free: 1 }` — a thin ceiling —
  and removing the pack quota puts free accounts straight onto it.
- Changing `upload.errQuotaFree` touches a `CODE_KEYS` contract
  (`lib/api-response.ts:100`) and ten dictionaries; the var must be *sent*, never
  spelled.
- "3 of 37 hit the ceiling" is a fact about a population that mostly left after
  one pack. If M4's retention siblings fix return, the ceiling starts binding and
  this reasoning changes.

---

## M5 — The code cannot tell price-shown from price-considered · no owner action

### Evidence

`upgrade_shown` is fired from six places, with the same name and nothing to tell
them apart:

| surface | file:line |
|---|---|
| dashboard nudge panel | `components/UpgradeNudge.tsx:157` |
| quota-refusal buttons | `components/UpgradePrompt.tsx:58` |
| feature wall | `components/UpgradeWall.tsx:70` |
| "last free pack" line | `components/LastFreePack.tsx:47` |
| pack-page offer (5 render sites, 1 event) | `app/pack/[id]/page.tsx:2255` |
| /upgrade itself | `app/upgrade/page.tsx:171` |

`path` is stored (`db/funnel-events.sql:66`, written at
`app/api/events/route.ts:188-189` through `redactPath`) and separates *some* of
them — `/dashboard` is unambiguously the nudge, `/upgrade` is the pricing page —
but `/pack/[id]` collapses the under-cards panel and the recall-summary panel on
purpose, and `/upload` carries both `LastFreePack` and `UpgradePrompt`. So the
question "did the paywall work" decomposes into three sub-questions and the log
answers none of them:

1. **Which surface showed the price?** Partly answerable from `path`, not fully.
2. **Was it considered?** `initiate_checkout` fires on the *click*
   (`components/CheckoutLink.tsx:120-127`), so shown→click is measurable. Nothing
   fires when the Lemon Squeezy form loads, so click→form-abandoned is not.
3. **Was it bought?** `purchase` is `SERVER_ONLY_EVENTS`
   (`lib/funnel.ts:122`) and written by the webhook, which is correct.

There is a second, quieter hole: `useFunnelOnce` returns before firing when
`readConsent() !== "granted"` (`lib/use-funnel.ts:47-62`). That gate exists for
Meta, but it also silences the *first-party* row. Any EEA/UK reader who denies —
or never answers — is absent from both the numerator and the denominator, so the
rate is computed on a self-selected subset. Small today; it will matter if the
Sinhala/EU locales ever carry traffic.

### What would answer it, and whether it needs an owner

**No owner action required.** `refusal_code` is an unconstrained nullable `text`
column on every row (`db/funnel-events.sql:88`, plus the idempotent
`add column if not exists` at `:94`), is already typed as `refusalCode?: string`
on `FunnelPayload` (`lib/funnel.ts:339`), is already written by `eventBody`
(`lib/funnel.ts:497`), is already accepted by the ingest route on **any** event
with no gate (`app/api/events/route.ts:197`), and is already passable through
`useFunnelOnce`'s `extra` parameter (`lib/use-funnel.ts:47-50`). Nothing in the
chain constrains its value — unlike `event`, which is held to a closed 16-name
CHECK constraint (`db/funnel-events.sql:50-53`) whose extension *would* be a
migration.

So: pass a surface label in `refusalCode` at each of the six call sites —
`"nudge"`, `"quota_prompt"`, `"wall"`, `"last_free_pack"`, `"pack_offer"`,
`"pricing_page"` — and the owner's existing group-by on that column
(already used for the `demo_refused` cap dashboard) immediately answers "which
surface produces checkouts". Do the same on `initiate_checkout` from
`CheckoutLink` (`components/CheckoutLink.tsx:120-127`), threading a `surface`
prop down from each caller, and shown→checkout becomes readable per surface with
a two-column query.

**Concrete change:** one optional `surface?: string` prop on `CheckoutLink`,
`CheckoutTrust`'s four host components and `ProOffer`; six `refusalCode: "…"`
additions. No migration, no env var, no dashboard. Rename the field in a comment
as "what this row is about" so the `demo_refused` meaning and the
`upgrade_shown` meaning coexist honestly.

### Honest note on what could go wrong

- `refusal_code` was named for refusals. Overloading it means any future query
  that assumes "non-null refusal_code implies demo_refused" is now wrong. The
  runbook queries must be checked, and the column's doc comment
  (`db/funnel-events.sql:85-88`) updated in the same change. The clean
  alternative — a `surface` column — is a migration, and therefore an owner
  action; that is the trade being made.
- Per-surface rates at 12 lifetime viewers are six denominators of ~2. This buys
  nothing this quarter. It is worth doing now precisely because it is cheap now
  and retroactively impossible later — no instrumentation added in December
  explains what happened in September.
- The consent gate stays as it is. Removing it for first-party rows is defensible
  (our own log, our own server, no relay) but it is a privacy decision, not an
  engineering one, and it should be asked rather than assumed.

---

## M6 — The highest-intent click on the pricing page is uncounted · OWNER

### Evidence

`buy()` on /upgrade (`app/upgrade/page.tsx:262-277`):

```
{signedOut ? (
  <Link href={signupPath(`/upgrade?plan=${paid}`)} className={className}>{label}</Link>
) : (
  <CheckoutLink plan={paid} userId={userId} email={email} billing={billing} … />
)}
```

The signed-out branch is a plain `<Link>`. `initiate_checkout` is fired by
`recordCheckout` inside `CheckoutLink` (`components/CheckoutLink.tsx:120-127`),
which this branch never reaches. So a visitor who read the prices, decided, and
pressed "Get Pro" produces **no funnel row at all** beyond the `upgrade_shown`
that fired on page load (`app/upgrade/page.tsx:171`).

The routing itself is right — since live#5 the page renders for signed-out
readers and carries `?plan=pro` through signup — but the strongest intent signal
this product can generate is invisible, and it is invisible on the one page ads
would point at.

### Concrete change

The closed CHECK constraint (`db/funnel-events.sql:50-53`) forbids a new event
name without a migration, and the two existing names that would fit are both
wrong:

- `initiate_checkout` is false — no checkout opened — **and** it relays to Meta
  as `InitiateCheckout` (`lib/capi.ts:118-123`), so firing it would teach the ad
  account a conversion that never happened.
- `view_content` also relays (`lib/capi.ts:119` → `ViewContent`), so it cannot be
  overloaded either. **Verified: do not use it.**

The only name with no Meta mapping is `upgrade_shown`
(`components/UpgradePrompt.tsx:56-57` states this is deliberate: seeing a price
is not an interest signal an ad account should optimise towards). So the
zero-owner-action option is to fire a *second* `upgrade_shown` on the signed-out
click carrying `refusalCode: "signedout_buy_pro"` — and that costs the purity of
the one denominator M5 depends on, unless every query learns to exclude it.

**Honest recommendation: this one needs the owner.** Add `checkout_intent` to the
CHECK constraint and to `FUNNEL_EVENTS` (`lib/funnel.ts:90-107`), leave it out of
`CAPI_EVENTS`, and fire it from the signed-out branch. It is a one-statement
migration and should be batched with any other pending DB work rather than
raised alone. Until then, leave the click uncounted rather than corrupt the
denominator — an uncounted event is a gap; a miscounted one is a wrong answer.

### Honest note on what could go wrong

- The volume is tiny: signed-out /upgrade traffic is currently near zero, so this
  buys nothing until ads point at the pricing page.
- If someone ships the `upgrade_shown` workaround instead, every existing
  shown→checkout query silently changes meaning. Do not do it without updating
  the runbook in the same change.

---

## M7 — The refund promise is unreachable where it is made

### Evidence

The landing page states the promise and gives no way to act on it.
`app/landing-page.tsx:950-952` renders `landing.pricing.riskTitle` /
`riskBody`, which is (`en.ts:319-320`):

> "Try it risk-free." / "Not for you? Email us within 7 days of your first
> payment for a full refund. Cancel any time from your account — your plan runs
> to the end of the period you've paid for."

There is no address, no `mailto:`, no `CopyEmail` anywhere in
`app/landing-page.tsx`. "Email us" with no us to email.

On /upgrade the same two keys are rendered inside `objections`
(`app/upgrade/page.tsx:368-377`) *with* an address — `<CopyEmail />` at `:373`.
That control is `components/CopyEmail.tsx`, and:

- The address is `const EMAIL = "brandonyoo3147@gmail.com"`
  (`components/CopyEmail.tsx:5`) — a personal Gmail, printed under the buy button
  as the sole route to a refund.
- It is a **clipboard button**, not a link. It copies; it does not open a mail
  composer. Inside Instagram's in-app browser — which carries the large majority
  of this product's traffic — a clipboard write outside a user gesture can fail
  silently.
- Its failure label is hardcoded English:
  `const FAILED = "copy failed — select it and press Ctrl/Cmd+C"`
  (`components/CopyEmail.tsx:11-12`), with a file comment at `:6-9` explaining
  that English is fine because "the only two pages that render these are /terms
  and /privacy". **That comment is now stale** — /upgrade renders it at `:373`.
  So a Sinhala or Korean reader on the money page, on a phone with no Ctrl and no
  Cmd key, can be shown an English instruction to press two keys they do not have.

### Concrete change

Three edits, none needing an owner:

1. Render the address on the landing pricing card too — `CopyEmail` beside
   `riskBody` at `app/landing-page.tsx:952`, exactly as /upgrade does. A promise
   with no way to act on it is not a trust signal.
2. Make it a `mailto:` anchor *with* a copy fallback, rather than copy-only, so
   the primary action is one tap on a phone.
3. Move `OK`/`FAILED` (`components/CopyEmail.tsx:11-12`) into the dictionaries
   (`common.copied` already exists for other copy buttons) and drop the
   Ctrl/Cmd instruction on touch devices.

Separately, and worth flagging to the owner rather than fixing in code: a
support address on the product's own domain would read far better than a
personal Gmail on a payment page. That is a DNS/mailbox action — and note that
**outbound mail through stydra.xyz is dead on domain reputation**, so this must
be an *inbound* mailbox only, or a forwarder. Do not build anything that sends
from that domain.

### Honest note on what could go wrong

- `mailto:` inside Instagram's in-app browser may do nothing at all, which is why
  the copy fallback has to stay. Ship both, not either.
- Publishing a personal address more widely increases spam to the owner's own
  inbox. That is a real cost and it is his to accept.
- None of this is measurable. It is a "would a suspicious 19-year-old hesitate"
  judgement, and the answer is yes — a personal Gmail behind a button that might
  say "copy failed" in a language they don't read, as the only route to the
  refund they were just promised.

---

## M8 — "Cancel any time from your account" is false ~29 days in 30

### Evidence

`upgrade.trustShort` (`en.ts:1175`) and `landing.pricing.riskBody`
(`en.ts:320`) both promise cancellation "from your account".
`managePlanUrl` (`lib/checkout.ts:182-190`) returns the stored
`profiles.customer_portal_url` only while it is unexpired, and otherwise returns
`MANAGE_SUBSCRIPTION` (`lib/checkout.ts:91`) — Lemon Squeezy's public
`my-orders` lookup form, which the file's own comment (`:85-90`) calls "a distant
second best… it asks for an email address and mails back a signed link".

Lemon Squeezy signs `customer_portal` URLs for roughly 24 hours
(`portalExpiresAt`, `lib/checkout.ts:130-…`, with a 60-second safety margin at
`:103`), and the webhook only rewrites the column on a subscription event. So on
a monthly plan the stored link is live for about one day out of thirty, and every
"Manage subscription" press for the other twenty-nine lands on a form that asks
for an email and sends the buyer to their inbox.

`app/terms/page.tsx:226` states the consequence plainly: closing an account does
not cancel the subscription, and the stored portal link is removed when the
account is closed.

### Concrete change

This is mostly out of reach without an owner: refreshing the portal link on
demand needs a Lemon Squeezy API key (a server env var), which is an owner
action. What can be done in code today:

- Soften the promise to match the mechanism. `upgrade.trustShort` becomes
  "7-day refund on your first payment. Cancel any time — one tap from Settings,
  or through Lemon Squeezy." That is true on both branches.
- When `managePlanUrl` has fallen back, say so at the point of the press rather
  than letting the form surprise them: one line under the button, "We'll email
  you a secure link to your billing page."

### Honest note on what could go wrong

- Softening a cancellation promise reads as weakening it, and cancellation
  confidence is one of the two things standing between a student and the button.
  The stronger sentence is only worth keeping if it becomes true, which needs the
  API key.
- This affects zero people today (zero subscribers). It becomes a support-load
  and chargeback problem the moment there are any.

---

## M9 — /upgrade answers none of the questions the landing page answers · cosmetic

### Evidence

The landing page carries a five-question FAQ (`app/landing-page.tsx:958-975`,
sourced from `lib/faq.ts`), including the two that matter on a payment screen:
`q1` "Is Stydra really free?" and `q4` "Can I cancel anytime?" (`en.ts:335-342`).

/upgrade has none. Reading `app/upgrade/page.tsx` end to end, the page is: h1
(`:541`), subtitle hidden below `sm` (`:545`), an anchor line (`:563`), three
cards (`:575-607`), a mobile free-plan strip (`:621-627`) and a manage-link for
payers (`:630-636`). The only reassurance is `objections` (`:368-377`) — two
small lines under each paid button.

The absence of testimonials is **deliberate and correct**:
`app/landing-page.tsx:856-858` — "Stydra has no real users to quote yet, and
invented quotes are both a legal risk and the first thing a sceptical student
spots" — and `app/try/page.tsx:2385-2395` says the same. Do not add social proof.
There is none to add honestly, and the `growth.proof` section (method, not
quotes) is the right substitute.

### Concrete change

Render the existing `LANDING_FAQ` entries `q1` and `q4` under the cards on
/upgrade. Zero new copy, zero new locale keys, one import.

### Honest note on what could go wrong

- Nothing much. This is cosmetic and I would not ship it ahead of M2/M3/M5.
- Repeating "Is Stydra really free?" on a page whose purpose is to sell may read
  as arguing against the sale. `q4` (cancellation) is the one worth having; `q1`
  is optional.

---

## Deliberately not findings

- **Marketing, ad spend, channels, outreach.** Out of scope by the brief; the
  owner runs these.
- **Anything using email through stydra.xyz.** The domain bounces on reputation.
  M7's address change is inbound-only for this reason.
- **Adding a funnel event name.** The CHECK constraint
  (`db/funnel-events.sql:50-53`) closes the taxonomy; extending it is a
  migration, i.e. an owner action. M5 routes around it on purpose.
- **Repricing Pro.** $7.99 is test-enforced against the Lemon Squeezy store
  (`tests/price-truth.test.ts`) and cannot be changed in code alone. The cheap
  number belongs in a *different shape* of purchase (M1), not in a lower monthly.
