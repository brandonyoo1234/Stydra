# What only you can do — ranked

This is the short list, in the order I would do it. `owner-items.md` is the
append-only record every wave writes to; **this file is the ranked read of it**,
and it is the one to work from. Nothing here is waiting on me: all of the code
for every item below is written, tested and on `main`. These are the doors I
cannot open.

**Three logins cover everything on this page.** You do not need any others, and
I never need your password for any of them:

| Login | What it unlocks here |
| --- | --- |
| Supabase → SQL editor (project `memora`) | items 1 and 2, and the read-only query in 6 |
| Vercel → Settings → Environment Variables (Production) | items 3, 5a |
| Lemon Squeezy → Products | item 4 |

Total time for items 1–4, which is everything that matters: **about 40 minutes**,
and 10 of it is the first three pastes.

---

## 1. Close the billing-link leak — Supabase SQL editor, 1 paste

Paste the whole of `db/public-profiles.sql` and run it. Idempotent; safe to run
twice; the file's own header tells you how to reverse it.

Until this runs, **any signed-in account can read every other account's
`customer_portal_url`** — Lemon Squeezy's signed link into that subscriber's
billing portal, which is the page where a subscription is cancelled — plus their
plan, subscription id, and which advert they arrived on. The open policy is
`using (true)` on a table the browser's publishable key can already reach.

The reason it is #1 is not that the exposure is large today (you have no paying
strangers yet). It is that it stops being fixable-in-private the moment you do.
Fix it while the blast radius is you.

The app is already deployed and reads through the view with a fallback, so the
order is safe: deploy first, then this. That is done.

After it runs, the header's three verification queries prove it — the last one
is the real proof: `GET /rest/v1/public_profiles?select=user_id,plan` must come
back `42703`.

## 2. Turn the retention measurement on — Supabase SQL editor, 1 paste

Take the `alter ... drop constraint / add constraint` block from
`db/funnel-events.sql` (it is also quoted in `owner-items.md`) and run it.

`funnel_events.event` has a CHECK list and an existing table keeps the list it
was created with, so **every `first_study`, `return_visit` and `checkout_intent`
row is being refused right now** with SQLSTATE 23514. (`checkout_intent` is the
signed-out press on `/upgrade` — a stranger with no account deciding the price
is worth it, which is the highest-intent click the site has. It joined the
taxonomy after this section was first written; the one paste covers all three,
so there is nothing extra to do.) Nothing breaks — the route logs
`[events] row dropped` and answers 204 — but nothing is recorded either.

This is the highest-value paste on the page and it is worth being blunt about
why. The single number that explains this business is *25 of 37 people who built
a pack never came back*, and I can only tell you that about the past, from a
join I ran by hand. Until this constraint is widened, **there is no measurement
of return at all going forward** — and return is the bottleneck, not the price.
Every retention change Wave 2 shipped is currently unmeasurable.

Rows land after the paste with no redeploy. A day later:

```sql
select event, count(*) from funnel_events
where created_at > now() - interval '2 days'
  and event in ('first_study','return_visit')
group by event;
```

Zero rows for both, with traffic in that window, means it did not take.

## 3. Show the price to everyone who builds a pack — Vercel, 1 line + redeploy

Set `NEXT_PUBLIC_UPGRADE_NUDGE_AT=1` in Production, then **redeploy** — it is
substituted at build time, so saving the variable alone does nothing.

It is `2` today: a free user sees the upgrade offer only after their *second*
pack of the month. Packs per person are 1→25 people, 2→9, 3→2. So the setting
hides the price from the 25 people who are the entire top of the funnel, and
**12 of 99 accounts have ever seen a price in this product's life.**

At `1`, everyone who builds a pack sees the offer once. Nobody has been
pressured — free is still 3 packs a month, unchanged.

Do not read anything into the fact that 0 of 12 bought. At a true 5–8%
conversion rate, 0 out of 12 happens about half the time. There is no conversion
rate to diagnose yet because there is no denominator; this item is how you get
one.

## 4. Create the yearly plan — Lemon Squeezy + Vercel, ~20 minutes

Create a **Pro yearly variant at $59.99/year**, copy its checkout link, and set
it as `NEXT_PUBLIC_CHECKOUT_PRO_YEARLY` in Vercel Production.

**Put "Pro" in the variant name.** The webhook resolves the plan from the
variant id when `LS_VARIANT_PRO` lists it and otherwise from the variant *name*
(`app/api/webhooks/lemonsqueezy/route.ts`), so a variant called "Annual" that is
not in that list answers 500 "Unrecognized plan variant" — the customer is
charged and never gets the plan. Either name works if you add the new id to
`LS_VARIANT_PRO`; the name is the one that needs no second env var.

This is not hypothetical. I read your production environment: **neither
`LS_VARIANT_PRO` nor `LS_VARIANT_MAX` is set**, so name-matching is the only
path your webhook has today — for the existing variants too.

The whole yearly path is written, tested and env-gated: the monthly/yearly
toggle, the "$5.00/month, billed yearly" figure and the 37% savings line all
stay hidden until that variable exists. $59.99 against $7.99×12 = $95.88 is the
37%.

Worth doing even with zero customers, because it is the only pricing lever that
raises the first sale's value instead of arguing about the price: a yearly buyer
is worth 7.5 monthly ones up front and cannot churn in month two.

---

## 5. Judgement calls — no wrong answer, and nothing breaks if you skip them

**5a. The never-made-a-pack email.** The reminder cron now sends a third
message: one nudge, once per account ever, to somebody who signed up in the last
14 days and never built a pack. It defaults **ON**. It is the only mail this app
sends to someone who has never used the product, and stydra.xyz bounced 5 of 7
on `550-5.7.1 very low reputation of the sending domain`.

To switch it off without a deploy: `REMINDER_NOPACK=0` in Vercel Production.
Unset, or anything other than `0`, means on.

It is gated four ways — no pack, never emailed before, not the signup day,
within 14 days of signup — so the 62-account backlog is **not** mailed. That is
deliberate: a mailshot to strangers who signed up months ago is exactly the
volume-without-signal that put the domain where it is.

There is no preview. `dryRun` is `!process.env.RESEND_API_KEY` and that key is
set in Production, so **hitting the cron URL sends real mail.** Read the counts
afterwards instead, from the run's JSON or the Vercel log: `withNoPack` is how
many got it; `noPackKnown: false` means the branch deliberately sat out that run
because the read of who owns a pack came back short.

**5b. The support address.** Your personal Gmail is the published support and
refund address, and the exposure has grown since I first wrote this: it was
`/privacy` and the three `/vs/*` pages, and it now also sits under the price on
all ten landing pages. That was the right fix — nine of those pages previously
gave a buyer no way to reach anyone at all — but it does mean a personal inbox
is now the support channel of a paid product on fourteen indexable surfaces.
It is one constant, in `components/CopyEmail.tsx`; tell me an address and I
change it in one edit, and no translation is affected. A
role address would be better — but **do not point it at stydra.xyz until that
domain's mail is verified as receiving.** A refund address that silently drops
mail is worse than a personal one, and that domain's mail is not healthy. This
is the one item where the obvious fix is the wrong move, which is why I left it.

**5c. Lemon Squeezy checkout copy.** The confirmation modal's title, message and
button should point back to stydra.xyz. Dashboard-only; no code is waiting on
it.

---

## 6. Read-only, whenever you are curious

The question the two new events will answer going forward can be asked about the
past today, with no code and no deploy:

```sql
select p.user_id, count(distinct p.id) packs, min(p.created_at)::date first_pack,
       min(s.studied_at)::date first_study,
       (select count(*) from card_progress c where c.user_id = p.user_id) ratings
from packs p left join study_sessions s on s.user_id = p.user_id
group by p.user_id order by packs, ratings;
```

A row with a `first_pack` and no `first_study` is somebody who built material
and never sat down with it. That is the drop-off the whole of Wave 2 aims at.

---

## 7. Two things to know, no action

- **`REMINDERS_AI` is dead code now.** The reminder subject line used to be a
  paid Haiku call, one per student per night, on the one message nobody is
  waiting for. It is written copy from the ten dictionaries now. If that
  variable is still set in Vercel it is inert; delete it whenever.
- **iOS installs keep the `start_url` they were installed with.** Home-screen
  launches from iPhones installed before the PWA tagging deploy stay untagged
  forever; Android picks it up on its own update check. So `utm_source=pwa`
  numbers are a floor, not a count, for the first few months.
- **One flag on your own account.** Subscription `2483027`, on your school
  account, has never expired. You may still be billing yourself $7.99/month.
- **Do not rotate `CRON_SECRET` casually.** `UNSUB_SECRET` is not set in your
  production environment, and the unsubscribe signer falls back to
  `CRON_SECRET` — so every unsubscribe link in every reminder already sent is
  signed with it. Rotate it and those links stop verifying, and a broken
  unsubscribe gets answered with the Spam button, on a domain that cannot
  afford another complaint. If you ever want to rotate it, set `UNSUB_SECRET`
  to the *current* `CRON_SECRET` value first, then rotate: the verifier
  accepts both keys, so old links keep working.

---

*Ranking rationale, so you can disagree with it:* 1 is first on risk, not size.
2 is first on value — it is the only item that changes what you can learn. 3 is
first on effort — one line, one redeploy, and it is the only exposure lever left
that needed nothing from me. 4 is the only item that changes revenue per sale
rather than the number of sales, which matters because at your volume the number
of sales is not yet measurable.
