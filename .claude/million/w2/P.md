# P: Web push, end to end

Goal: give students a working return channel that doesn't depend on the blacklisted email domain. Ask for notification permission at session end, then send due, streak-at-risk and day 1/3/7 pushes from the existing cron.

Findings: retention#0 (MILLION-PLAN.md:447), retention#9 (:475), retention#12 (:487), retention#5 cron half (:467), retention#4 ("make push the main channel").

## Schema and env verdict
Ships code-only, working with no paste:
- VAPID keys come from env if set, otherwise they are derived from `CRON_SECRET`, which is already set in production because the cron at route.ts:190-193 refuses to run without it.
- Subscriptions are stored in `auth.users.app_metadata.push`, written through the service role. That is not a migration.
- The day 1/3/7 step is stored in `app_metadata.push_step`, so `profiles.push_nudge_step` is not needed.

Owner pastes are optional upgrades: the `push_subscriptions` table, explicit VAPID env vars, and Vercel Pro for hourly sends.

## Files and design

1. `npm i web-push` and `@types/web-push` (dev). Nothing is installed today.

2. lib/push-keys.ts (new, server-only). `vapidKeys()` returns env `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` when both are set. Otherwise, if `CRON_SECRET` is set, it derives them: `hkdfSync("sha256", CRON_SECRET, "stydra", "stydra/vapid/v1#"+n, 32)` gives the private scalar, `createECDH("prime256v1").setPrivateKey(buf)` (retry n+1 if it throws), and `getPublicKey()` base64url is the public key. With neither, it returns null and push is disabled everywhere. Memoised. Never use `SUPABASE_SERVICE_ROLE_KEY` (W1-E risk#16 removes that reuse). Subject: `VAPID_SUBJECT` or `SITE_ORIGIN` (lib/public-pages.ts:55).

3. lib/push-store.ts (new, server), one seam over two backends.
   - `detectTable(admin)`: `select("endpoint").limit(1)` on push_subscriptions. PGRST205/42P01 means "metadata" mode, anything else "table"; memoise the answer but not transient errors.
   - `saveSub`: table mode upserts on endpoint. Metadata mode does `getUserById`, then `updateUserById(id, {app_metadata: {...meta, push}})` with `push` deduped on endpoint, newest first, capped at 1 (app_metadata rides in every access token, ~400 bytes per sub).
   - `removeSub(admin, userId, endpoint)`; `subsFor(users, tableRows)` is the union, so pre-table subs keep working. `SubRecord = {endpoint, p256dh, auth, tz, at}`.

4. app/api/push/key/route.ts (new). GET returns `{ key: string | null }` with status 200 and `Cache-Control: no-store`. Null means push is unavailable, so the client hides the button. No new error code.

5. app/api/push/subscribe/route.ts (new).
   - Both POST and DELETE use `requireAuth(req)` (lib/auth-api.ts:50).
   - Validate the body:
     - `endpoint` is https, at most 1000 characters, and its host matches an allowlist: `fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com`, `web.push.apple.com`. The cron will POST to this URL, so the allowlist is an SSRF guard.
     - `keys.p256dh` is base64url, at most 200 characters; `keys.auth` is at most 50.
     - `tz` must be accepted by `new Intl.DateTimeFormat("en", {timeZone})`, otherwise it is stored as null.
   - A bad body returns the existing `bad_request` code. A store failure returns `server_error`. Success returns 204. No new CODE_KEYS entries.
   - `adminClient` null returns 503 `server_error`.

6. public/sw.js (no push listeners today; listeners at :62, :80, :108).
   - `push`: parse `event.data.json()` as `{title, body, url, tag}`, then `event.waitUntil(self.registration.showNotification(title, {body, tag, icon:"/icon-192.png", data:{url}}))`. Malformed data falls back to a generic "Your cards are ready" and "/review".
   - `notificationclick`:
     - Close the notification.
     - Build `u = new URL(data.url, self.location.origin)`, and use "/review" if the origin differs.
     - Focus a matching client, or else `clients.openWindow(u.href)`.
   - `pushsubscriptionchange`: re-subscribe with `event.oldSubscription.options` and POST it.
   - Bump `CACHE_VERSION` (:19) only if the test pins it.

7. lib/push-client.ts (new, browser).
   - `pushSupport()` returns `"unsupported" | "ios-install-first" | "denied" | "ready" | "on"`. iOS not standalone (`matchMedia("(display-mode: standalone)")`, `navigator.standalone`) gives "ios-install-first", so W1-C2 shows `pwa.iosHint`.
   - `enablePush()`, click only: GET key (null means "unavailable"), `Notification.requestPermission()`, `(await navigator.serviceWorker.ready).pushManager.subscribe({userVisibleOnly:true, applicationServerKey})`, POST `{...sub.toJSON(), tz}`, store the served key in localStorage `stydra-push-key`.
   - `syncPush()`: when permission is granted and the served key differs from the stored one (VAPID env landed), unsubscribe, re-subscribe and POST. Called from the completion screens and settings, never from a W1-owned boot file.

8. UI wiring.
   - W1-C2 retention#1 adds the "Remind me" block to app/pack/[id]/page.tsx (:352-384) and components/ReviewSession.tsx (:331-373). P wires its button to `enablePush()`, and shows "on" state as "Reminders on".
   - app/settings/page.tsx near the email reminders toggle (:112, :187): add a push toggle using `enablePush` and DELETE.
   - New keys `push.enable`, `push.on`, `push.denied`, `push.unavailable` in all 10 locales.

9. app/api/cron/reminders/route.ts (shared with R, so one fixer does both).
   - :229 users map adds `created_at` and `app_metadata`.
   - Read table rows once (paged, `fetchAllRows`) when in table mode.
   - Before the email send (:503), for each user with subscriptions:
     - Send the same localised subject as the notification body.
     - URL `/review?utm_source=reminder&utm_medium=push&utm_campaign=due|activation`.
     - Call `webpush.sendNotification(sub, payload, {TTL: 43200, timeout: 5000})` with `setVapidDetails` from push-keys.
     - A 404 or 410 means `removeSub`.
     - Any delivery counts as "sent": `saveProfile(last_reminder_sent)` as today, and skip the email.
   - Streak at risk (push only, never email, to protect reputation):
     - :314 `studyDaysFor(admin, [...due.keys()])` becomes all users with a pack (`due.rows` owners).
     - Condition: streak ≥ 2, today not studied, nothing due, has a subscription.
     - Body `push.streakRisk`, URL `/pack/<newest>?study=1&utm_...campaign=streak`.
   - Day 1/3/7 nudge (push only):
     - Condition: an oldest owned pack exists, no study since, `app_metadata.push_step` < 3.
     - Send when `daysSince(firstPack) >= [1,3,7][step]`, then write `push_step+1` via `updateUserById`. Stop at 3.
   - Hourly, gated by `REMINDER_HOURLY === "1"`: send only when the subscription's tz local hour is 18; users with no tz are sent at the 16 UTC run. Without the env var, behaviour matches today's single daily run. The existing same-day `last_reminder_sent` check prevents repeats.
   - Stats: add `pushSent`, `pushGone`, `pushFailed`. dryRun lists `channel: "push" | "email"`.

## Owner paste (optional, idempotent)
```sql
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  tz text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
-- No policies: only the service role (API routes, cron) reads or writes, same as funnel_events.
```

The code detects the table with PGRST205/42P01 as above. `on delete cascade` handles account deletion, so do NOT add the table to lib/account-delete.ts USER_SCOPED_TABLES; that loop would fail while the table is missing.

Env (optional): `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (absent means derived; setting them later triggers a one-time re-subscribe via `syncPush`). `REMINDER_HOURLY=1` plus a `vercel.json` schedule of `"0 * * * *"` needs Vercel Pro, since Hobby allows daily crons only; leave vercel.json unchanged until then.

## Tests to add
- tests/push-keys.test.ts: derivation is deterministic, differs per secret, public key is 65 bytes starting 0x04; env keys win; no secret gives null; the service-role key is never used.
- tests/push-store.test.ts (stub PostgREST): PGRST205 selects metadata mode; metadata cap 1 with endpoint dedupe; table and metadata union; 410 removes.
- tests/push-subscribe.test.ts: allowlist rejects `http://169.254.169.254` and non-push hosts; oversize keys give `bad_request`; no token gives 401; bad tz stored as null.
- tests/service-worker.test.ts (harness exists): push shows a notification; malformed data uses the fallback; a foreign-origin click URL opens /review.
- tests/reminder-push.test.ts (pure helpers plus a source scan of the route, as tests/reminder-due.test.ts:41 does; there is no route harness): a subscribed user gets push and no email; 410 falls back to email in the same run; streak-risk is push only; step 3 stops; `REMINDER_HOURLY` unset keeps the daily run.

## Wave 1 conflict risk
- app/api/cron/reminders/route.ts: W1-E risk#17 edits :195. P edits :229, :314 and the send block. R edits the same loop, so give P and R to one fixer, R first.
- lib/reminders.ts: W1-E risk#16 (UNSUB_SECRET) may refuse email links when unset, and push is unaffected.
- Completion screens in app/pack/[id]/page.tsx and components/ReviewSession.tsx: W1-C2 builds the "Remind me" block, so P must land after C2.
- app/settings/page.tsx: no W1 owner.

## Effort
L.

## Revenue impact
5. Return is the proven bottleneck (25 of 37 never came back) and email is at "very low reputation", so push is the only return channel that can work at all.
