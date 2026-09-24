# Owner items discovered during the marathon — the append-only record

> **Read `OWNER-DO-THIS.md` instead if you are here to do something.** That file
> is this one ranked: the same items, in the order worth doing, deduplicated,
> with the three logins that cover all of them. This file is the raw log each
> wave appends to, in the order the waves found things — which is not the order
> you should work in. Waves append at the bottom; the ranked file is rewritten
> whenever the ranking changes.

*(The original standalone security entry that was here is the same item as the
Wave 1 batch 2 one below — one paste, not two.)*

## From Wave 1 batch 2 (integration, 2026-09-18)

- [SECURITY, 1 paste — do first] Supabase SQL editor: run `db/public-profiles.sql`.
  Now shipped to production on `main`, so the code is ready; until the migration
  runs the open "Public profiles are viewable by authenticated users" policy is
  still live and every signed-in account can read every other user's Lemon
  Squeezy customer-portal link, plan, subscription id and ad attribution.
- [REVENUE, Lemon Squeezy + Vercel] Create the Pro yearly variant ($59.99/year,
  the name must contain "Pro"), copy its checkout link into
  `NEXT_PUBLIC_CHECKOUT_PRO_YEARLY` in Vercel. Until then the yearly toggle,
  the "$5.00/month billed yearly" figure and the 37% savings line stay hidden —
  all of it is written, tested and env-gated (million/w1-G).
- [Lemon Squeezy, copy] Confirmation modal title/message/button pointing back to
  stydra.xyz (monetization#8), and the price/discount strategy call (market#8).
  Both are dashboard-only; no code change is waiting on them.

## From the /upgrade defect fix (2026-09-18, commit adb34db)

- [GROWTH, Vercel, 1 line, no code] Set `NEXT_PUBLIC_UPGRADE_NUDGE_AT=1` and
  redeploy. It is build-time substituted, so it needs a redeploy, not just a
  save. Today it is 2: the upgrade offer is shown only after a free user's
  second pack of the month, and the funnel data says 12 of 99 accounts have
  ever seen a price. At 1 every free user who builds a pack sees the offer.
  This is the one exposure lever left that needs no code from me.
- [TRUST, 1 hour of your time] The site publishes your personal Gmail as the
  support and refund address on `/privacy` and the three `/vs/*` pages, all of
  which are indexable. A role address (support@ or hello@ on a domain whose
  mail you actually receive) would be better — but do NOT point it at
  stydra.xyz until its mail is verified as receiving: a refund address that
  silently drops mail is worse than a personal one. This is why I did not swap
  it myself.

## From Wave 2 area V (measurement, 2026-09-18, branch million/w2-V)

- [MEASUREMENT, 1 paste — required, or the work is inert] Supabase SQL editor:
  re-run the alter block of `db/funnel-events.sql` once million/w2-V is on
  `main`. `funnel_events.event` has a CHECK list, an existing table keeps the
  list it was created with, and until this runs every `first_study` and
  `return_visit` row is refused with SQLSTATE 23514, logged by
  `app/api/events/route.ts` as `[events] row dropped` and answered 204 — so
  nothing on screen breaks and nothing is recorded either. After the paste rows
  land with no code change and no redeploy. Idempotent; safe to run twice.

  ```sql
  alter table funnel_events drop constraint if exists funnel_events_event_check;
  alter table funnel_events add constraint funnel_events_event_check check (event in (
    'page_view', 'view_content', 'lead', 'complete_registration',
    'initiate_checkout', 'purchase', 'upgrade_shown', 'demo_refused',
    'demo_sample', 'signup_submitted', 'claim_lost', 'first_pack',
    'share_created', 'share_saved', 'first_study', 'return_visit'
  ));
  ```

  Take the text from the merged `db/funnel-events.sql` rather than from here if
  another wave adds a name after this was written — the file and the code are
  held together by `tests/funnel-log.test.ts`, this copy is not.

  Check it worked, a day after the deploy:
  ```sql
  select event, count(*) from funnel_events
  where created_at > now() - interval '2 days' and event in ('first_study','return_visit')
  group by event;
  ```
  Zero rows for both, with traffic in the same window, means the constraint was
  not re-run (or the deploy has not landed). Expect roughly one `return_visit`
  per active account per day.

- [MEASUREMENT, read-only, optional] The "how many who built a pack ever
  studied it" question the two new events will answer going forward can be
  asked about the past today, without any code:
  ```sql
  select p.user_id, count(distinct p.id) packs, min(p.created_at)::date first_pack,
         min(s.studied_at)::date first_study,
         (select count(*) from card_progress c where c.user_id = p.user_id) ratings
  from packs p left join study_sessions s on s.user_id = p.user_id
  group by p.user_id order by packs, ratings;
  ```
  A row with a `first_pack` and no `first_study` is an account that built
  material and never sat down with it — the drop-off Wave 2 is aimed at.

- [NOTE, no action] iOS keeps the `start_url` captured at install, so home-screen
  launches from iPhones installed before this deploy stay untagged forever;
  Android picks the new one up on its own update check. The `utm_source=pwa`
  numbers are therefore a floor, not a count, for the first few months.

- [REMINDER CRON, env, optional — nothing breaks if you skip it] The cron now
  sends a third message: a once-per-account-ever nudge to somebody who signed
  up inside the last fortnight and never built a pack. It is the only mail this
  app sends to a person who has never used the product, and stydra.xyz's
  delivery reputation is still poor, so there is a switch. Default is ON — no
  env var needed. To turn it off without a deploy, add in Vercel → Settings →
  Environment Variables (Production):
  ```
  REMINDER_NOPACK=0
  ```
  Nothing else reads it. Unset, or any value other than `0`, means on.

  Two things to know before you decide. It is capped by
  `profiles.last_reminder_sent`, which is written on every successful send, so
  an account can receive it at most once for the life of the account and there
  is no counter to drift. And it is bounded to accounts created inside the last
  14 days, so it will NOT go out to the backlog of older accounts — deliberately,
  because a mailshot to strangers who signed up months ago is exactly the
  volume-without-signal that put the domain where it is.

  There is no way to preview this in production. The cron is in dry-run only
  when `RESEND_API_KEY` is unset (`const dryRun = !process.env.RESEND_API_KEY`),
  and it is set in Production, so hitting the URL there SENDS. Read the counts
  after the fact instead, from the run's JSON or the Vercel log line for it:
  `withNoPack` is how many got it, and `noPackKnown: false` means the branch was
  off for that run on purpose — the read of who owns a pack came back short, and
  guessing there sends "make your first pack" to somebody who has a shelf of
  them. If you want a real preview first, set `REMINDER_NOPACK=0`, watch one
  night's `withNoPack` stay at 0, then remove it.

- [REMINDER CRON, no action, FYI] `REMINDERS_AI` is gone from the code. The
  reminder subject line was a paid Haiku call, one per student per night, on the
  one message nobody is waiting for; it is now written copy from the ten
  dictionaries. If that variable is still set in Vercel it is inert and you can
  delete it whenever you like.

## From Wave 2 area T (grounded quiz and tutor, 2026-09-18, branch million/w2-T)

- [QUALITY, 1 paste — optional, nothing is waiting on it] Supabase SQL editor:

  ```sql
  alter table public.packs add column if not exists source_text text;
  ```

  Safe to run at any time, including before million/w2-T is on `main`, and safe
  to run twice. One `add column if not exists`, no lock worth the name, no
  policy change, and the app is correct on both sides of the moment you run it.
  The whole file — the same statement plus `notify pgrst, 'reload schema';` and
  a verify query — is `db/pack-source-text.sql`, and the long version of this
  note is in HANDOFF-CONVERSION.md under "Optional — db/pack-source-text.sql".

  What it buys: today a student pastes a lecture, the generator turns it into a
  title, a study guide, key concepts and cards, and the lecture is dropped —
  the browser held it in a textarea and the textarea went with the tab. So the
  quiz writes ten questions about ten cards, and the tutor answers "what did the
  lecture say about X" out of what it knows about X in general. The cards are a
  lossy summary by construction. With the column, both read the document.

  What happens if you never run it: nothing. `lib/pack-source.ts` asks for the
  column, recognises the one error that means "no such column" (`42703`, or
  `PGRST204` from PostgREST's cached schema), remembers it for the life of the
  process and falls back to exactly today's behaviour — one failed request per
  serverless instance and per browser tab, then silence. No new screen, no new
  error copy, no new dictionary key: there is nothing for a student to be told.

  The size cap is 80,000 characters, which is `MAX_NOTES_CHARS` — the exact
  number `/api/generate` already accepts as `notes`. So what gets stored is what
  the model was given and never more; the cap is in the application rather than
  in the column type so there is one copy of that number.

  The one thing to know before deciding when: packs that already exist gain
  nothing. The text was never stored, so there is nothing to backfill, and a
  pack made before the paste reads as "no source notes" — which is the same
  answer as "no column", which is the quiz and the tutor as they work today.
  Only packs saved after it carry their notes. That is the argument for running
  it early rather than carefully.

  To undo: `alter table public.packs drop column source_text;`. The app returns
  to the fallback on its own, with no deploy.

## packs.is_public — let a student put a pack on /library themselves

  SQL, whenever you want it. Nothing waits on it:

    alter table public.packs add column is_public boolean not null default false;
    create index if not exists packs_is_public_idx on public.packs (is_public) where is_public;

  No policy change is needed: the owner's own UPDATE on `packs` is already
  allowed under RLS, and the share page reads with the service role.

  What it is for. /library ships today with nothing on it, and that is not a
  bug — the shelf is a code constant in `lib/public-library.ts` and the
  constant is empty because no pack on this service has an owner who was ever
  asked whether it may be published. The FAQ on the homepage promises the
  opposite in ten languages ("packs you choose to share are visible only to
  the people you share them with"), pressing Share mints a link for a group
  chat and not a publication, and there is no column where a yes could have
  been recorded — a select naming `packs.is_public` comes back `42703 column
  packs.is_public does not exist`. This column is the place to record one.

  You do not need it to seed the shelf. The first entries should be your own
  packs, by hand: make a share link the normal way, then add to `CURATED` in
  `lib/public-library.ts`

    { shareId: "<the id in the share URL>", title: "…", blurb: "…", updated: "2026-09-18" },

  and deploy. The title and blurb are written by whoever is choosing, not read
  off the row, because `packs.title` is model output and this is the one page
  with no person in front of it. Adding one entry makes that pack indexable,
  makes /library indexable, and puts both URLs in the sitemap. Three good
  packs beat forty.

  What the column buys on top of that: other people's packs, without you
  reading and listing each one. The opt-in UI is NOT built — this is the
  sketch for whoever builds it.

    - Where: the share panel on app/pack/[id]/page.tsx, under the copy-link
      row, visible only to the pack's owner and only when a share link exists.
    - The control: a checkbox, "List this pack on Stydra's public library",
      with the hint "Anyone can find it from Google. Your name is not shown."
      Unchecked is the only correct default, and the first time it is checked
      it should confirm once, in words, that this publishes the notes in it.
    - Probe, do not assume: read `is_public` in its own small select after the
      pack loads, and on 42703 / PGRST204 hide the checkbox for the session.
      Never add the column to the main pack select — every pack page would
      break in the window before you run the SQL.
    - Writing it is an ordinary owner UPDATE on that row; no new API route and
      no new error code.
    - `/library` and the share page should then list the union of `CURATED`
      and the rows where `is_public` is true, still subject to the eight-card
      minimum, and the sitemap becomes a cached async read rather than the
      constant it is today.

  One thing to change at the same time, and it is not code: `faq.a5` in all
  ten dictionaries currently says a shared pack is "visible only to the people
  you share them with". The moment a student can publish one, that sentence
  needs a clause — something like "unless you list it in the public library" —
  or the app is promising something it no longer does.

  What happens if you never run it: nothing at all. No code reads the column
  today. /library stays on its empty state, every share link keeps the
  `index: false, follow: true` head it has always had, and the sitemap is what
  it is now.

  To undo: `alter table public.packs drop column is_public;` — and take any
  entries out of `CURATED` if you seeded it by hand.

## From Wave 2 area P (web push, 2026-09-18, branch million/w2-P)

- [PUSH, 0 pastes — required for nothing] Web push works the day this deploys.
  There is no SQL, no new table, no new column and no required environment
  variable. Subscriptions are stored in `auth.users.app_metadata.push` through
  the service role, and the VAPID key pair is derived from `CRON_SECRET`, which
  production already has because `app/api/cron/reminders` refuses to run
  without it. Same secret, same keys, every deploy.

  So this section is not a to-do. It is one decision you may want to make
  later, and one warning attached to it.

- [PUSH, optional and SET-ONCE] Vercel → Settings → Environment Variables, all
  three or none:

  ```
  VAPID_PUBLIC_KEY=<base64url, 65 bytes, from `npx web-push generate-vapid-keys`>
  VAPID_PRIVATE_KEY=<base64url, 32 bytes, same command, same run>
  VAPID_SUBJECT=mailto:you@yourdomain
  ```

  **Read this before you set them.** A push subscription is created in the
  browser *against* a specific public key and can never be used with another
  one: the push service rejects a request signed by a key the subscription was
  not made with. So setting `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` **after
  students have subscribed invalidates every subscription that exists**, and
  the same is true of ever changing them again, or of rotating `CRON_SECRET`
  while the derived pair is in use. This is a set-once decision.

  It is not silent, and it is not permanent: `lib/push-client.ts` stores the
  key each browser subscribed against, notices on the next visit that the
  served key has changed, and re-subscribes. But only on a device that opens
  the app again — which is exactly the students push exists to reach, and the
  ones least likely to come back on their own. Expect to lose the reminders of
  everyone who was already gone.

  Setting only one of `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` switches push
  off entirely and logs `[push] VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must
  both be set`, rather than half-signing with a key nobody holds.

  `VAPID_SUBJECT` alone is safe at any time — it is the contact address in the
  signed token, not part of the identity a subscription is bound to. It
  defaults to the site origin, which push services accept.

  Why you might set them anyway: the derived pair ties push delivery to
  `CRON_SECRET`, so rotating that secret after an incident would also silence
  every reminder. Explicit keys separate the two. There is no hurry — do it
  before the first students subscribe, or accept the loss above, or never.

  What happens if you never set them: nothing. Push keeps working on the
  derived pair, indefinitely.

- [PUSH, nothing to do — what to watch] The cron's JSON response now carries
  `pushSent`, `pushGone` and `pushFailed`. `pushGone` counts subscriptions the
  push service reported as 404/410 and the run deleted; a steady trickle is
  normal (uninstalled browsers, cleared site data). `pushSent` staying at 0
  while students are visibly subscribing means the key pair and the stored
  subscriptions disagree — see the set-once warning above.

---

## From Wave 3 area M (money, 2026-09-18, branch million/w3-M)

**One SQL paste. Not blocking — until it runs, one new funnel event is silently
refused and everything else behaves exactly as it does today.**

`checkout_intent` is the signed-out press on `/upgrade` — the moment someone who
has no account decides the price is worth it. Production's CHECK constraint on
`funnel_events` does not list it, so those rows are rejected and that press stays
uncounted. Nothing breaks; the number just stays missing.

Paste into the Supabase SQL editor. Safe to run twice. Batch it with any other
pending DB work rather than raising it alone:

```sql
alter table funnel_events drop constraint if exists funnel_events_event_check;
alter table funnel_events add constraint funnel_events_event_check check (event in (
  'page_view', 'view_content', 'lead', 'complete_registration',
  'initiate_checkout', 'purchase', 'upgrade_shown', 'demo_refused',
  'demo_sample', 'signup_submitted', 'claim_lost', 'first_pack',
  'share_created', 'share_saved', 'first_study', 'return_visit',
  'checkout_intent'
));
```

Expect `Success. No rows returned`. To check it took:

```sql
select pg_get_constraintdef(oid)
from pg_constraint
where conname = 'funnel_events_event_check';
```

The returned definition should contain `'checkout_intent'`. This is the same
statement now in `db/funnel-events.sql`, so if that file is ever pasted whole,
this is covered.

---

## From Wave 3 area U (trust, 2026-09-18, branch million/w3-U)

**No SQL, no env var. A decision, not a paste.**

The address the app prints to a buyer asking for a refund is
`brandonyoo3147@gmail.com`, hardcoded at `components/CopyEmail.tsx:5`. It used
to appear only on `/terms` and `/privacy`. It now sits under the price on all
ten landing pages — which is the correct fix, and also means a personal Gmail is
the published support channel of a paid product.

Changing it is a one-line code edit I can make. What only you can do is decide
what it should be and make that mailbox exist:

1. Create a real inbound mailbox or forwarder — e.g. `support@` on a domain you
   control — pointed at the Gmail you already read.
2. **Not `@stydra.xyz`.** That domain's outbound mail bounced 5 of 7 sends with
   `550-5.7.1 very low reputation of the sending domain`, and its inbound has
   never been verified as receiving anything. If you use it at all, use it
   inbound-only via a forwarder, verify a test message actually arrives, and
   keep sending from the Gmail.
3. Tell me the address and I change the one constant. The ten locales are
   unaffected — the address is not a translated string.

Until then the Gmail stands, which is strictly better than what the nine
translated landing pages had, which was nothing.

## From the retention audit (2026-09-23, Session 10)

### Resend bounce webhook — stop a refused email from burning a one-shot nudge

**What is wrong.** `lib/reminders.ts` treats Resend's HTTP 2xx as "sent":

```
if (!res.ok) return `error:${res.status} ...`;
return "sent";
```

That is accept-for-delivery, not delivery. On `"sent"` the cron writes
`profiles.last_reminder_sent` (app/api/cron/reminders/route.ts), and that one
column is the lifetime cap on both one-shot nudges — `activationPack` and
`noPackNudge` both refuse anyone whose `lastSent` is non-null — as well as the
dormancy gate's single first-contact exemption.

So the asymmetry is exactly backwards from what we want: a **non-2xx** from
Resend writes nothing, lands in `stats.errors`, and the one-shot survives to
retry tomorrow. A **2xx that Gmail then refuses at SMTP** burns the one-shot
permanently, and the run reports it as `sent`. This domain's record is 65 of 66
refused with `550-5.7.1`, so the failure mode we actually have is the only one
the code cannot observe.

There is no bounce handler anywhere — the only webhook route in the tree is
Lemon Squeezy's.

**What the owner needs to do.** Both steps are dashboard work and neither can
be done from here:

1. In the Resend dashboard, add a webhook endpoint pointing at
   `https://stydra.xyz/api/webhooks/resend`, subscribed to `email.bounced` and
   `email.complained`.
2. Put the signing secret in Vercel as `RESEND_WEBHOOK_SECRET` (all
   environments).

**Do not build the route before those exist.** It would be a live, unsigned,
publicly reachable POST endpoint with nothing to verify against — and the
existing Lemon Squeezy route shows the right shape: with no secret configured
it answers `500 Webhook not configured` rather than trusting the body.

**What it buys.** Two things, and the second matters more than the first.
A hard bounce should (a) leave `last_reminder_sent` alone so the nudge is not
spent on mail that never arrived, and (b) mark the address so the daily due
reminder stops retrying it — today a still-active student with a dead address
is mailed every day, and every one of those is a fresh negative signal against
the domain reputation the whole channel is waiting on.


## From Session 10 (2026-09-23)

### The tax form — the first real sale would be collected and then held

**Status: verified for two sibling stores, and it is the last mile of the money
path.** On 2026-09-15 Lemon Squeezy sent two mails, 52 minutes apart, to
`brandonyoo3147@gmail.com`:

> We're unable to process payouts for **Followup.ai** because your tax form
> hasn't been signed yet.
> We're unable to process payouts for **Skin Routine AI** because your tax form
> hasn't been signed yet.
>
> Payouts will remain paused until your tax form is completed and verified.

Neither of those is Stydra. But the tax form in Lemon Squeezy is signed once
per **seller**, not once per store, and two stores on the same account were
flagged within the hour — so the reading that costs nothing to act on is that
Stydra's store is behind the same unsigned form and has simply never been
mailed about it, because it has never had a payout to make.

**Why this is worth doing before the first customer rather than after.** The
2026-09-13 audit proved the money path executes: checkout → Lemon Squeezy →
webhook → plan granted has run in production, and `profiles.customer_portal_url`
holds two rows that nothing but that route could have written. What that audit
could not see is the step after the webhook. A sale that is collected, grants
the plan, and then sits unpaid is not a working money path; it is a working
product with the money stuck one hop short of the bank.

**Who does it.** The owner, and only the owner. It is a government tax form —
W-8BEN or W-9 — asking for a legal name, address and a taxpayer identification
number. That is exactly the category of data this session will not type into a
form on anyone's behalf, no matter who asks.

**Two clicks, in this order.** In the Lemon Squeezy dashboard: (1) Settings →
Payouts, and check whether the Stydra store shows the same paused banner —
that is the one fact above that is inferred rather than seen; (2) complete and
sign the tax form. Verification resumes payouts automatically.

### One address in the outreach list is dead

`dewminajayasinghe4@gmail.com` hard-bounced on 2026-09-13 — Gmail's own
"Address not found". It is one of the 36 pack-makers, so it is also a row in
`profiles`, which means the daily reminder will keep mailing it for ever once
the sending domain recovers. Nothing to do by hand: it is the concrete case the
Resend bounce webhook above exists to handle, and worth remembering as the
reason that item is not hypothetical.

## From the Wave 8 pre-purchase audit (2026-09-24)

### The checkout says Pro is "10 packs per month" — fix it with the price

**Status: seen live on 2026-09-18 and again on 2026-09-24, and now folded into
item 2 of `OWNER-DO-THIS.md`.** It was recorded on 09-18 as monetization#2 in
`MILLION-PLAN.md` and never reached either owner file, so the one instruction
that sends you to this exact Lemon Squeezy screen said "Nothing else".

The Pro checkout link renders the product description and both variant cards,
and they still say Pro is "10 packs per month, 25 flashcards per pack…", with
"Unlimited packs" as the Max upgrade. The site sells the opposite:
`PLAN_PACK_QUOTA.pro` is `Infinity` in `lib/plan.ts`, the pricing table's Pro
line is "Unlimited study packs", and `/upgrade` opens with "Pro is unlimited
study packs". A buyer reads that contradiction on the last screen before the
card — a reason to abandon, or grounds for a "not as described" refund later.

**In Lemon Squeezy → Products, in the same sitting as the price change:**

- Product description and **Pro** variant description: "Unlimited study packs,
  25 flashcards per pack, unlimited AI tutor, 40 photo solves a month,
  deep-dive articles."
- **Max** variant description: "Everything in Pro, plus unlimited flashcards
  per pack, unlimited photo solves, audio recaps and the highest usage limits."
- **Do not rename the variants.** `LS_VARIANT_PRO` and `LS_VARIANT_MAX` are
  unset in production, so the webhook resolves the plan from the words
  "Pro"/"Max" in the variant name. A tidy-up that drops either word means a
  charged customer never gets the plan.

**Why there is no code half.** Adding `desc=0` to the buy URL hides the
product-level paragraph and keeps LAUNCH30, but the Pro variant card still
reads "10 packs per month" — only the dashboard text fixes that. Once the text
is right, `desc=0` would only hide correct copy, so it was left out on purpose.

## From Wave 10 honesty (2026-09-24, branch million/w10-honesty)

### `db/pack-source-text.sql` is no longer optional — raised to item 3b

**Status: the same paste as the Wave 2 area T entry above, re-ranked, not a new
one.** That entry called it "optional, nothing is waiting on it". The code was
not waiting on it; the students were, and the site was saying otherwise.

What was found: in all ten languages the landing page, the FAQ, three `/vs`
pages, `/youtube-to-notes`, the site description and `llms.txt` said the tutor
"knows your notes" or "has read your material", and that Recall Mode marks an
answer "against the source". None of it held. `packs.source_text` does not exist
in production, so the tutor answers from the cards of the packs it is handed
(12 × 15 at most) and the quiz from ten; and `/api/grade` is given the card's
answer and never the notes, with or without the column. All of that copy now
says cards, and `tests/claims-match-product.test.ts` refuses the notes wording
for as long as `lib/pack-source.ts` says the column is missing.

What to do: Supabase SQL editor, paste the whole of `db/pack-source-text.sql`,
run. No deploy. Verify with
`select count(*) as packs, count(source_text) as with_notes from public.packs;`
— null everywhere at first, then 1 after the next pack is built.

Why now rather than when convenient: only packs saved after the paste keep their
notes. Every pack saved before it never will — the text was not stored, so
there is nothing to backfill. It is the one item on the list whose delay is
permanent.

After it runs: "the tutor knows your notes" can come back for the tutor and the
quiz questions on packs made from then on. The change that restores it must also
change the sentence in `lib/pack-source.ts` that says the column does not exist
in production — that sentence is what the test reads. Recall grading and the
"why you got it wrong" explanation stay on the cards either way.
