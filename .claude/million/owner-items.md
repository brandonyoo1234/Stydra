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
