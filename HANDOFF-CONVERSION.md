# Handoff: the four dashboard steps

Everything in the conversion work is code-complete, typechecked and building.

**Status — updated 2026-07-27:**

| Step | State |
| --- | --- |
| 1. `db/anon-try.sql` | ✅ **Done** — run and verified on the Stydra project |
| 2. Google provider in Supabase | ❌ **Blocked on you** — see below, two real problems |
| 3. Lemon Squeezy 7-day trial | ✅ **Done** (by you) |
| 4. Env vars | ✅ **Done** — `ANON_IP_SALT` added to Production |
| 5. `db/profiles-unique.sql` | ❗ **Needs you** — one query, fixes subscriptions that silently don't apply |
| 6. `db/one-row-per-key.sql` | ➕ **Optional** — same idea for exam dates and study days; hardening, not urgent |
| 7. `db/invite-tokens.sql` | 🔒 **Needs you, after the deploy** — every invite token in the project is currently readable by anyone |

**None of it is live yet.** All of this work is still uncommitted locally, so
`/try`, `/claim`, `/vs/turbolearn` and the new upload routes don't exist in
production until you deploy. The dashboard work above is prep that's now waiting
on that deploy.

---

## 5. Run `db/profiles-unique.sql` in Supabase — ❗ DO THIS ONE

**Why:** this is the only item here that can cost you money you've already been
paid. `profiles` has no unique constraint on `user_id`, and four places create a
profile row with the same check-then-insert. Two of them overlapping — buying Pro
while the profile page is open is enough — leaves the account with two rows.

A second row silently voids the subscription. Every plan read in the app is
`.single()`, and PostgREST answers `.single()` with `PGRST116` when *more than
one* row matches — the same code it uses for *no* rows. So the account reads as
having no profile at all:

- the Lemon Squeezy webhook returns 500, Lemon Squeezy retries, the retry fails
  the same way, and **the purchase is never applied**;
- the server refuses paid features;
- every page shows the paywall.

The customer paid, got nothing, and there is no error anywhere saying why. The
code shipped alongside this is race-safe *because of* the index this creates, so
until you run it two writers can still both insert.

**Where:** Supabase dashboard → your project → **SQL Editor** → New query.

**What:** paste the contents of [db/profiles-unique.sql](db/profiles-unique.sql)
and Run. It's idempotent. It dedupes any rows that already exist, keeping the one
on the strongest plan — a merge can never demote someone who paid.

If the editor re-indents the pasted file the way it did with `anon-try.sql`, this
compacted form is identical:

```sql
begin; with ranked as (select id, row_number() over (partition by user_id order by case plan when 'max' then 0 when 'pro' then 1 else 2 end, (username is not null and username <> '') desc, (avatar_url is not null and avatar_url <> '') desc, (customer_portal_url is not null) desc, created_at asc, id asc) as rn from profiles) delete from profiles p using ranked r where p.id = r.id and r.rn > 1; create unique index if not exists profiles_user_id_key on profiles (user_id); commit;
```

**Verify:** this should come back with no rows.

```sql
select user_id, count(*) from profiles group by user_id having count(*) > 1;
```

**If it fails** with a unique-violation on `profiles_user_id_key`, the dedupe and
the index ran out of order — re-run the file whole; the `begin`/`commit` keeps
them together.

---

## 6. Run `db/one-row-per-key.sql` — ➕ OPTIONAL

Same idea as step 5, for the two smaller tables that also store one row per key
with nothing in the schema saying so: `exam_dates` (one date per user per pack)
and `study_sessions` (one row per user per day).

This one is **hardening, not a fix**. The app code no longer creates duplicates
on its own, so the only remaining window is two tabs racing within the same
instant. Run step 5 first — that one is a live bug; this one is insurance.

Same place, same method: paste [db/one-row-per-key.sql](db/one-row-per-key.sql)
into the SQL Editor and Run. Idempotent.

**Verify:** both should come back with no rows.

```sql
select user_id, pack_id, count(*) from exam_dates group by user_id, pack_id having count(*) > 1;
```

```sql
select user_id, studied_at, count(*) from study_sessions group by user_id, studied_at having count(*) > 1;
```

If either one *does* return rows before you run it, that's worth a look first —
`exam_dates` has no "written at" column, so the file keeps the later exam date,
which is a guess about what you meant rather than a record of it.

---

## 7. Run `db/invite-tokens.sql` — 🔒 AFTER THE DEPLOY

**Why:** I checked what the publishable key can read on the live project. That
key ships inside the JavaScript bundle, so "what it can read" means "what any
visitor can read". `packs` is properly locked down — it answers `[]`. But:

```
GET /rest/v1/pack_invites?select=*   →   every row, tokens included
```

Two rows today, both with a live token in them. Anyone can list every invite
token in the project and walk into any pack that has ever been shared, without
having been sent a link.

The same query found the other half of the problem: the invite page embedded
`packs(title, flashcards, user_id)` in that read, and the pack came back **null**
— because a pack is readable by its owner and its members, and someone opening
an invite is neither yet. So every invitee got a broken page. **The invite
feature has never worked from the outside**, for anyone, since it was written.

**What changed in the code:** invites are resolved on the server now
([app/api/invite/[token]/route.ts](app/api/invite/[token]/route.ts)). The route
looks the token up with the service key, hands the page a title and a card count
— never the cards — and inserts the membership itself after checking the token.
The browser never touches `pack_invites` again.

That also closes a second hole nobody could see: the browser used to insert its
own `pack_members` row, naming whatever `pack_id` it liked. The token was
decoration. Nothing in the database ever asked where the invite came from.

**Order matters.** Deploy first, run this second. Until the new bundle is live,
the browser still reads `pack_invites` directly and this file will make it say
"invalid link" instead — which is a change from a broken page to a different
broken page, so nothing working regresses either way.

**Where:** Supabase dashboard → SQL Editor → New query.
**What:** paste [db/invite-tokens.sql](db/invite-tokens.sql) and Run. Idempotent.

**Verify** — this should come back empty afterwards:

```sql
select policyname, cmd from pg_policies where tablename = 'pack_members' and cmd in ('INSERT', 'ALL');
```

And the leak itself, from a shell (fill in your own project URL and the
publishable key from Vercel) — it should print `[]`:

```bash
curl -s "$SUPABASE_URL/rest/v1/pack_invites?select=token" -H "apikey: $PUBLISHABLE_KEY" -H "Authorization: Bearer $PUBLISHABLE_KEY"
```

**One thing to know:** the two tokens that are already out there stay valid.
They're in the table, and this only stops *new* people discovering them. If you
want them dead, delete the rows — you can, the new policy lets an owner delete
their own invites:

```sql
delete from pack_invites where expires_at < now();
```

---

## 1. Run `db/anon-try.sql` in Supabase — ✅ DONE

Run on project `mequqarkyuqtqfeqxiva` (Stydra) on 2026-07-27. Verified after the
fact:

| relname | rls_on | policies | indexes |
| --- | --- | --- | --- |
| `anon_try_usage` | `true` | 0 | 3 |

0 policies with RLS on is the intended state — the publishable key can't read or
write the table at all; only the service role reaches it, server-side. 3 indexes =
the primary key plus the two the script creates.

The statements were run compacted onto one line each (identical semantics, minus
the SQL comments) because the dashboard's Monaco editor re-indents pasted
multi-line SQL. `db/anon-try.sql` remains the source of truth and is idempotent,
so re-running the file changes nothing.

<details>
<summary>Original instructions (kept for reference)</summary>

### Run `db/anon-try.sql` in Supabase

**Why:** `/try` is the no-signup demo — the highest-intent entry point on the site.
It's the only unauthenticated route that spends Anthropic tokens, so it refuses to
run until it can count attempts. No table → every visitor sees
*"The demo is temporarily unavailable."*

**Where:** Supabase dashboard → your project → **SQL Editor** → New query.

**What:** paste the whole contents of [db/anon-try.sql](db/anon-try.sql) and Run.

It's idempotent (`create table if not exists`), so running it twice is harmless.
It creates `anon_try_usage` with RLS on and **no** policies — deliberate: only the
server's service role touches it. It stores a salted SHA-256 hash of the IP, never
a raw IP.

**Verify:** open `https://stydra.xyz/try`, click *Use sample notes*, then *Build my
flashcards*. You should get real flashcards, not the unavailable message.

</details>

---

## 2. Enable the Google provider in Supabase Auth — ❌ BLOCKED

**Why it matters:** [app/auth/page.tsx](app/auth/page.tsx) now leads with a
"Continue with Google" button. Until the provider genuinely works, that button
errors — worse than not having it.

I got as far as the provider panel and stopped. Two separate problems, both needing
you:

### Blocker A — Google Cloud is locked out of your account

`console.cloud.google.com` refuses to open. It redirects to an
`enable-mfa` interstitial:

> Google Cloud 액세스 차단됨 — as of 5 July 2026 Google Cloud enforces 2-Step
> Verification (2SV/MFA). Enable it in your Google security settings.

So no OAuth client can be created until you turn on 2-Step Verification for
brandonyoo3147@gmail.com at
[myaccount.google.com/security](https://myaccount.google.com/security). That's a
security setting on your personal account and needs your password, so it isn't
something I'll do for you. It can take a few minutes to propagate after enabling.

### Blocker B — the provider already holds the wrong credentials

The Google panel is **not** empty. It currently has:

- **Client IDs:** `followup` — not a valid Google client ID at all (real ones look
  like `1234…-….apps.googleusercontent.com`)
- **Client Secret:** something is stored
- **Enable Sign in with Google:** off

Those are leftovers from your **Followup.ai** project — the Cloud Console opened
straight into GCP project `followupai-500014`, which confirms it. They have to be
replaced, not just toggled on. I deliberately did not flip the toggle: saving with
that client ID would give you a live Google button that fails every sign-in.

### One design call worth making

Don't create Stydra's OAuth client inside the `followupai` GCP project. The consent
screen shows the *project's* app name, so students clicking "Continue with Google"
on Stydra would see "followupai wants access to your Google Account". Create a
separate GCP project called Stydra so the consent screen matches the brand.

### What to do, once 2SV is on

1. [Google Cloud Console](https://console.cloud.google.com/apis/credentials) →
   create a **new project** named `Stydra`. Make sure the project picker says
   Stydra, not followupai.
2. **APIs & Services → OAuth consent screen**: External, app name `Stydra`, your
   support email. Basic email+profile scopes need no verification or billing.
3. **Credentials → Create credentials → OAuth client ID → Web application.**
4. Under *Authorised redirect URIs* add exactly:

   ```
   https://mequqarkyuqtqfeqxiva.supabase.co/auth/v1/callback
   ```

   (I read that off the provider panel, so it's the real value — no need to go
   hunting for it.)
5. Back in Supabase → **Authentication → Sign In / Providers → Google**: replace
   `followup` in *Client IDs* with the new client ID, replace the *Client Secret*,
   turn **Enable Sign in with Google** on, and Save.

### Already done for you

**URL Configuration is correct** — I checked, nothing to change:

- Site URL: `https://stydra.xyz`
- Redirect URLs: `https://stydra.xyz/**` and `http://localhost:3000/**`

**Verify:** on `/auth`, click Continue with Google → you should land back on the
dashboard signed in, and the consent screen should say Stydra.

---

## 3. Turn on the 7-day free trial in Lemon Squeezy — ✅ DONE (by you)

Worth spot-checking once: open a checkout link in a private window and confirm it
says the first 7 days are free. Instructions kept below for reference.

**Why:** the pricing copy now promises a 7-day free trial on Pro and Max
(`proTrial` / `maxTrial` in every dictionary). If the trial isn't configured, the
site is making a promise checkout doesn't keep — the fastest way to lose trust at
the exact moment someone was about to pay.

**Where:** Lemon Squeezy dashboard → **Store → Products** → your Stydra product →
edit each **variant**.

Pro and Max are two variants of a single product. You can match them to the
checkout links in [lib/checkout.ts](lib/checkout.ts):

| Plan | Checkout link ends with |
| --- | --- |
| Pro | `863b1269-a3fc-429b-8c0d-90c2b0049fc5` |
| Max | `45142fc4-e687-4842-aafb-43ed379d5d96` |

**What, for each of the two variants:**
1. Open the variant → **Pricing** section.
2. Find **Has a free trial** (Lemon Squeezy labels it "Free trial" / "Include a
   free trial period") and enable it.
3. Set the trial length to **7 days**.
4. Save. Repeat for the other variant.

Leave everything else alone — price, interval, and the variant **names** must keep
containing the words "Pro" and "Max". The webhook maps plans by matching those
words in `variant_name`
([app/api/webhooks/lemonsqueezy/route.ts:22](app/api/webhooks/lemonsqueezy/route.ts:22)),
so renaming Pro to something like "Standard" would silently stop granting plans.

**No code change needed on my side:** the webhook already treats `on_trial` as a
live subscription and grants the paid plan
([route.ts:82](app/api/webhooks/lemonsqueezy/route.ts:82)), and a trial that's
cancelled before it converts comes through as `subscription_expired` → back to
free. So trials work the moment you flip the switch.

**Verify:** open a checkout link in a private window — it should say the first 7
days are free and that you won't be charged today.

---

## 4. Set the missing environment variables in Vercel — ✅ DONE

I compared every `process.env.*` read in the codebase against what's set. Current
state (`npx vercel env ls`):

**Already set in Production:** `ANTHROPIC_API_KEY`, `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
`LEMONSQUEEZY_WEBHOOK_SECRET`, `SUPADATA_API_KEY`, `RESEND_API_KEY`,
`REMINDERS_FROM`, `CRON_SECRET`, **`ANON_IP_SALT`** (added 2026-07-27).

`ANON_IP_SALT` was generated with `openssl rand -hex 32` and added via
`vercel env add` so it never passed through a browser field. Vercel stores it as
Sensitive; nothing needs to read it back. It takes effect on your next deploy —
until then `/api/try` uses the in-repo fallback salt.

### Still open (optional)

| Variable | Why | Priority |
| --- | --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` **for Preview** | Currently Production-only, so `/try` and share pages are dead on preview deployments. Only matters if you test on preview URLs. I left this alone deliberately — it means copying an existing secret around, which is yours to do. | Optional |
| `NEXT_PUBLIC_APP_URL` | Only used for links in reminder emails ([lib/reminders.ts:17](lib/reminders.ts:17)), and it already falls back to `https://stydra.xyz`. Nothing to do. | Skip |
| `REMINDERS_AI` | Optional flag for the reminders cron. Skip unless you're using it. | Skip |

### Local development

Your `.env.local` only has `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY`,
`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. That's why
`/try` returns 503 on localhost even after step 1 — it can't reach the metering
table without the service key. Add `SUPABASE_SERVICE_ROLE_KEY` to `.env.local`
(Supabase → Settings → API → `service_role`) if you want to test `/try` locally.
**Never** put that key in any `NEXT_PUBLIC_*` variable or client component.

---

## Then deploy

This is the real remaining gate. None of the new pages or routes exist in
production yet — they're still uncommitted local changes. Commit, then:

```bash
npx vercel --prod
```

After that deploy, `/try` should work end to end in production: the table exists
(step 1) and `SUPABASE_SERVICE_ROLE_KEY` is already set, so nothing else is
missing.

Google sign-in is already handled: the button is hidden behind
`NEXT_PUBLIC_GOOGLE_AUTH_ENABLED` in
[app/auth/page.tsx](app/auth/page.tsx), so this deploy ships an auth page with no
broken button on it. When step 2 is finally done, set that variable to `true` in
Vercel and redeploy — `NEXT_PUBLIC_*` values are inlined at build time, so
flipping it without a redeploy does nothing.

---

## Not in this checklist, on purpose

These are the growth moves that need *you*, not code — I left them alone as you
asked:

- Posting in student subreddits / Discords where TurboLearn users complain
- Getting the first handful of real users so the honest-proof section on the
  landing page can eventually become real quotes (right now it argues the method,
  because invented testimonials are both a legal risk and the first thing a
  sceptical student spots)
- Recording a 30-second screen capture of a pack being built, for the landing page

## Translations — all 9 locales complete

The new copy in the `growth`, `uploads` and `live` namespaces is now translated in
every locale (si, es, fr, pt, de, hi, zh, ja), not just falling back to English. A
parity check confirms 824/824 keys present in each, with `{n}`/`{count}`
placeholders intact.

`/vs/turbolearn` is deliberately still English-only — it targets English search
intent, so translating it would work against the page's one job.
