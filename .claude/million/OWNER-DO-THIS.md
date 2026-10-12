# What only you can do — ranked

This is the short list, in the order I would do it. `owner-items.md` is the
append-only record every wave writes to; **this file is the ranked read of it**,
and it is the one to work from. Nothing here is waiting on me: all of the code
for every item below is written, tested and on `main`. These are the doors I
cannot open.

> **2026-09-28: items 2, 7 and 8c are DONE** (done in your signed-in Lemon
> Squeezy tab, and Vercel by CLI). The store charges what the site says: Pro $19.99/mo
> (variant 1771486), Max $39.99/mo (1771147), and a new **Pro Yearly
> $149.99/yr (1771492)**. There are no trials, LAUNCH30 is 30% off the first payment, and the descriptions
> are corrected. The confirmation button goes to `https://stydra.xyz/?upgraded=1`.
> Vercel Production now has `NEXT_PUBLIC_CHECKOUT_PRO_YEARLY`, `LS_VARIANT_PRO=1771486,1771492` and
> `LS_VARIANT_MAX=1771147`. It was redeployed, and /upgrade leads with yearly ($12.50/mo, or $104.99
> for the first year with LAUNCH30). **Still yours in Lemon Squeezy: 2b, the tax form (the first
> sale is not paid out without it), and 5, cancelling sub 2483027.**

> **2026-09-28, later: you reported the rest done** (the tax form 2b, sub 2483027, and
> the in-Instagram "open in Chrome/Safari" device test). **Decided for you: Max
> keeps unlimited cards per pack; there is no clamp.** Max is sold on "Unlimited
> flashcards per pack", so capping it at 40 would break that claim on a
> $39.99 plan. Live Max packs already stop by themselves at 34–41 cards, because
> the material and `max_tokens` 8000 bound them. Every Max pack measured
> (w29–w31) ended cleanly, at roughly $0.10–0.15 each, and the /terms
> fair-use line covers abuse. The real problem at high counts is cards that ask
> two things, and w32's one-question rule addresses that directly.
> Revisit only if a Max pack is seen truncating (`[generate] answer hit
> max_tokens` in the Vercel logs), or if Max generation spend passes about
> $5 per subscriber per month.

**Three logins cover everything on this page.** You do not need any others, and
I never need your password for any of them:

| Login | What it unlocks here |
| --- | --- |
| Supabase → SQL editor (project `memora`) | items 1, 3, 3b, 6, and the read-only query in 9 |
| Vercel → Settings → Environment Variables (Production) | items 4, 7, 8a, 8b, 8f |
| Lemon Squeezy → Products & Subscriptions | items 2, 2b, 5, 7, 8c |

Total time for items 1–5, 2b and 3b included, which is everything that
matters: **about an hour**, and 10 minutes of it is the first three pastes.

> **2026-09-25: the four Supabase pastes (items 1, 3, 3b, 6) are one file now.**
> Idempotent, in a safe order, and it ends with a query whose 5 rows should all
> say `true`: `scratchpad/owner-paste-2026-09-25.sql` from the session that wrote
> it — every statement in it is the one quoted under its item below, so pasting
> the items one by one is the same thing. The project in the dashboard is named
> **Stydra** (org "Memora"), branch **main**. Supabase warns about the `drop`
> statements; that is the old CHECK and the open profiles policy being replaced.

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

## 2. Make the store charge what the site says — Lemon Squeezy, ~10 minutes

Change the **Pro** variant to **$19.99/month** and the **Max** variant to
**$39.99/month**. In the same screen, rewrite the text buyers see at checkout:
set the product description and the Pro variant description to "Unlimited study
packs, 25 flashcards per pack, unlimited AI tutor, 40 photo solves a month,
deep-dive articles." Set the Max variant description to "Everything in Pro,
plus unlimited flashcards per pack, unlimited photo solves, audio recaps and
the highest usage limits." Today both say Pro is "10 packs per month", which
contradicts every page of the site. Change nothing else. Keep the same products
and variant ids, and **do not rename the variants**: `LS_VARIANT_PRO`/`MAX` are
unset, so the webhook finds the plan by the words "Pro"/"Max" in the variant
name. That way the webhook keeps resolving them and no existing subscription
changes plan.

**Still not done, verified 2026-09-25 ~15:20 UTC:** the public checkout page charges $7.99 (Pro) and $24.99 (Max) and describes Pro as "10 packs per month, 25 flashcards per pack…", while the site, since w23, says "Pro has no pack limit" at the wall, the nudge and the home banner.

**Why the number moved.** `.claude/million/w5/ECONOMICS.md` is the long version;
the short one is a single sentence from it: *at $7.99 a subscriber can carry at
most about $21 of acquisition cost, and Meta has so far cost $46 to produce a
single registration.* $1M ARR at $7.99 is 10,430 subscribers and 834 net-new
every month forever. At $19.99 it is **4,169** and the allowable CAC is **$59**.

This is not a revenue increase and I want to be honest that it is not. **Nobody
has ever paid either price.** What changes is what you are allowed to spend to
find the first customer — the difference between an impossible CAC target and a
merely hard one. The risk it carries is real too: $19.99 is above Quizlet Plus,
and if price were the thing stopping people, this makes it worse. The measured
evidence says price is not the thing stopping people — 25 of 37 people who
built a pack never came back, and only 12 accounts in this product's life have
seen a price at all.

**Max at $39.99 is not aesthetic.** If one account hit every route's fair-use
cap in the same month, English content, Max's model spend would be about $96
and Pro's about $38. (It was $84 and $30 until w24 raised the pack ceilings to
70 and 140 so that "no pack limit" holds for a student; see 8d.) Non-English
packs or chat at its absolute ceiling would push that higher. After Lemon
Squeezy's 5% + $0.50, Max nets $37.49 and Pro $18.49. So both plans are
underwater only at a ceiling that no account has come within a fraction of,
and the earlier $36.40 counted only the three routes that were cut (grade,
chat, extract). Revisit when the first Max subscriber pays, or when any account
passes 50% of two route caps in one month. The levers then are two, not one:
`FAIR_USE_HEADROOM.max = 4` in `lib/plan.ts` halves every Max route except
packs and YouTube, which set their own (Max ceiling about $61), and
`LIMITS.generate.paidPerMonth` in `lib/rate-limit.ts` sets Max's packs — at 80,
the lowest that stays above Pro's 70, the ceiling is about $50.

**LAUNCH30 still applies**, so a first month is $13.99 for Pro and $27.99 for
Max. Those are the figures the site prints and the figures the Meta pixel
reports, so the moment you change the variants the two sides agree again.

If you want to overrule the number, tell me any figure and I move it — it is one
constant in `lib/plan.ts` and ten dictionaries, one edit, about five minutes.
What I would not do is leave the store and the site disagreeing for long.

## 2b. Sign the tax form — same login, ~5 minutes

You are already in Lemon Squeezy for item 2, so do this in the same sitting.

On 2026-09-15 Lemon Squeezy mailed you twice, 52 minutes apart: *"We're unable
to process payouts for **Followup.ai**… your tax form hasn't been signed yet"*
and the same sentence for **Skin Routine AI**. Neither of those is Stydra. But
that form is signed once per **seller**, not once per store, and two stores on
the account were flagged within the hour — so the safe reading is that Stydra is
behind the same unsigned form and has simply never been mailed about it, because
it has never had a payout to make.

**Why it is worth five minutes before you have a customer rather than after.**
The money path is proven to work up to the webhook: checkout → Lemon Squeezy →
webhook → plan granted has run in production, and two `customer_portal_url`
rows exist that nothing but that route could have written. What that proof does
not cover is the hop after it. A sale that is collected, grants the plan, and
then sits unpaid is not a working money path — it is a working product with the
money stopped one step short of your bank. Finding that out from your first
real customer is the expensive way to find it out.

**Two clicks.** Settings → Payouts, and check whether the **Stydra** store shows
the same paused banner — that is the one thing on this page I inferred rather
than saw, and it is the cheapest possible thing to confirm. Then complete and
sign the form. Payouts resume automatically once it verifies.

**This one is yours alone and will stay that way.** It is a government tax form
— W-8BEN or W-9 — asking for your legal name, address and taxpayer
identification number. I will not type that into a form for you under any
instruction, including yours, and you should be suspicious of anything that
offers to.

## 3. Turn the retention measurement on — Supabase SQL editor, 1 paste

Take the `alter ... drop constraint / add constraint` block from
`db/funnel-events.sql` (it is also quoted in `owner-items.md`) and run it.

> **Verified 2026-09-25 against production, read-only: it is worse than this
> section says.** The live CHECK still admits only the **original ten** events,
> so seven have never landed a single row in the table's life —
> `signup_submitted`, `demo_sample`, `share_created`, `share_saved`,
> `first_study`, `return_visit` and `checkout_intent`. All-time, the table holds
> page_view 266, view_content 106, upgrade_shown 39, complete_registration 13,
> initiate_checkout 10, first_pack 7, demo_refused 6, lead 6, purchase 1 (our own
> test) and nothing else. Any "nobody tried the sample" or "nobody came back"
> read of this table so far was reading a refusal, not a behaviour.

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

## 3b. Let the quiz and the tutor read the notes — Supabase SQL editor, 1 paste

Paste the whole of `db/pack-source-text.sql` and run it. Expect `Success. No
rows returned`. No deploy, no env var, no code change — the code that writes and
reads the column has been on `main` since Wave 2 and is waiting for it. Safe to
run twice.

**What it unlocks.** Today a student pastes a lecture, it becomes a pack, and
the lecture is thrown away — nothing stores it. So the quiz writes its questions
from ten cards, and the tutor answers from the cards of the packs it was handed,
at most 12 packs × 15 cards. A card is one idea; the reason somebody pasted six
thousand words is that there were more ideas in them than fit on cards. After the
paste, a new pack keeps the notes it was built from (up to 80,000 characters,
the same cap `/api/generate` accepts), and both the quiz and the tutor on that
pack read the document instead of 10–25 cards. That is the difference between
this product and pasting the same notes into a free chatbot.

**Why it is raised to here.** It has sat in `owner-items.md` as "optional,
nothing is waiting on it" since 2026-09-18, and that was true of the code but not
of the students: **only packs saved after the paste carry notes, and packs saved
before it never will** — the text was never kept, so there is nothing to
backfill. Every day it waits is a day of packs that will answer from their cards
for the rest of their life. Same login as items 1 and 3, thirty seconds.

**Check it took.** Straight away every row is null, which is correct:

```sql
select count(*) as packs, count(source_text) as with_notes from public.packs;
```

Build one pack from `/upload` or `/notes`, run it again, and `with_notes` should
be 1. If it stays 0, run `notify pgrst, 'reload schema';` on its own.

**To undo:** `alter table public.packs drop column source_text;` — the app goes
back to the cards on its own, no deploy.

**Then tell me, because the site copy can change back.** On 2026-09-24 every
line that said the tutor "knows your notes" or has "read your material" was
changed, in all ten languages, to say it knows your cards — because that is what
it does today. Once the column exists that stops being the whole truth, and
"the tutor knows your notes" can be restored for packs made from then on. It is
held by `tests/claims-match-product.test.ts`, which refuses those claims for as
long as `lib/pack-source.ts` says the column does not exist in production; the
change that restores the copy rewrites that sentence and deletes the one test
line that names it, and nothing else has to be unlocked. Two claims stay as they are even then: Recall Mode grades against
the answer on the card, and the "why you got it wrong" explanation is written
from the cards — neither reads the notes, with or without the column.

## 4. Show the price to everyone who builds a pack — Vercel, 1 line + redeploy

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

Worth doing *after* item 2, not before: the point of it is to get a denominator,
and a denominator collected across a price change measures two things at once.

## 5. Cancel subscription 2483027 — Lemon Squeezy, 2 minutes

It sits on your own school account, was created by the 2026-08-30 self-test,
and has never expired. **It may still be billing you $7.99/month.**

It is the only confirmed money *leaving* for Lemon Squeezy in the whole of the
economics audit, and it is one of the three `plan='pro'` rows that make the
database look like it has customers. Cancelling it is worth $95.88 a year and a
paid-plan count that means what it says. Three separate agents flagged it
independently, which is usually a sign something is actually there.

Comp yourself with the `comped` path instead if you want the plan on that
account — it costs nothing and does not show up as a sale.

## 6. Turn the share counter on — Supabase SQL editor, 1 paste

```sql
alter table packs add column if not exists share_opens integer not null default 0;
```

Safe to run twice. No index: it is read one row at a time by `share_id`, which
is already how the pack behind a link is found.

Until it runs the counter is dark and **nothing on any screen changes**. After
it, a shared link starts telling its sender how many times somebody else opened
it — the one number that turns sharing from a favour into a reason to share
again. Existing packs start at 0 and 0 is not drawn, so nothing claims a
history it does not have. Nothing else in the app writes this column, which is
also what makes any number in it evidence that the feature ran.

## 7. Create the yearly plan — Lemon Squeezy + Vercel, ~20 minutes

Create a **Pro yearly variant at $149.99/year**, copy its checkout link, and set
it as `NEXT_PUBLIC_CHECKOUT_PRO_YEARLY` in Vercel Production. ($149.99 against
$19.99×12 = $239.88 is the 37% the card already claims, and $12.50/month is the
figure it prints.)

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
toggle, the "$12.50/month, billed yearly" figure and the 37% savings line all
stay hidden until that variable exists.

**It dropped from 4 to 7 on the strength of the audit, and you should know why.**
A year collected up front is $141.49 net against $18.49 a month, which breaks
even at **7.97 months** of monthly lifetime. It is worth having only if monthly
churn runs above about 12%, and it costs 37% of ARR per subscriber who would
have stayed anyway — the $1M headcount goes from 4,169 to 6,670. With zero
customers there is no churn number, so this is a bet, not a calculation. It is
still worth building because a yearly buyer cannot churn in month two and a
first sale worth $141 is a different kind of evidence than one worth $18.

---

## 8. Judgement calls — no wrong answer, and nothing breaks if you skip them

**8a. The never-made-a-pack email.** The reminder cron now sends a third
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

**8b. The support address.** Your personal Gmail is the published support and
refund address, on fourteen indexable surfaces: `/privacy`, the three `/vs/*`
pages, and under the price on all ten landing pages. Nine of those pages
previously gave a buyer no way to reach anyone at all, so the spread was the
right fix — but it does mean a personal inbox is the support channel of a paid
product.

**You can now move all fourteen with one Vercel variable.** Set
`NEXT_PUBLIC_SUPPORT_EMAIL` in Production and redeploy; `lib/support.ts` reads
it and falls back to `brandonyoo3147@gmail.com`, so unset, nothing changes and
nothing is waiting on you. There is no `.env.example` in the repo, so this line
is the only record that the variable exists.

**Do not point it at stydra.xyz unless that address is an inbound mailbox or a
forwarder.** Outbound mail from that domain is dead on reputation — five of
seven bounced `550-5.7.1` with DKIM/SPF/DMARC all correct. A refund address that
cannot reply is worse than a personal one that can.

**8c. Lemon Squeezy checkout copy.** The confirmation modal's title, message and
button should point back to `https://stydra.xyz/?upgraded=1`. Dashboard-only; home already reads
it.

**8d. What a Sinhala subscriber costs — open, and yours to decide.** A pack
written in Sinhala may run to 3.9× English's output before it is cut off, so
the most expensive one costs about $0.54 against English's $0.19. w24 raised
the pack ceiling from 30 a month to 70 on Pro and 140 on Max, so that "no pack
limit" is true for a student who builds two packs a day. In English a
subscriber at that ceiling still costs less than their first month pays. In
other languages they can cost more:

- A Sinhala Pro subscriber at the 70-pack ceiling costs **$37.76**, twice the
  $18.49 a month nets. Max at 140 is $75.52 against $37.49.
- German, Japanese, Korean and Hindi are over the net too. Spanish, French,
  Portuguese and Chinese are over the $13.99 first payment and under the net.
- At the old 30-pack ceiling Sinhala Pro was about $16, under the net. The
  price rise had fixed this by accident; the higher ceiling undid it.

Notes pasted in a dense script (Sinhala, Korean, Chinese) raise every one of
those again on the input side, by about 15 cents a pack. No account has come
near any ceiling, so this is tail risk, not spend. The choices: leave it and
revisit when the first non-English subscriber pays; a shorter pack for dense
scripts (capping output at 16,000 tokens takes Sinhala Pro to about $21.80,
still over the net, and is a shorter pack rather than the same pack cheaper,
which is why I have not shipped it blind); or a locale-aware price, which is a
Lemon Squeezy variant and yours to make. Lowering the ceiling is not on the
list: under 60 packs a month, "no pack limit" stops being true. The full table
is the comment on `LIMITS.generate` in `lib/rate-limit.ts`.

**8e. A classroom tier, when a teacher says yes.** $1M ARR is 926 classrooms at
$90/month against 4,169 individuals, and the allowable CAC per classroom is
about **$528** — the only lever in the whole audit that makes $1M a number a
one-person company could plausibly reach. It needs a new Lemon Squeezy product
*and* a schema migration, and the measured evidence for classroom demand is
currently zero. **Do not let me build it until one teacher has said yes.** If
one ever does, that conversation is worth more than everything else on this
page.

**8f. The free demo's daily ceiling.** `ANON_TRY_GLOBAL_PER_DAY` is `500` in
Production. A real demo costs one to three cents, but a script that asks for
Sinhala and sends the heaviest paste the demo reads makes each one cost about
seven, so a deliberate drain at 500 is about **$36 a day** (about $51 before the
demo's `max_tokens` was capped at 3,000 on 2026-09-25). At ~4 visitors a day
with the ads paused, real spend is cents, so **leaving it at 500 is fine.** If
you want that worst case under ~$11 while the ads are off, set it to `150` in
Vercel Production and redeploy — and raise it back before the next campaign,
because once the ceiling is reached the demo refuses paid clicks too.

---

## 9. Read-only, whenever you are curious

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

### Ask the nightly reminder job what it would do tonight

New, and the first safe way to do this. The daily cron is the retention engine
and it has never been possible to look at it: it reports in detail to Vercel
Cron, into a runtime log nobody reads, and the only other way to run it was to
curl it — which sends real mail to real students. So "is any of this reaching
anybody" has gone unanswered for the whole life of the feature.

`?preview=1` rehearses tonight's run and performs none of it. No email, no
push, no `last_reminder_sent`, no pruning of dead push endpoints, and not even
the `fbclid` scrub. Copy `CRON_SECRET` out of Vercel → Settings → Environment
Variables (it is already there; you are not creating anything):

```bash
curl -s -H "Authorization: Bearer PASTE_CRON_SECRET_HERE" \
  "https://stydra.xyz/api/cron/reminders?preview=1" | python3 -m json.tool
```

**What to look at, in order.**

- `users` — every account. `withDue` — how many have a card due tonight. If
  `withDue` is 0 or 1, nothing below it matters and the answer is that the
  engine has nobody to talk to yet, which is the diagnosis we already have.
- `wouldEmail` — the list of who would be written to, and which of the three
  messages each would get (`due`, `activation`, `nopack`). Ids are truncated to
  eight characters; no addresses appear.
- `skippedNoDue` vs `held` vs `firstContact` — the first is "nothing is due",
  the second is the engagement gate holding mail back from a student who went
  quiet, the third is the one-per-account exemption firing.
- `pushConfigured` — **true or false is worth knowing on its own.** False means
  this deployment cannot push at all, and push is the channel that exists
  because the mail domain's reputation is spent. `pushSubscribed` is how many
  accounts have ever granted it, and `pushWouldSend` is how many would get one
  tonight.

Paste the whole thing back to me and I can read the retention engine's state
without guessing at it, which is not something I have been able to do before.

---

## 9b. Find out what spent the AI credit, then fence the next top-up — ~15 minutes

The Anthropic balance ran out and nobody can say whether a student, a script or
our own laptop experiments emptied it. If it was an account, it empties the next
top-up too. So look before you pay.

The command needs the Supabase service key, and this laptop does not have it:
`.env.local` holds the address and the publishable key only. Keep it that way,
because every agent that works in this folder reads that file. Copy the key from
Supabase, Project Settings, API keys, `service_role`, and hand it to one
terminal window. From the project folder:

```
read -s SUPABASE_SERVICE_ROLE_KEY
export SUPABASE_SERVICE_ROLE_KEY
npm run ai-spend
npm run ai-spend -- --days 7
```

After the first line, paste the key and press Enter; nothing shows as you paste.
It is in no file and not in the shell's history, and it is gone when you close
the window. Run without it and the command prints these same steps and stops.

It only reads. It prints calls and estimated dollars by day and by route, the
ten accounts that cost the most (user ids, never emails), and any day whose paid
calls stop dead, which is what an empty balance looks like from our side. Each
line has two figures: every call priced as an ordinary one, and every call
priced at the most the route allows. No row records its tokens, so the truth is
between them.

The same question in the Supabase SQL editor, without the prices:

```sql
select date_trunc('day',created_at) d, route, user_id, count(*)
from api_usage
where created_at > now() - interval '30 days'
group by 1,2,3 order by 4 desc;
```

How to read it:

- **One user id far above the rest** is an account. Paste me the id and I will
  look at what it did; you can find the person under Authentication, Users.
- **`generate:void` rows in a pile** are packs that were paid for and never
  delivered, which is what a loop looks like.
- **The Anthropic console shows more spend than the report's larger figure.**
  The difference is not a student. Experiments and evals run from this laptop
  use the same key and write no row, so the ledger cannot see them. That is the
  2026-09-24 outage again.

Then, before or with the top-up:

1. **Anthropic console, Billing.** Turn on auto-reload with a small amount and a
   threshold, and turn on the low-balance email. An empty balance takes every AI
   screen down at once and tells nobody.
2. **Anthropic console, Workspaces.** Make a second workspace for local work,
   give it its own spend limit, create a key in it and put that key in
   `.env.local` in place of the production one. Then an experiment can only
   empty its own allowance. Leave the Vercel key alone.
3. **Supabase, Authentication.** Check that "Confirm email" is on and that
   anonymous sign-ins are off, and set the sign-up rate limit low (a handful an
   hour per address is plenty at today's traffic). Every free account comes
   with its own monthly allowance of model calls, so the bound on a script is
   how many accounts it can make.
4. **CAPTCHA on sign-up: ask me first.** Supabase can require one, but the
   sign-up form has to send its token, and today it does not. Switched on by
   itself it would refuse every new account.

---

## 10. Things to know, no action

- **`REMINDERS_AI` is dead code now.** The reminder subject line used to be a
  paid Haiku call, one per student per night, on the one message nobody is
  waiting for. It is written copy from the ten dictionaries now. If that
  variable is still set in Vercel it is inert; delete it whenever.
- **iOS installs keep the `start_url` they were installed with.** Home-screen
  launches from iPhones installed before the PWA tagging deploy stay untagged
  forever; Android picks it up on its own update check. So `utm_source=pwa`
  numbers are a floor, not a count, for the first few months.
- **Do not rotate `CRON_SECRET` casually.** `UNSUB_SECRET` is not set in your
  production environment, and the unsubscribe signer falls back to
  `CRON_SECRET` — so every unsubscribe link in every reminder already sent is
  signed with it. Rotate it and those links stop verifying, and a broken
  unsubscribe gets answered with the Spam button, on a domain that cannot
  afford another complaint. If you ever want to rotate it, set `UNSUB_SECRET`
  to the *current* `CRON_SECRET` value first, then rotate: the verifier
  accepts both keys, so old links keep working.
- **The hidden monthly ceilings got smaller and nobody will notice.** Grading
  went from 2,000 a month to 400, the tutor from 300 turns to 150, scanned-PDF
  extraction from 90 to 30 on Pro. Those are 13 graded cards, 15 tutor turns
  and one scanned PDF a day — above anything anyone has ever done here, and
  the old numbers were $12, $17 and $8 a month of exposure per subscriber
  against $7 of revenue. If a real power user ever appears and hits one, that
  is a good problem and I will raise it that week.
- **Two numbers in the audit are assumptions, not readings.** The Anthropic
  model prices come from a table cached 2026-06-24, and the Lemon Squeezy fee
  (5% + $0.50) was never read off a settlement. A 2× error in either moves
  every per-pack figure — and changes nothing about item 2, which rests on
  ₩70,028 of ad spend you paid in won and a price tag we set ourselves.

---

*Ranking rationale, so you can disagree with it:* 1 is first on risk, not size.
2 is first on consequence — it is the only item that changes whether the
business can arithmetically work, and the only one where the site is currently
saying something the store does not do. 3 is first on value: it is the only item
that changes what you can *learn*. 3b rides with 3 — same editor, same
sitting — and is the only item whose cost of waiting can never be recovered: a
pack saved before it has no notes behind it, for good. 4 is first on effort, and
sits after 2 on purpose so the denominator it collects means one thing. 5 is the cheapest
certain win on the page. 6 and 7 are real but neither is load-bearing.
