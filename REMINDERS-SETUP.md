# Retention reminder loop — setup (≈10 min)

Turns Stydra's "N cards due today" spaced-repetition signal into an outbound
daily email so users actually come back. Ships **dry-run by default** — it emails
nobody until you add a `RESEND_API_KEY`. This is the #1 retention lever (only 2 of
16 users currently return on a second day; the review loop had no delivery
mechanism until now).

## What was added
- `lib/reminders.ts` — subject line (AI-personalized via your Anthropic key, with a
  templated fallback), branded email HTML, Resend send, signed unsubscribe tokens.
- `app/api/cron/reminders/route.ts` — the daily job (service-role; per-user due count
  + streak; one email/user/day; respects opt-out).
- `app/api/reminders/unsubscribe/route.ts` — one-click unsubscribe.
- `vercel.json` — Vercel Cron, daily at 14:00 UTC. That hour is not a default: it is the one hour of the day at which no shipped locale's readers are asleep. tests/reminder-hour.test.ts holds it there and says who pays if it moves.
- `db/reminders.sql` — the two profile columns + an index.

## Steps

**1. Run the migration** (Supabase → SQL Editor → paste `db/reminders.sql` → Run).
Additive and reversible. Adds `profiles.reminders_enabled` (default true) and
`profiles.last_reminder_sent`.

**2. Set env vars** (Vercel → Project → Settings → Environment Variables):
| var | value |
|---|---|
| `CRON_SECRET` | any long random string, e.g. `openssl rand -hex 32` |
| `UNSUB_SECRET` | a different long random string — signs the unsubscribe links (until it is set, `CRON_SECRET` does; with neither, nothing is sent) |
| `SUPABASE_SERVICE_ROLE_KEY` | already used by delete-account/webhooks — confirm it's set |
| `RESEND_API_KEY` | from resend.com (leave UNSET to stay in dry-run) |
| `REMINDERS_FROM` | `Stydra <reminders@stydra.xyz>` (domain must be verified in Resend) |
| `NEXT_PUBLIC_APP_URL` | `https://stydra.xyz` (optional; used in email links) |

**3. Deploy.** Vercel registers the cron automatically from `vercel.json`.

**4. Test in dry-run BEFORE going live** — hit the endpoint with your secret:
```
curl -H "Authorization: Bearer $CRON_SECRET" https://stydra.xyz/api/cron/reminders
```
Returns JSON: `{ dryRun: true, users, withDue, withActivation, withNoPack, wouldEmail: [{user, kind, due, streak, locale, subject}] }`.
That's the exact set of people who'd be nudged today — no email sent.

**5. Go live** when the dry-run looks right: add `RESEND_API_KEY`, redeploy. The cron
now sends one email per user with due cards, once/day.

## Knobs
- `REMINDER_NOPACK=0` — send no first-pack nudges. The subject lines are
  written, not generated, so there is no longer a knob for that: see
  `buildSubject` in [lib/reminders.ts](lib/reminders.ts) for why the model
  call went.
- `REMINDER_ACTIVATION_WITHIN_DAYS=400` — how far back the two one-shot nudges
  reach. Unset means 14 days, which keeps this mail pointed at accounts an
  advert is currently buying. Widen it for one night to reach the backlog of
  students who made a pack months ago and never came back; they have never been
  sent this message, and `last_reminder_sent` still caps it at one each. Dry-run
  first — `?preview=1` prints the exact list. A value that is not a positive
  whole number means 14, not "everyone".
- Cron time: edit the `schedule` in `vercel.json` (cron is UTC). `0 14 * * *` is 23:00 Seoul, 19:30 Colombo, 15:00 London, 09:00 New York, 06:00 Los Angeles. Read tests/reminder-hour.test.ts before changing it — this channel sends a phone notification, so the hour decides whose sleep it interrupts.

## Both switches now live on /settings
The "Study reminders" switch writes `reminders_enabled`, which `prefsVerdict`
reads — so it governs the email *and* the push notification, not just the one it
is named after. Under it is a separate button that turns browser notifications
on, because that needs a permission prompt and a prompt needs a click. It is a
button rather than a switch on purpose: the browser lets us ask once, and only
the student can undo a "no", in settings we cannot open for them.

## The second message: the activation nudge

The daily mail above is built from `card_progress` — the table a rating writes.
An account that arrives from an advert has none. `/claim` writes one `packs` row
and nothing else, so that student had nothing due on their first night and
nothing due on every night after, and the job counted them under `skippedNoDue`
while reporting a healthy run. Meanwhile `/review` was never empty for them:
`buildReviewQueue` deals cards nobody has rated. The app and its own email
disagreed about whether these people had anything to do.

So the cron sends one other message. It goes to a student with **no
`card_progress` row at all**, about **a pack they own**, made within
`ACTIVATION_WITHIN_DAYS` (14, in `lib/reminder-queue.ts`), and only while
`profiles.last_reminder_sent` is null.

- **It is one send per account, for the life of the account.** Not a counter and
  not a new column: the cron writes `last_reminder_sent` on a successful send
  and nothing in the tree ever writes it back to null, so the condition that
  admits the nudge is spent the moment it fires. `tests/reminder-activation.test.ts`
  asserts both halves of that.
- **It names no number.** The cards a starter has are the ones nobody has rated,
  and counting those means reading the `flashcards` jsonb this job has always
  refused to read. The subject is templated rather than model-written for the
  same reason — asked for a line about a count it doesn't have, the model
  invents one.
- **It links `/review`**, which is the screen that deals those cards.
- **It is not asked the dormancy question.** A starter has usually never
  studied, so `REMINDER_ACTIVE_WITHIN_DAYS` would hold back the one message that
  could get them to — permanently, since being away is what keeps them outside
  the window.

The gate that this second message steps around got a floor of its own at the
same time. `REMINDER_ACTIVE_WITHIN_DAYS=14` is set in production, and re-entry
to that window needs a `study_sessions` row that only the app writes — so a
student who lapsed for fifteen days could never be reached again by the only
outbound channel the product has. `dormantVerdict` in `lib/reminder-queue.ts`
now exempts **someone we have never emailed at all**, and reports it as
`dormantFirstContact` in the run's JSON. It cannot become a drip for exactly the
reason above: the send that uses the exemption is the send that ends it. There
is deliberately no periodic win-back — a monthly mail to somebody who has opened
none of them is twelve a year with no terminal condition, and it is the mail
Gmail refused 65 times out of 66.

### What to look for in the dry-run
`wouldEmail` now carries a `kind`, so the two messages can be told apart:

```
curl -H "Authorization: Bearer $CRON_SECRET" https://stydra.xyz/api/cron/reminders
```

`withActivation` is how many nudges the run would send, `withDue` how many daily
reminders. `activationKnown: false` means the read of who has ever rated a card
came back truncated and the nudge was skipped for the night on purpose — a lost
page there reads as "this student has never started", which is the one wrong
answer that sends mail to somebody mid-course.

## The third message: the first-pack nudge

The two messages above both need something of the student's to talk about — the
daily one needs cards with a date on them, the activation one needs a pack. The
majority of this product's accounts have neither. They signed up, never built
anything, and were filed under `skippedNoDue` on their first night and on every
night after, which is to say the product has never once spoken to most of the
people who joined it.

So there is a third. It goes to an account with **no pack of its own and none
shared with it**, created inside the same fortnight, and only while
`profiles.last_reminder_sent` is null — `noPackNudge` in
`lib/reminder-queue.ts` is the whole rule and it is a pure function, so
`tests/reminder-nopack.test.ts` can hold it to its bounds without a database.

- **One per account, ever**, by the same mark the activation nudge uses. No new
  column, no counter: the send that qualifies is the send that disqualifies.
- **It names nothing and counts nothing**, because there is nothing of theirs to
  name. What it offers instead is the size of the first step, which is the one
  thing they have not seen.
- **It links `/upload`.** There is no review to open.
- **It is bounded to the fortnight** and it is **off if the read of who owns a
  pack came back short** (`noPackKnown: false` in the run's JSON). A lost page
  there reads as "this student has never made a pack", and that is a mail to
  somebody with a shelf full of them.
- **`REMINDER_NOPACK=0` turns it off** without a deploy. It is the only cold mail
  this app sends and stydra.xyz's delivery reputation is poor, so the switch is
  there to be used.

## Subject lines, and where a return gets counted

The subject line used to be written by Haiku, one call per student per night.
It is now the dictionaries — `buildSubject` in `lib/reminders.ts` picks the
sentence, and the ten locales carry it. That deletes a paid model call from the
one message nobody is waiting for, and it means every subject that leaves here
is one somebody read first, which on a domain with this delivery record is the
part that matters. When an exam is inside `EXAM_SUBJECT_WITHIN_DAYS` (14) the
countdown becomes the subject instead: the date is the strongest reason any of
these accounts has to come back tonight.

Every link in all three messages goes through `reminderUrl`, so each one carries
`utm_source=reminder`, a `utm_medium` and a `utm_campaign` (`due`, `exam`,
`activation` or `nopack`), plus `pack=<id>` when the mail is about one pack.
Until now they carried nothing, which meant a student who came back because of
this channel was recorded as having arrived from nowhere — and the only question
this cron exists to answer is whether any of it brings anybody back.
