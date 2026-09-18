# V: Funnel events first_study and return_visit, plus utm on the PWA

Goal: make the one-pack drop-off measurable (did they ever study, did they ever come back, and through which channel) with two new first-party events and a tagged home-screen launch.

Findings: product#7 (MILLION-PLAN.md:465), retention#15 (:495). retention#11 (reminder utm) is in R; push utm is in P.

## Schema verdict
The code ships today, but rows are refused until the owner re-runs the constraint.
- `funnel_events.event` has a CHECK list (db/funnel-events.sql:44-48 create-table list, :105-110 alter list).
- The events route validates against `FUNNEL_EVENTS` (lib/funnel.ts:62) via `isFunnelEvent` in `rowFrom` (app/api/events/route.ts:155-158), then inserts at :400.
- A name the constraint refuses fails with 23514. The route logs `[events] row dropped` and still returns 204, so the client never breaks. After the paste, rows land with no code change.
- No new table, column, policy or env var.

## Files and design

1. lib/funnel.ts:48-75. Add `"first_study"` and `"return_visit"` to the `FunnelEvent` union and to `FUNNEL_EVENTS`.
   - Keep both unmapped for Meta, so `metaEventName` returns null. They are denominators and must not go to CAPI.
   - W1-F growth#12 has already added `share_created`/`share_saved` here (w1/F.progress:6). Rebase onto it.

2. db/funnel-events.sql. Add both names to BOTH lists (:44-48 and :105-110). This tracked file must change: tests/funnel-log.test.ts:822-839 parses both lists and deep-equals them against `FUNNEL_EVENTS`, so skipping it fails `npm test`.

3. lib/first-study.ts (new). Mirror lib/first-pack.ts:
   - `FIRST_STUDY_KEY = "stydra-first-study"`
   - `trackFirstStudy(supabase, userId, created: boolean): Promise<void>`
   - Steps:
     - Return if there is no userId, or if `scopedKey` is null or already set in localStorage.
     - Return unless `created` is true (a new card_progress row; `saveCardRating` returns `{error, created}` at lib/card-progress.ts:57).
     - Set the key first, so rapid ratings cannot double-fire.
     - Run `supabase.from("card_progress").select("user_id", { count: "exact", head: true }).eq("user_id", userId)`.
     - Call `track("first_study", { userId })` (lib/pixel-boot.ts:433) only when `count === 1`. On error or count > 1, do nothing.
   - The count check makes it "first ever", not "first on this device since the deploy". Students who studied before the ship never fire it. The request runs once per device per user.

4. Call sites (fire-and-forget, never awaited on the rating path):
   - app/pack/[id]/page.tsx:1396: `const { error, created } = await saveCardRating(...)`, then `if (!error) void trackFirstStudy(supabase, userId, created);`
   - components/ReviewSession.tsx:206-214: `.then(({ error, created }) => { if (error) failed(); else void trackFirstStudy(supabase, userId, created); }, failed)`

5. lib/return-visit.ts (new). `trackReturnVisit(user: {id: string; created_at?: string}, search: string): void`.
   - Returns if `dayKey(user.created_at)` is missing or `>= localDateKey()`, so the signup day is never a return.
   - Once per local day per device: `scopedKey("stydra-return-visit", id)` stores `localDateKey()`, and the function returns if the key already equals today.
   - The utm must come from THIS visit. `trackFunnel` spreads first-touch attribution and then `extra` (lib/funnel.ts:529-560), and `firstTouch()` returns the stored first touch (lib/attribution.ts:248), so a reminder click would otherwise be reported under the original Meta ad. Build:
     - `const now = parseAttribution(search, currentPath() ?? "/", new Date().toISOString())` (lib/attribution.ts:96)
     - `track("return_visit", { userId: id, utmSource: now?.utm_source, utmMedium: now?.utm_medium, utmCampaign: now?.utm_campaign, utmContent: now?.utm_content, utmTerm: now?.utm_term, fbclid: undefined })`
     - The explicit undefined keys clear first touch, and JSON drops them, so an untagged return reads as direct.
   - Consent gating is inherited from `trackFunnel`.

6. app/loading-wrapper.tsx:326-335. Capture `const search = window.location.search` synchronously at the top of the effect, before the async `getSession`. Then, inside `if (user) {`, call `trackReturnVisit(user, search)`.
   - This is the one place every signed-in page passes.
   - `language-provider.tsx:194` strips only `?lang=`, so utm survives.

7. public/manifest.json:
   - `"start_url": "/?utm_source=pwa&utm_medium=app"`
   - shortcuts `"/review?utm_source=pwa&utm_medium=shortcut"` and `"/upload?utm_source=pwa&utm_medium=shortcut"`
   - KEEP `"id": "/"` so installed apps are not treated as a new app.
   - public/sw.js handles navigations network-first with an offline fallback that is not keyed on the query, so the tagged URL is safe.
   - Android picks the manifest change up on its update check. iOS keeps the start_url captured at install, so old iOS installs stay untagged.

## Owner paste (required for rows to land; idempotent)
Re-run the alter block of db/funnel-events.sql after this merges. With W1-F's names it is:
```sql
alter table funnel_events drop constraint if exists funnel_events_event_check;
alter table funnel_events add constraint funnel_events_event_check check (event in (
  'page_view', 'view_content', 'lead', 'complete_registration',
  'initiate_checkout', 'purchase', 'upgrade_shown', 'demo_refused',
  'demo_sample', 'signup_submitted', 'claim_lost', 'first_pack',
  'share_created', 'share_saved', 'first_study', 'return_visit'
));
```
- Take the final text from the merged file, not from this brief, in case another W1 name lands.
- Detection: none needed in code. The route logs `[events] row dropped: 23514` per refused row, visible with `vercel logs`. The volume is about one row per active user per day.

Optional read-only readout the owner can run today (the "Now" half of product#7):
```sql
select p.user_id, count(distinct p.id) packs, min(p.created_at)::date first_pack,
       min(s.studied_at)::date first_study,
       (select count(*) from card_progress c where c.user_id = p.user_id) ratings
from packs p left join study_sessions s on s.user_id = p.user_id
group by p.user_id order by packs, ratings;
```

## Tests to add
- tests/funnel-log.test.ts:155: add both names to the "never go to Meta" loop.
- The list-drift test at :822 passes once the SQL lists are updated.
- tests/first-study.test.ts (stub localStorage and a PostgREST stub): no user means no request; `created=false` means no request; count 1 tracks once; count 3 does not track; a second call makes no request; an error does not track.
- tests/return-visit.test.ts:
  - signup day does not fire
  - yesterday's signup fires once, and the second call the same day does not
  - `?utm_source=reminder&utm_medium=email` is carried
  - with no utm and a stored Meta first touch, the payload has no utm (assert on the logged body)
  - no consent sends nothing
- tests/manifest.test.ts (new, small): `id === "/"`; start_url and every shortcut carry `utm_source=pwa`; every shortcut path exists as an app route.

## Wave 1 conflict risk
- lib/funnel.ts and db/funnel-events.sql: W1-F growth#12 already edited both lists. Textual conflict on the same lines, so rebase after F and merge by hand.
- app/api/events/route.ts: W1-E risk#5 may restrict which events the public route accepts (purchase, auth for registration). V does not edit the route, but confirm that the two new names stay accepted anonymously.
- app/pack/[id]/page.tsx:1396 and components/ReviewSession.tsx:206: W1-C2 rewrites the completion screens nearby. One-line edits, low risk.
- app/loading-wrapper.tsx: no W1 owner found in .claude/million/w1/*.md.
- public/manifest.json: no W1 owner.

## Effort
S.

## Revenue impact
2. It sells nothing directly, but return is the diagnosed bottleneck, and without first_study and return_visit (plus a channel tag) no Wave 2 retention change (H, P, R) can be shown to work.
