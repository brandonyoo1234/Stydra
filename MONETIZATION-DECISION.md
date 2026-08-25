# Where Stydra asks for money

This is a decision memo, not an instruction list. Nothing in it has been built,
and nothing in it should be built until the line at the bottom is filled in —
by the owner, not by an agent. It exists because the paid-traffic test is about
to make the question expensive: every option below changes what a click is
worth, and picking between them after the money is spent means picking with the
data already contaminated by the choice.

Read it after `META-ADS-PLAN.md` and before spending a dollar.

## What is true today

Every number here is read from the code rather than remembered, because a memo
that invents a price is worse than a memo that omits one.

- The free plan gets three study packs a month, ten cards in each, and five
  photo problem solves — `PLAN_PACK_QUOTA`, `PLAN_CARDS` and
  `PLAN_SOLVE_QUOTA` in `lib/plan.ts`. Packs are counted from generations, so
  deleting a pack does not buy another one.
- Pro is $7.99 a month and Max is $24.99 — `PRICE_USD` in the same file. Every
  sentence in every locale that states a price is held to that table by
  `tests/pricing-truth.test.ts`, and every sentence that states a quota by
  `tests/plan-quota.test.ts`.
- No plan is sold on a trial. `TRIAL_DAYS` is all zeros, and has been since the
  owner removed the seven-day trial from Lemon Squeezy on 2026-08-24.
- The upgrade nudge appears once an account on free has built three packs —
  `nudgeApplies` in `lib/upgrade-nudge.ts`, with the threshold passed in as a
  prop by `components/UpgradeNudge.tsx`. The hard wall is the quota itself:
  `components/UpgradeWall.tsx` is what a student meets on the fourth pack.
- Anonymous visitors get one demo pack with no account at all, which is what
  `/try` sells and what the adverts point at.

## How any of these gets judged

Nothing below is decided by taste. Each option names the measurement that
settles it, and every measurement is a query over `funnel_events`
(`db/funnel-events.sql`), written by `app/api/events/route.ts` from the beacons
`lib/funnel.ts` sends. The four rate queries in META-ADS-RUNBOOK.md — landing to
demo, demo to signup, signup to checkout, checkout to paid — are the shape; the
events they are built from are the vocabulary:

| Event | What it means | Where it fires |
| --- | --- | --- |
| `page_view`, `view_content` | somebody arrived on the paid lander | `app/try/page.tsx` |
| `demo_refused` | the anonymous demo said no, with a refusal code | `app/try/page.tsx` |
| `lead` | a demo pack was actually produced | `app/try/page.tsx` |
| `complete_registration` | an account exists | `app/onboarding/page.tsx` |
| `first_pack` | that account reached a pack of its own | `lib/first-pack.ts` |
| `upgrade_shown` | a price was put in front of a free account | the nudge, the wall and `components/UpgradePrompt.tsx` |
| `initiate_checkout` | they clicked through to Lemon Squeezy | `components/CheckoutLink.tsx` |
| `purchase` | the webhook saw money | the Lemon Squeezy webhook |

Two of those are first-party only and have no Meta name at all — `upgrade_shown`
and `first_pack` — which is exactly why they can carry the denominators these
options are argued over. `upgrade_shown → initiate_checkout` is the pricing
surface's own conversion rate, and it is the number most of this memo is about.

## The options

### A. Status quo — the hard quota wall, now instrumented

**Mechanism.** Nothing changes. The free plan gives three packs, the fourth
meets `components/UpgradeWall.tsx`, and the ask lands at the moment of felt
scarcity: somebody who has used the product enough to want a fourth pack.

**Expected effect.** The ask is well timed and rare. Rare is the problem — a
paid click that signs up and builds one pack never sees a price at all, so the
denominator of every pricing question stays tiny for as long as activation is
the bottleneck.

**Copy cost.** None. Every sentence already exists in ten locales.

**Evaluated by.** `upgrade_shown / complete_registration` — what share of new
accounts ever see a price — and `initiate_checkout / upgrade_shown` for whether
the wall converts when they do. If the first ratio is very low, A alone cannot
be judged during a two-week test, and that is the argument for B.

**Risk.** Almost none. This is the baseline every other option is measured
against, which is the reason it is not "do nothing" but "do nothing on purpose".

### B. Ask earlier — nudge at two packs instead of three

**Mechanism.** `NEXT_PUBLIC_UPGRADE_NUDGE_AT` is wired: unset it defaults to
three, which is today's product, so this option is an environment variable and
a redeploy rather than a code change. Setting it also turns on one line under
the packs meter on the two screens that draw one, on the last free pack of the
month — the wall does not move, only the asks in front of it.

**Expected effect.** More accounts see a price, sooner, which is worth more as a
measurement than as revenue: it converts the pricing question from one that
needs months of traffic into one a two-week test can answer. The nudge is
dismissible and `tests/nudge-stands-down.test.ts` keeps it stood down once
dismissed, so the annoyance cost is bounded.

**Copy cost.** Zero for the threshold itself. R16 also adds a low-key "last free
pack" line under the quota meter, which is one key across ten locales.

**Evaluated by.** `upgrade_shown / complete_registration` should rise
immediately; the honest test is whether `initiate_checkout / upgrade_shown`
holds up, because a nudge shown to people who are not ready converts worse per
impression even when it earns more in total.

**Risk.** Low, and reversible by unsetting the variable — though the flip needs
a redeploy either way, because `NEXT_PUBLIC_` values are inlined at build time.
The real risk is running it mid-flight: changing the threshold during the
traffic test makes both halves of the data unreadable. Set it before launch or
after readout, never during.

### C. A post-success interstitial — what Pro unlocks, right after the win

**Mechanism.** After the demo pack opens, or after a claim succeeds, a single
screen naming what a paid account adds: more packs a month, twenty-five cards
instead of ten, the tutor and deep dives, more photo solves.

**Expected effect.** The largest reach of any option — it lands on everyone who
succeeds, not only on the minority who exhaust a quota — and the worst timing.
It interrupts the exact moment the product is proving itself, which is the
moment a new visitor is deciding whether this thing is generous or grabby. A
paid click that bounces at an interstitial is a click paid for twice.

**Copy cost.** Around ten new keys in ten locales, each of them a sentence
stating a plan number, which means `tests/pricing-truth.test.ts` and
`tests/stated-limit.test.ts` will both have opinions about how they are worded.
This is the most expensive option on the list to write and the most expensive to
undo.

**Evaluated by.** `upgrade_shown / lead` and `upgrade_shown / first_pack` for
reach, against `first_pack / complete_registration` for the damage: if
activation falls while impressions rise, the interstitial is buying price
exposure with the product's only good first impression.

**Risk.** High relative to its reward before there is any evidence about what
makes people pay. Worth holding until the funnel readout says the leak is at the
pricing surface rather than at activation.

### D. A Lemon Squeezy launch-discount code

**Mechanism.** A discount code created in Lemon Squeezy, applied in ad creative
and at checkout. Zero repository copy, on one condition: the discounted price is
never stated inside the app. The moment a dictionary sentence names it, it is
subject to the same price pinning as every other price, and the app has two
prices for one plan.

**Expected effect.** A genuine reason to act now, without inventing scarcity and
without the word this project will not use. It also lets the ad test the
question "is the price the objection?" without touching the price the product
states.

**Copy cost.** None in the repository. All of it in the ad and in Lemon Squeezy.

**Evaluated by.** `purchase / initiate_checkout` — whether the drop happens at
the checkout page rather than before it. A discount that does not move that
ratio says the objection was never the price.

**Risk.** Low, with one discipline: keep it out of `lib/i18n/dictionaries/en.ts`
and out of every page. A code in the ad is marketing; a code in the app is a
second price table with no owner.

### E. Annual variants

**Mechanism.** Add yearly variants in Lemon Squeezy alongside the monthly ones.
The webhook maps a purchase to a plan by substring —`planFromVariant` in
`lib/subscription.ts` checks for "max" first and then "pro" — so a variant named
"Stydra Pro (Annual)" maps correctly and one named "Stydra Yearly" maps to
nothing at all and lands as an `unmapped` decision, which means somebody paid
and did not get their plan.

**Expected effect.** More lifetime value per click, which is the number that
decides whether paid acquisition can ever work, and a higher barrier at the
moment of purchase. Against a population with no measured retention, the second
effect is real and the first is a hope.

**Copy cost.** None if the pricing surfaces keep showing the monthly price and
the annual option is offered at checkout. Any in-app annual price is a new set
of price sentences in ten locales.

**Evaluated by.** Nothing in the funnel log distinguishes them —
`initiate_checkout` and `purchase` are the same events. This one is read in
Lemon Squeezy, not in Supabase, which is itself a reason to sequence it after
the test rather than during it.

**Risk.** Contained, but the variant-naming rule is not optional: the substring
is the whole mapping, and getting it wrong is a paying customer sitting on free.

### F. Tighten the free quota — two packs instead of three

**Mechanism.** Change `PLAN_PACK_QUOTA.free` in `lib/plan.ts`. The number is
stated in sentences across ten locales and pinned by `tests/plan-quota.test.ts`,
so the edit is one constant and then every sentence that quotes it.

**Expected effect.** The wall arrives sooner for everybody. Before there is
evidence of product-market fit, that trades the thing the product currently has
— people who get enough value free to tell somebody else — for revenue from a
population too small to measure.

**Copy cost.** High. Every quota sentence in ten locales, plus the contract text
derived from the table.

**Evaluated by.** `upgrade_shown / complete_registration` against
`first_pack / complete_registration` and the pack-building rate overall. The
failure mode is invisible in the short run and obvious in the long one.

**Risk.** The highest on the list, and the least reversible in reputation terms.
Recommended against until the funnel says the free tier is being consumed
without ever converting.

## The rule that does not bend

No trial framing, anywhere, ever — not in the app, not in the dictionaries, not
in the Terms, and not in ad creative. `TRIAL_DAYS` is zeros and the copy derives
from it, so the product is honest today; an advert promising a free trial makes
it dishonest at the only moment a stranger is forming their first opinion, and
the landing page will immediately contradict the ad. "One free pack, no signup,
no card" is the offer, and it has the advantage of being true.

The free plan is not a trial either. It does not expire, and the comparison
pages say so out loud.

## The Supabase email-confirmation tradeoff

This one is not on the option list because it is not a monetization lever, but
it gates almost everything above, and the decision belongs in the same sitting.

With "Confirm email" **ON**, a new account must leave the app, open a mail
client, and come back. Inside Instagram's in-app browser that round trip
frequently ends the session: the visitor lands back in a different browser with
no cookie, the pending pack is stranded, and the advert that paid for them is
attributed to nothing. Every downstream ratio in this memo is measured through
that gap.

With it **OFF**, the session starts immediately, the pack claim happens on the
spot, and attribution survives. The cost is unverified email addresses — worse
deliverability for the reminder emails, and no proof the address is reachable.

**Recommendation: OFF during paid acquisition.** The cost is a mailing list with
some junk in it. The benefit is that the test measures the product instead of
measuring a webview's session handling. Turn it back on when the traffic is
organic again, if the address quality turns out to matter.

## What each option costs the documentation

Options B, C and F add or change keys in `lib/i18n/dictionaries/en.ts`, and the
leaf count of that file is quoted in `HANDOFF-CONVERSION.md` — the "confirms
N/N keys" line, which `tests/docs.test.ts` checks against the dictionary itself.
Any commit that moves the count updates that line in the same commit, or the
gates go red. Options A, D and E move nothing.

`lib/i18n/config.ts` decides how many locales a new sentence has to be written
in, and it is the list, not this document, that answers that question.

## Recommendation

**A + B + D.**

A because it is already built, already instrumented, and is the baseline every
other answer is measured against. B because the pricing question cannot be
answered at all until more than a sliver of accounts ever see a price, and B is
the cheapest way to widen that denominator — an environment variable, set before
launch. D because it tests the price objection without touching the price, and
costs the repository nothing.

Hold C until the readout names the pricing surface as the leak rather than
activation. Hold E until there is retention data to value a year against. Do not
do F before product-market fit.

## The decision line

The owner fills this in. Nothing above is built until it is.

- Options chosen: **A + B + D**, the recommendation above. C is held until the
  readout names pricing rather than activation as the leak, E until there is
  retention data to value a year against, and F is not done before
  product-market fit.
- `NEXT_PUBLIC_UPGRADE_NUDGE_AT` set to: **2** (unset means three, today's
  behavior; a change requires a redeploy, and must not happen mid-test).
  Applied to Vercel Production as a Config — not Secret — variable 2026-08-25.
- Discount code, if any: **LAUNCH30**, 30% off the first payment, all products,
  no expiry and no redemption cap, created in Lemon Squeezy 2026-08-25. Ad
  creative and checkout only; it appears nowhere in the repository and must
  never be named in `lib/i18n/dictionaries/en.ts` or on any page.
- Supabase "Confirm email": **OFF** during the test — it was already off, and
  was verified rather than changed.
- Date decided: **2026-08-25**
