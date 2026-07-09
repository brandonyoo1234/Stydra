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
- `vercel.json` — Vercel Cron, daily at 16:00 UTC.
- `db/reminders.sql` — the two profile columns + an index.

## Steps

**1. Run the migration** (Supabase → SQL Editor → paste `db/reminders.sql` → Run).
Additive and reversible. Adds `profiles.reminders_enabled` (default true) and
`profiles.last_reminder_sent`.

**2. Set env vars** (Vercel → Project → Settings → Environment Variables):
| var | value |
|---|---|
| `CRON_SECRET` | any long random string, e.g. `openssl rand -hex 32` |
| `SUPABASE_SERVICE_ROLE_KEY` | already used by delete-account/webhooks — confirm it's set |
| `RESEND_API_KEY` | from resend.com (leave UNSET to stay in dry-run) |
| `REMINDERS_FROM` | `Stydra <reminders@stydra.xyz>` (domain must be verified in Resend) |
| `NEXT_PUBLIC_APP_URL` | `https://stydra.xyz` (optional; used in email links) |

**3. Deploy.** Vercel registers the cron automatically from `vercel.json`.

**4. Test in dry-run BEFORE going live** — hit the endpoint with your secret:
```
curl -H "Authorization: Bearer $CRON_SECRET" https://stydra.xyz/api/cron/reminders
```
Returns JSON: `{ dryRun: true, users, withDue, wouldEmail: [{user, due, streak, subject}] }`.
That's the exact set of people who'd be nudged today — no email sent.

**5. Go live** when the dry-run looks right: add `RESEND_API_KEY`, redeploy. The cron
now sends one email per user with due cards, once/day.

## Knobs
- `REMINDERS_AI=0` — disable the Claude-generated subject line (use templates only).
- Cron time: edit the `schedule` in `vercel.json` (cron is UTC; `0 16 * * *` ≈ US morning).

## Sensible next step (not built yet)
A reminders on/off toggle on `app/settings` so users can re-enable without the email
link. The `reminders_enabled` column already backs it.
