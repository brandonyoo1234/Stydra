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

Still outstanding, and owner-only: **a payment method on ad account
`943554044723985`** (Ads Manager → Billing → Payment settings). Nothing can
spend until it is there.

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
| `zh` | Chinese | TW, SG, MY |
| `fr` | French | CA (Québec), MA, SN — **not the EEA** under Posture A |
| `de` | German | **EEA-only in practice — do not run it under Posture A** |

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
