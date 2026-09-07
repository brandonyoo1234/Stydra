# The Meta ads runbook

Everything the code needed is built. This is the part only the account owner can
do: the dashboards, the environment, the QA pass, and the test itself. Follow it
in order — the ordering is the point, because two of the steps stop being
possible once money is moving.

Decisions this assumes have been made: MONETIZATION-DECISION.md (where the
product asks for money) and GDPR-POSTURE.md (which markets, and what happens to
organic EU visitors). Make both before step 1.

## 1. Pre-flight

**Meta side.** Business Manager, ad account, and a Pixel/Dataset created in
Events Manager (Connect data → Web). Copy the pixel id. Generate a Conversions
API access token in the dataset's settings. Note the Test Events code. Verify
the stydra.xyz domain under Brand Safety → Domains — an unverified domain loses
aggregated event measurement on iOS, which is a meaningful share of the traffic.

**The Business Portfolio half of that was skipped, and it cost a rebuild.**
Done 2026-08-27; recorded because the dead ends are not discoverable from the
UI. The pixel and ad account were created from a personal Facebook account with
no Business Manager (now "Business Portfolio") around them, so *Generate access
token* was greyed out under both Dataset Quality API options, behind a
hover-only tooltip — invisible to a screenshot — reading:

> You must be an admin for this business portfolio to manually implement
> Conversions API.

Unmeetable rather than unmet: the dataset's Owner was `1325989402493532`, an ad
account id, so there was no portfolio to be an admin of. Both obvious repairs
are refused by Meta:

- **The personal ad account cannot be moved into a portfolio** until it has
  spent money — *"This personal ad account can't be added to Business Manager
  because a payment has not been made."*
- **An existing pixel cannot be claimed by a portfolio** from Business settings
  → Data Sources → Datasets → **Add**. That button opens *Create a new dataset*
  directly; there is no add-existing option in it.

What worked was rebuilding inside the portfolio: portfolio `Stydra`
/ `1252428293647578`, a **new ad account `943554044723985`** created in place,
and a **new dataset `2160446321210235`** with the ad account shared onto it.
Then the token generated on the first click. Two permanence traps in that flow:
an ad account can never be removed from a portfolio once added, and its currency
and time zone can never be changed — pick USD.

The price was one day of pixel history, all of it our own test traffic, and the
two custom audiences from section 3, which were bound to the old ad account and
have to be rebuilt. If you are reading this before creating anything, the
lesson is only this: **make the portfolio first, and create the ad account and
the dataset inside it.** Everything downstream then works on the first try.

**Domain verification: done 2026-08-27**, and by the meta-tag route rather than
the DNS TXT one. Both are offered and only one of them lives with the code —
`verification.other` in `app/layout.tsx` puts
`<meta name="facebook-domain-verification">` in the static head of every page,
which satisfies Meta's own warning that a tag injected by JavaScript fails.
Verified on the first click, with none of the 72 hours their note allows for.
The token there is public by design and is not a secret: it proves control of
the domain to anything that can fetch the page.

**Both custom audiences were rebuilt 2026-08-27** on dataset
`2160446321210235` — see section 3. Both read *Populating / Available for use*.

**The ad account can spend, and one tick-box still stops it publishing.** As
of 2026-09-07, ad account `943554044723985` has a payment method and a verified
phone number — both were the owner's to do and both are done. What Account
Overview blocked on after that was a **Facebook Page**, and a campaign cannot
publish without one, because the Page is the identity an ad runs *as*.

The Page now exists — **Stydra**, at
`https://www.facebook.com/profile.php?id=61594463870410`. It is not attached to
the portfolio, and Business Settings → Accounts → Pages still reads *No Pages
added*.

**Creating the Page does not attach it.** This paragraph used to say a Page
made from Business Settings "lands there automatically". It does not, and that
sentence would have sent you to re-check Account Overview, find it still
blocked, and have no idea why. Attaching is a separate flow on the same screen:
**Add** → *Add an existing Page* → pick Stydra → *Review and send request*.
Because the portfolio is yours the request self-approves — the screen says so —
so the only thing on it that is not automatic is one agreement checkbox, *"I
agree to Meta Commercial Terms and Pages, groups and events policies on behalf
of Stydra business portfolio"*, and the **Add Page** button stays disabled
until it is ticked. That checkbox is a contract accepted in the business's
name, which is why it is the owner's press and not an automated one. See
PRE-FLIGHT.md section 6.

Tick it, press **Add Page**, confirm the screen lists Stydra instead of *No
Pages added*, and re-check Account Overview before building the campaign in
section 2. Nothing in this repository gates a campaign; this is the last gate,
and it is outside the code.

**Lemon Squeezy.** DONE 2026-08-25: the product's confirmation modal now
carries the button "Open Stydra" pointing at https://stydra.xyz, and the launch
code `LAUNCH30` (30%, first payment, all products, no expiry, no redemption
cap) is active for option D. Set or confirm the post-purchase redirect back to
stydra.xyz. A buyer stranded on lemonsqueezy.com inside the Instagram browser
has no way back to the product they just paid for. If MONETIZATION-DECISION.md
chose annual variants, the variant name must contain "pro" or "max" —
`planFromVariant` in `lib/subscription.ts` maps on that substring and nothing
else, and a name it cannot read is a paying customer left on the free plan.

**Supabase SQL editor**, in the order `HANDOFF-CONVERSION.md` lists them: the
funnel log, the anonymous-demo cookie column, and the profile attribution
columns. Each is idempotent. The code runs inert against a database that has
not had them, so nothing breaks by running them late — it simply measures
nothing until they exist.

**Supabase Auth → Confirm email.** Decided 2026-08-25: OFF during paid
acquisition, per MONETIZATION-DECISION.md. It was already off in the project,
so nothing was changed. In today's dashboard the toggle is in the User Signups
panel of Authentication → Sign In / Providers, not under the Email provider.

**Vercel environment, then redeploy.** `NEXT_PUBLIC_` values are inlined at
build time: setting one without a redeploy changes nothing at all, and this is
the step that has already gone wrong once on this project. Do **not** mark
`NEXT_PUBLIC_` variables "Sensitive" — that toggle is what broke the Google-auth
rollout. Vercel now spells that choice as a Type radio pair: **Secret** is the
old Sensitive, **Config** is the readable one, and every `NEXT_PUBLIC_`
variable has to be Config.

| Variable | Value | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_META_PIXEL_ID` | `2160446321210235`, applied to Vercel Production as Type **Config** and redeployed uncached 2026-08-27, verified in the served HTML | The id changed on 2026-08-27 when the dataset was rebuilt under the portfolio; `774625445745292` is the dead one. Nothing loads without it; `lib/pixel-boot.ts` returns an empty script. |
| `META_CAPI_ACCESS_TOKEN` | **set 2026-08-27**, Type Secret, Production. Generated on dataset `2160446321210235` once the portfolio owned it. This is what makes `Purchase` visible at all — it has no browser path, so before this Events Manager showed zero revenue no matter what settled. | Server-side only. Without it `lib/capi.ts` is a no-op. Verify it from the Vercel function trace for a `POST /api/events` — an outbound `POST graph.facebook.com/v21.0/<dataset>` only appears when the token is really in the environment. |
| `META_TEST_EVENT_CODE` | the Test Events code | Temporary. Delete it after the QA pass below. |
| `ANON_TRY_GLOBAL_PER_DAY` | `500`, applied to Vercel Production 2026-08-25 | The AI-billing circuit breaker for the no-account demo. Keep it finite. |
| `ANON_TRY_IP_PER_HOUR` | `25`, applied to Vercel Production 2026-08-25 | The default is sane; this is the velocity ceiling, not the lifetime cap. |
| `ANON_COOKIE_SECRET` | a long random string — generated 2026-08-25, pasted by the owner, and confirmed live 2026-08-26 by a real `POST /api/try` returning a signed `stydra_try` cookie | Unset, the demo's lifetime cap is one per IP ever, which refuses everybody behind one mobile carrier's NAT. Set, the cap follows the browser and the IP becomes a velocity ceiling. Set it before spending. |
| `REMINDER_ACTIVE_WITHIN_DAYS` | `14` while the sending domain warms up; unset once Gmail accepts the mail again | The daily reminder skips students who haven't studied inside the window. Unset it and every student with a card due is emailed, which is what earned this domain a 98% Gmail refusal. The run reports the window it used and how many it held back (`activeWithin`, `skippedDormant`). |
| `NEXT_PUBLIC_UPGRADE_NUDGE_AT` | `2`, applied to Vercel Production 2026-08-25 (option B) | Unset is the product exactly as it is now: the upgrade panel asks at three packs and no line appears under the packs meter. Set, it moves the panel and turns on the one-line "last free pack" ask. |

Set the upgrade-timing variable before launch and then leave it alone until
the readout. It is inlined at build time, so changing it means a redeploy —
and changing it mid-test means two halves of data that cannot be compared to
each other or to anything else.

**Then QA, on a real phone, before a single dollar.** With
`META_TEST_EVENT_CODE` set, open `/try` twice — once in a normal browser, once
by tapping a link inside the Instagram app so it opens in the in-app browser —
and watch Events Manager → Test Events:

- ViewContent, then Lead when the demo pack appears, then CompleteRegistration
  on sign-up, then InitiateCheckout on an upgrade click.
- Lead, CompleteRegistration and InitiateCheckout must each show
  **"Deduplicated"** — that is the pixel and the server reporting one event
  under one id.
- **Purchase will never show a dedup badge.** It arrives only from the Lemon
  Squeezy webhook, shows as a "Server" connection, and that is correct rather
  than a failure. A browser twin of it was deliberately not built: the webhook
  is the only thing that knows money actually settled.
- **Event Match Quality above 5.0** on Lead and CompleteRegistration. Below
  that, check that the `_fbp` / `_fbc` cookies are reaching the beacon and that
  the signed-in events carry the hashed email.

  **Expect this line to be half-unanswerable, and do not stop for it.** Match
  quality is scored on the last 48 hours of real traffic, so an event nobody has
  fired recently has no number at all — not a bad one. On 2026-09-02 the
  readout was 6.2 on CompleteRegistration and blank on Lead and
  InitiateCheckout, which is what a dataset with no live campaign looks like.
  The number to *act* on is a score that is present and below 5.0. A blank one
  means run the QA above and look again, and one component of the score —
  `fbc` — cannot appear at all until an advert has delivered a click, because
  `fbc` is derived from `fbclid` and only an advert supplies one. So the first
  campaign's own first day is when this check becomes answerable for real.

Then one Lemon Squeezy test-mode purchase: exactly one Purchase event, the right
value and currency. Then one more test purchase attempted end-to-end **inside
the Instagram webview**, including the return landing — that is the path real
buyers will take and the one most likely to break.

Delete `META_TEST_EVENT_CODE` when QA is done, and redeploy.

## 2. Campaign shape

One campaign. One or two ad sets. **Optimize on Lead** — it is the only event
with any chance of reaching Meta's ~50-per-week learning threshold at this
budget. Purchase stays configured as a value signal and is not optimized on.

Destination, on every advert:

```
stydra.xyz/try?lang=CODE&utm_source=meta&utm_campaign={{campaign.name}}&utm_content={{ad.name}}
```

**Ad language = `?lang=` code = ad-set geo. Always, no exceptions.** An advert
in one language pointing at a page in another is a bounce paid for in advance.

| `?lang=` | Language | Sensible geo |
| --- | --- | --- |
| `en` | English | US, LK, IN, PH |
| `es` | Spanish | MX, CO, AR, CL, PE |
| `pt` | Portuguese | BR |
| `hi` | Hindi | IN |
| `si` | Sinhala | LK |
| `ja` | Japanese | JP |
| `ko` | Korean | KR |
| `zh` | Chinese (Simplified) | SG, MY — **not TW or HK**, see below |
| `fr` | French | CA (Québec), MA, SN — **not the EEA** under Posture A |
| `de` | German | **EEA-only in practice — do not run it under Posture A** |

**`zh` is Simplified only.** `lib/i18n/dictionaries/zh.ts` is Simplified
throughout and `BCP47_TAGS` maps `zh` to `zh-CN`; there is no `zh-Hant`
dictionary. Taiwan and Hong Kong read Traditional, so an ad set targeting them
buys clicks that land on a page in the wrong script — and that bounce looks like
a creative problem rather than a targeting one, so it is the expensive kind to
diagnose. Adding a Traditional locale is the only thing that unlocks TW and HK.

The full list of codes the app accepts is `LOCALES` in `lib/i18n/config.ts`; the
handoff repeats it for link-building. Two of them are effectively EU-facing, and
GDPR-POSTURE.md is what decides whether they run at all.

**Never point a locale advert at an English-only route.** `/free-flashcard-maker`,
`/pdf-to-flashcards`, `/youtube-to-notes`, `/vs/turbolearn`, `/privacy` and
`/terms` do not read the dictionary — `ENGLISH_ONLY_PATHS` in
`lib/i18n/config.ts` is the list — so `?lang=si` on one of them is an English
page carrying a Sinhala language attribute, which is worse than no parameter at
all.

**The hook rule (this is a creative constraint, not a nicety).** Each advert's
hook line should be, semantically, the first line the lander shows in that
language. `/try` opens with its heading and sub — "turn your notes into
flashcards in seconds", one free pack, no signup, no card — and an advert
promising something else makes the first second after the click a correction
instead of a confirmation. `tests/try-message-match.test.ts` holds the page's
half of that bargain; the advert's half is yours.

**And the words that are never used: no trial framing, anywhere.** No plan is
sold on a trial — `TRIAL_DAYS` in `lib/plan.ts` is zeros — so an advert
promising one is contradicted by the landing page it points at.

**CPL math.** $10–20/day is $70–140 a week. To clear the learning threshold, a
Lead has to cost roughly $1.50–2.80. That is plausible in LK and IN, less so in
the US. **"Learning limited" is an acceptable outcome for this test.** Do not
restructure ad sets to escape it — that resets learning and corrupts the only
data the test exists to produce.

## 3. Day one

**All four had to be built from scratch on dataset `2160446321210235`.** The
two that existed on the old pixel were lost with it on 2026-08-27 — see the
Business Portfolio note in section 1 — so there was nothing to carry over.

These two are **rebuilt, 2026-08-27**, both *Populating / Available for use*:

1. `Demo visitors (/try) - 180d` — people who visited specific web pages, URL
   contains `/try`, retention 180 days.
2. `All site visitors - 180d (lookalike seed)` — all website visitors, 180
   days. Not originally on this list; it is the broadest seed a lookalike can
   be built from, and the most useful audience available before the funnel
   events exist.

And these two the day their event first fires:

3. Lead but not CompleteRegistration.
4. CompleteRegistration but not Purchase.

**Why they have to wait:** Meta's rule builder offers only events the dataset
has already received. On a fresh dataset that is nothing at all, and typing
`Lead` into the event picker matches nothing. Waiting costs less than it looks
— a website custom audience is populated from pixel data Meta already holds,
back to the retention window, so the binding date is when the **pixel** went
live, not when the audience was created. What would cost something is the pixel
being dark.

A retargeting ad set becomes worth running once the first seed clears about a
thousand people. Before the first advert runs, snapshot a week of organic
baseline with the queries in section 6 — without it, ad-traffic quality and
ordinary site behavior are indistinguishable in the readout.

## 4. The test

$10–20/day for seven to fourteen days. **The deliverable is data, not ROAS.**

**Freeze rule: no changes to any funnel surface between launch and readout.**
Not the landing copy, not the nudge threshold, not the demo caps unless one is
actively refusing paid clicks. The activation work and the lander rewrite landed
before launch for exactly this reason.

## 5. Watch daily

Cost per Lead, and this query — the demo's refusal codes, which is where paid
clicks go to die silently:

```sql
select coalesce(refusal_code, '(none)') as refusal, count(*) as refusals,
       max(created_at) as last_seen
from funnel_events
where event = 'demo_refused' and created_at > now() - interval '1 day'
group by 1
order by 2 desc;
```

How to read it:

- `demo_day_global` — the deployment-wide daily ceiling has tripped, and every
  paid click for the rest of that day meets a refusal. **This silently burns the
  remaining budget.** Raise `ANON_TRY_GLOBAL_PER_DAY` whenever daily spend goes
  up, and keep it finite: it is the circuit breaker on an AI bill with no
  account behind it.
- `demo_ip_used` — with `ANON_COOKIE_SECRET` set, lifetime-per-IP refusals
  should be near zero. A rising count of these is the carrier-grade-NAT canary:
  many real people sharing one mobile IP, each refused because of the first.
- `demo_unavailable` — the demo itself is failing. That is an outage, not a cap.

The funnel log grows without bound. A periodic cleanup is one line, and the repo
already has the cron plus `CRON_SECRET` pattern if it ever deserves automating:

```sql
delete from funnel_events where created_at < now() - interval '180 days';
```

## 6. Readout and go/no-go

**Rows before 2026-08-31 are not comparable to rows after it.** Until that day
nothing filtered robots out of `/api/events`, and Meta's link fetcher runs
JavaScript, so it reached the beacon exactly like a student. The measurement
that showed it: one tap out of Instagram produced two real `/try` events and
eight more across four invented `anon_id`s in 2.7 seconds, every one of them
carrying the advert's `fbclid`. That is a five-to-one inflation of
`view_content`, all of it in the denominator of the first query below, and all
of it attributed. `lib/crawler.ts` now refuses them at the top of the route —
before the row and, more to the point, before the Conversions API relay.

So any baseline taken from older rows reads roughly five times pessimistic on
landing → demo, and the honest thing to do with a pre-launch snapshot is take it
fresh rather than reach back through the change. Two other subtractions belong
in the same note: rows 66–70 are synthetic, from the CAPI verification (one
`lead`, four `initiate_checkout`), rows 71–81 are the 2026-08-31 phone
run-through, and row 83 (`anon_id` `probe-human-0831`) is the control half of
the probe that proved the filter live in production — the same body sent a
second earlier under `facebookexternalhit` wrote nothing, which is the whole
demonstration. Row 82 is a real visit.

Four rate queries. Each groups by campaign and by the webview flag, because a
funnel that converts in Safari and dies inside Instagram's browser is a
different problem from one that is badly targeted, and the aggregate hides it.
Adjust the interval to the window being read.

**Landing → demo.**

```sql
select coalesce(utm_campaign, '(organic)') as campaign,
       coalesce(webview, false) as webview,
       count(*) filter (where event = 'view_content') as landed,
       count(*) filter (where event = 'lead') as demos,
       count(*) filter (where event = 'demo_refused') as refused,
       round(100.0 * count(*) filter (where event = 'lead')
             / nullif(count(*) filter (where event = 'view_content'), 0), 1) as pct
from funnel_events
where created_at > now() - interval '14 days'
group by 1, 2
order by landed desc;
```

**Demo → signup.** Per browser rather than per row, since the two events happen
on different pages:

```sql
with visitor as (
  select anon_id,
         bool_or(event = 'lead') as demoed,
         bool_or(event = 'complete_registration') as signed_up,
         bool_or(coalesce(webview, false)) as webview,
         min(utm_campaign) as campaign
  from funnel_events
  where anon_id is not null and created_at > now() - interval '14 days'
  group by anon_id
)
select coalesce(campaign, '(organic)') as campaign, webview,
       count(*) filter (where demoed) as demoed,
       count(*) filter (where demoed and signed_up) as signed_up,
       round(100.0 * count(*) filter (where demoed and signed_up)
             / nullif(count(*) filter (where demoed), 0), 1) as pct
from visitor
group by 1, 2
order by demoed desc;
```

**Signup → checkout.** Per account, and it reports the pricing surface's own
reach — how many new accounts ever saw a price at all:

```sql
with account as (
  select user_id,
         bool_or(event = 'complete_registration') as registered,
         bool_or(event = 'first_pack') as activated,
         bool_or(event = 'upgrade_shown') as saw_price,
         bool_or(event = 'initiate_checkout') as to_checkout
  from funnel_events
  where user_id is not null and created_at > now() - interval '30 days'
  group by user_id
)
select count(*) filter (where registered) as accounts,
       count(*) filter (where registered and activated) as reached_a_pack,
       count(*) filter (where saw_price) as saw_a_price,
       count(*) filter (where to_checkout) as clicked_to_checkout
from account;
```

**Checkout → paid.**

```sql
select coalesce(utm_campaign, '(organic)') as campaign,
       count(*) filter (where event = 'initiate_checkout') as checkouts,
       count(*) filter (where event = 'purchase') as purchases,
       round(100.0 * count(*) filter (where event = 'purchase')
             / nullif(count(*) filter (where event = 'initiate_checkout'), 0), 1) as pct
from funnel_events
where created_at > now() - interval '30 days'
group by 1
order by checkouts desc;
```

Calibrate all four against Events Manager before believing either source. They
will not match exactly and are not supposed to: ad blockers and webview cookie
partitioning cost the pixel events the first-party log still has, and Meta
models and attributes on top of what reaches it. Large divergence in the other
direction — Meta reporting conversions the log has no rows for — means
something is firing that this app did not fire.

**Gates:** demo completion rate, demo → signup, and any purchase at all.

**Decision rule.** If ViewContent → Lead on `/try` is under about 15% after five
or more days with a click-through rate at or above 1%, the next test is a 50/50
destination split of `/` against `/try` — not another round of copy surgery on
`/try`. Otherwise the biggest measured drop names the next sprint: activation,
the timing of the upgrade ask, or the pricing surface itself.

## 7. Deploy days before launch

Everything above ships days before the first advert runs. Retargeting audiences
accrue only while the pixel is live, so a pixel that goes up the morning of
launch starts every audience at zero and wastes the cheapest traffic the account
will ever have.

## 8. Before you fund the campaign

Four corrections to hold in mind on the morning the first campaign publishes.
None is a step; each is a number that will read wrong unless it is applied.

**Meta's Purchase value is the list price, not what was charged.** `Purchase`
is reported from the `subscription_created` webhook, and that payload carries
the plan and the customer but no amount — the charged total lives on the order
and on the invoice, which arrive under `order_created` and
`subscription_payment_success`, neither of which this app subscribes to. So
`lib/purchase.ts` sends `$7.99` for Pro and `$24.99` for Max, every time. While
`LAUNCH30` is live a first payment is 30% less than that (about `$5.59` and
`$17.49`), which means Meta's revenue and ROAS columns read roughly 1.4× high on
every discounted first purchase. Read real revenue in Lemon Squeezy; use the
Purchase column in Events Manager as a count, not a sum. Fixing it properly
means subscribing to an event that carries the total and reporting from that
instead, which changes the derived event id and was not worth doing blind
against a live webhook the day before spending.

**Subtract the baseline that was you.** Events Manager does not know which
events were QA, and neither does `funnel_events` until somebody reads the row
numbers. Before believing the first day's numbers, take these out:

- The five synthetic events from the CAPI verification — one `Lead` and four
  `InitiateCheckout` — which are rows 66–70 in `funnel_events` (section 6).
  Whether they also sit in the dataset's own counts, rather than only in the
  Test Events tab, depends on whether `META_TEST_EVENT_CODE` was set when they
  were sent; the first-party rows are there either way.
- The owner's own phone run-through on 2026-08-31 (rows 71–81), which
  consumed one `Lead` and one demo slot. That `Lead` is in Events Manager as a
  real one, and that phone's browser now holds a `stydra_try` cookie and has
  used its demo — a re-test from it is refused by design, not broken.

**Confirm `ANON_TRY_GLOBAL_PER_DAY` is still set.** The table in section 1
records it as `500`, applied 2026-08-25, and it was read back out of Vercel
Production on 2026-09-07 and still says `500` — the exact command, and why it
cannot print a secret, is in PRE-FLIGHT § 2. Re-read it before spending. Unset, the code falls back to 200 a day, and that
ceiling is one counter shared with organic traffic: once it is reached the demo
refuses everyone, paid and not, and every refusal after that is a click the
campaign paid for and a `demo_refused` row. `500` is the safe value — at a cent
or two per pack that is under ten dollars a day in the worst case, which is
why it is the circuit breaker and not a formality.

**Read section 6's subtractions with these, not instead of them.** Rows before
2026-08-31 still carry the robot inflation; rows 66–70 and 71–81 are the ones
above; row 82 is a real visit and row 83 is the probe control. Everything after
it was written with the filter live, so a burst of `view_content` rows sharing
one `fbclid` from then on is a robot the filter missed — and the thing to watch
for, since it is the one inflation nothing here subtracts.

**ViewContent now arrives twice, and that is one event, not two.** As of this
round `view_content` is in `CAPI_EVENTS` (lib/capi.ts) as well as
`PIXEL_EVENTS`, so the demo view is reported by the browser *and* by the
server. It was browser-only on the argument that the pixel reports ViewContent
most reliably — which is the opposite of true for this campaign, whose traffic
arrives almost entirely in Instagram's in-app webview with a partitioned cookie
jar, and whose landing page is exactly where `view_content` fires. Both halves
carry the id `track` mints and both send the name `ViewContent`, so Events
Manager folds them into one event with a deduplication badge, the same as Lead
and CompleteRegistration. Expect the ViewContent count to *rise* on the first
day this ships and expect that rise to be recovered reports rather than
double-counting: if the badge is missing, or the count roughly doubles rather
than filling in, the two halves have stopped agreeing on the id and that is a
bug, not a win.

**PageView is still browser-only, deliberately.** Meta's PageView is fired by
the pre-hydration snippet in lib/pixel-boot.ts as a bare
`fbq('track','PageView')` with no `eventID` — a script that runs before any
bundle has no id to give it. A server copy would therefore deduplicate against
nothing and report every landing twice, which would make cost-per-landing-page-
view read half what it is. Landing Page Views in Ads Manager are consequently
an undercount in the webview, and the honest denominator for a landing→demo
rate is the `page_view` rows in `funnel_events`, not Meta's number.

**The pricing step has no Meta event, and `upgrade_shown` is not it.** Between
CompleteRegistration and InitiateCheckout the ad account hears nothing, which
is a real gap — that is the step every account that did not buy stopped at.
`upgrade_shown` is *not* the signal to close it with: ten call sites fire it
(the dashboard, /settings, /profile, a pack page, /upload, the four upgrade
components, and /upgrade itself), so it means "a free account was shown a price
somewhere", which is very nearly every account that registers. Relayed, its
count would simply track CompleteRegistration's and the cliff would still
appear at InitiateCheckout — a number that answers nothing, permanently, since
a custom event cannot be removed from an ad account once sent. Narrowing it to
the pricing page needs a new name in the taxonomy and the db/funnel-events.sql
migration that comes with it, which is a change the owner has to run before a
deploy can rely on it.

Read the step here instead, where the answer is exact rather than modelled:

```sql
-- Free accounts shown a price, split by the screen that showed it, and how
-- many of them started a checkout. Last 7 days.
select coalesce(path, '(none)') as screen,
       count(*) filter (where event = 'upgrade_shown')     as shown,
       count(*) filter (where event = 'initiate_checkout')  as checkouts
from funnel_events
where created_at > now() - interval '7 days'
  and event in ('upgrade_shown', 'initiate_checkout')
group by 1
order by shown desc;
```

`screen = '/upgrade'` is the pricing page proper; the rest are walls and
nudges. A `shown` count on `/upgrade` near zero means accounts never reach the
pricing page at all, which is a routing problem; a healthy `shown` with almost
no `checkouts` means they reach it and refuse, which is a price-and-copy
problem. Those are different fixes, and Events Manager cannot tell them apart
at any spend this campaign will reach.
