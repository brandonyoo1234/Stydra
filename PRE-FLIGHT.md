# Pre-flight: what only you can do before the ads run

Everything the code could do is done, and all four checks in AGENTS.md pass.
What is left are dashboard settings, one database statement and a phone in
your hand. In the order to do them.

Two of these are silent when they are wrong: **4.1** (the trial switch) and
**3.1** (the event constraint). Neither logs an error you would go looking for,
and the first one fails on the person furthest down the funnel — the one who
has already paid. Do those two even if you skip the rest.

## 1. Ship it

- the branch must be merged, pushed and deployed to Vercel before the ads run.
  Every "after deploy" below waits on this one.

## 2. Vercel (Production)

- `NEXT_PUBLIC_LS_DISCOUNT_CODE`: nothing to set. Unset means every checkout the
  app opens carries `LAUNCH30`, and the site now says so out loud — the
  discount is disclosed on the checkout wall, the nudge, the last-free-pack
  prompt and /upgrade, wherever `DISCOUNT_PERCENT > 0`. To switch the discount
  off later, set the variable to an **empty string** and redeploy: that removes
  the code from the checkout URL *and* every sentence about it in one move.
  `NEXT_PUBLIC_` values are baked in at build time, so changing it without a
  redeploy changes nothing.
- `NEXT_PUBLIC_LS_DISCOUNT_PERCENT`: nothing to set while the code really is
  30%. The default is 30 and it is the number now printed on four surfaces. If
  Lemon Squeezy says the code is some other percentage, set this to match —
  the site quoting a discount the checkout does not give is the kind of gap a
  chargeback is made of.
- `ANON_TRY_GLOBAL_PER_DAY` is `500` in Production. **Read, not assumed**, on
  2026-09-07. Nothing on this list needs the dashboard: the Vercel CLI is
  already signed in on this machine, and

  ```
  vercel env run -e production -- node -e 'console.log(process.env.ANON_TRY_GLOBAL_PER_DAY)'
  ```

  prints the value without writing anything to disk. It is safe to run in front
  of anybody — Vercel refuses to hand a Secret to `env run` at all and says so
  (`! 12 Secret values cannot be pulled`), so the only values it can print are
  the Config ones, which are already public in the built JavaScript or in this
  file. The full reading was `ANON_TRY_GLOBAL_PER_DAY=500`,
  `ANON_TRY_IP_PER_HOUR=25`, `REMINDER_ACTIVE_WITHIN_DAYS=14`,
  `NEXT_PUBLIC_UPGRADE_NUDGE_AT=2`, `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true`,
  `NEXT_PUBLIC_META_PIXEL_ID=2160446321210235`, and **both discount variables
  unset** — which is exactly the state the two bullets above describe, so the
  checkout really does carry `LAUNCH30` and the site really is quoting the
  number it charges. The fallback this bullet exists to rule out is 200, at
  which a paid campaign starts answering clicks with `429 demo_day_global` by
  the afternoon; it is ruled out.

## 3. Supabase (SQL editor)

### 3.1 Re-run `db/funnel-events.sql` — silent if skipped

- The whole file is idempotent; the part that matters is the
  `drop constraint if exists funnel_events_event_check` / `add constraint` pair
  at the end, which is the only part that reaches a table that already exists.
  It now lists **both** new events: `demo_sample` (a press of /try's "sample
  notes" button) and `signup_submitted` (the moment the sign-up form is sent,
  which is the denominator for every "started signing up and didn't finish"
  number). Until it runs, every one of those rows is dropped with a 204 and a
  `console.error` in the Vercel logs — nothing breaks, but two stages of the
  funnel report are simply blank.
- If the constraint in your dashboard has a different name, use the one shown
  under the table's Constraints tab.

### 3.2 Attribution columns

- Confirm `db/profile-attribution.sql` has been applied (the `signup_utm_*`,
  `signup_fbclid`, `signup_landing_path` and `signup_first_seen` columns on
  `profiles`). /claim now writes attribution the moment a demo pack is claimed;
  without the columns the pack still saves, but the purchase relay has no click
  id to send.

## 4. Lemon Squeezy dashboard

### 4.1 "Has a free trial" must be OFF on BOTH variants — silent if wrong

- Open each variant (Pro **and** Max) and check the trial switch in the
  dashboard. This is a thing to go and look at, not to assume: for months
  HANDOFF-CONVERSION.md told you to switch it **on**, and that advice is now
  inverted (see the `#no-trial` anchor in that file).
- Why it matters: a buyer on a trial arrives from the webhook with status
  `on_trial`, and `LIVE` in `lib/subscription.ts` is `["active", "past_due"]`
  — `on_trial` is deliberately excluded. So the webhook grants nothing, logs no
  error, and the single paying path fails on the one person who has already
  handed over a card. Nothing in the four checks can see this; only the
  dashboard can.

### 4.2 Tax setting — know which one it is

- The site now says **"Taxes are calculated at checkout."** on /upgrade and on
  every checkout surface. That sentence is true whether the store is
  tax-inclusive or tax-exclusive, which is why it is worded as *calculated at*
  rather than *added at* — but you should know which it is before the spend
  starts. If tax is added on top, a European buyer sees a total above the
  $7.99 / $24.99 that sold them, and that number should not be a surprise on
  the form.
- Check the Terms page does not contradict it. `/terms` section 5 now carries
  "Applicable taxes are calculated and shown at checkout by our payment
  provider, Lemon Squeezy." If you ever write a clause saying the listed price
  is the total charge, the two documents disagree and the Terms is the one a
  chargeback reads.

### 4.3 The discount code itself

- Make sure `LAUNCH30` exists, is **30%**, is **first payment only**, and is
  valid for both Pro and Max. The checkout link pre-fills it; if the code is
  missing Lemon Squeezy silently ignores it and the student pays full price
  after reading a page that promised a discount.
- First-payment-only is now a written promise: `/terms` section 5 says
  "Introductory discounts apply to the first payment only; renewals are charged
  at the listed price." A code that renews makes that sentence false.
- If any of those three facts is different, fix it in Lemon Squeezy rather than
  in the copy — or set `NEXT_PUBLIC_LS_DISCOUNT_PERCENT` (§2) to whatever the
  code actually gives.

### 4.4 Receipt destination

- Point the order-confirmation button at `https://stydra.xyz/dashboard` for
  both Pro and Max (it currently opens `https://stydra.xyz`). It's in each
  product's confirmation modal / receipt settings. Someone who has just paid
  should land in the app, not on the homepage.

## 5. Who is being paid — the legal identity gap

This is not a copy problem and no amount of editing fixes it. Both legal pages
identify the seller as a personal Gmail address (six times in the privacy
notice alone) and the word "Seoul". That is the whole of who is taking a
recurring $24.99 a month.

- **A legal name.** The registered business name if one exists, otherwise your
  own full legal name as sole trader. It goes in Terms section 1 and Privacy
  section 17, and as a one-line "Stydra is operated by …" in both footers.
- **A geographic contact address.** A real street address, not just "Seoul".
  The EU Consumer Rights Directive and the UK CCRs both require a trader's
  identity and address before a distance sale — and the careful EEA/UK consent
  machinery this branch ships sits inside a document that does not say who "we"
  are. A registered-agent or virtual-office address is normal for a one-person
  business and avoids publishing a home address.
- **A business registration number**, if one exists.
- **`support@stydra.xyz`, forwarding to your inbox.** The cheapest of the
  three and doable today — the domain is already verified for the pixel. Set
  the forward up *first*, then swap the address in `components/CopyEmail.tsx`
  (one constant, `EMAIL`) and in the two policy pages. Do not swap it before
  the forwarding works, or the refund promise points at a dead address.

Also waiting on you, smaller: `GDPR-POSTURE.md` records a decision date but the
question of how the organic-EU gap is closed is still open there. Everything
the new Privacy sections 12 and 13 say describes the machinery as it actually
behaves in code, so it stays true either way — but the memo is still waiting.

## 6. Meta — Ads Manager and Events Manager

- **The account can publish now: the Page is attached.** Meta Ads Manager
  account 943554044723985 needed two things it did not have — a verified phone
  number and a Facebook Page. Both are done. The Page is **Stydra**, at
  `facebook.com/profile.php?id=61594463870410`, and Business Settings → Pages
  now lists it as `ID: 1362252180296217`, `Owned by: Stydra`, with Brandon Yoo
  on full access. The "No Pages added" empty state that was blocking every ad
  is gone. A Page is the identity an ad is published *as*, so this was the last
  structural gate: there is now something for the creative to run under.

  This file used to leave that press to you, on the grounds that the sentence
  guarding it —

  > I agree to Meta Commercial Terms and Pages, groups and events policies on
  > behalf of Stydra business portfolio.

  — is a commercial contract with Meta accepted in the name of the business,
  and so a signature. That reasoning was put to the owner with the sentence
  quoted in full, and the owner answered "you do it". It was ticked and **Add
  Page** pressed on 2026-09-07 on that instruction, not on anyone's assumption.
  Recording it here because a term accepted on your behalf should be findable
  later by the person bound by it: you are bound by that sentence, and by the
  Meta Platform, Commercial, Advertising Standards, Self-Serve Ad, Product
  Catalog, Meta Business Tools, Customer List Custom Audiences, Lead Ad, Ad
  Creative Generative AI, Pages/Groups/Events and Meta Business AI terms listed
  on the MCP consent screen described in the next bullet.
- **Meta's ads MCP server is connected.** Meta ships one, remote-hosted, at
  `https://mcp.facebook.com/ads`. It is registered on this machine at user
  scope as `meta-ads`, so it is in `~/.claude.json` and offered in every
  project, and `claude mcp get meta-ads` now reads `Status: ✔ Connected`
  rather than `! Needs authentication`. Same instruction, same date.

  **What was granted, exactly.** The consent flow asks per asset class, and
  the narrow option was taken wherever it was available:

  - **Pages** — *current only*, one asset: Stydra. Not "all current and future".
  - **Businesses** — *current only*, one asset: Stydra (1252428293647578).
  - **Instagram** — *all current and future*, which was the only option that
    would proceed: the account has no Instagram account at all, so "current
    only" left zero selected and Meta disables Continue at zero. It therefore
    grants access to nothing that exists today, and would pick up an Instagram
    account created later without asking again. If that matters, revoke and
    re-grant once an Instagram account exists.
  - **Scopes**: `ads_management ads_read catalog_management business_management
    pages_show_list instagram_basic ads_mcp_management`.

  **The permission surface is still wide open, and that part is yours.**
  Business Settings → **Integrations** → **Ads MCP server** — reachable at
  `business.facebook.com/latest/settings/ads_mcp_server?business_id=1252428293647578`,
  though only *after* the nav item has been clicked once, because it is a
  scripted element with no href and the bare URL loads an empty shell — lists
  ad account **Stydra / 943554044723985** with all **7 of 7** actions allowed:
  edit or set any budget, create campaigns, create ad sets, create ads, edit
  targeting, edit creative, edit status. That is the full set. Meta's own
  consent screen put it plainly: *"Claude will have the same ad management
  permissions as you. You're responsible for any spend or changes it makes."*
  Whatever holds that token can publish a campaign and move a budget in the
  account you are about to fund, without a second confirmation from Meta. If
  that is more than you want an agent to be able to do, untick the destructive
  ones on that screen — it is a settings call, it is reversible, and nothing in
  this file depends on the wide setting. Narrowing it later does not retract a
  campaign that already published, so narrow it before you fund the account
  rather than after.

  Connecting it is a convenience, not a precondition: it is a faster way to
  read and change the account than clicking through Ads Manager. (An earlier
  session in this repo told you no such server existed. That was wrong: it
  came from searching Claude's own connector directory, which indexes what has
  been submitted to it and not what vendors ship. Meta's own console settled
  it.)
- CompleteRegistration match quality is 6.2/10 with fbc (click id) and phone
  missing — the fbc side is what this branch's tracking fixes address, verify
  in Events Manager after deploy.
- **Subtract your own runs from the baseline.** Every demo you press and every
  test signup you make lands in the same funnel as a real one. Before reading
  any rate, subtract your own QA rows — they are concentrated at the top of the
  funnel, so they make the demo→signup rate look worse and the signup→purchase
  rate look better than either is.
- What to expect after deploy, so the numbers don't read as broken:
  - PageView and ViewContent drop. The pixel now withholds them from robot
    user agents (Meta's own link fetcher included) — the same filter the
    first-party log got in 1369b90. Fewer events, same students.
  - Lead drops a little. It now fires only for a signed-out demo run and never
    for the sample pack (a canned pack is not a lead). The ad set optimises on
    Lead, so its learning starts from this definition — don't judge it against
    pre-deploy Lead counts.
  - **InitiateCheckout and Purchase both report the LIST price**, about 1.43x
    what LAUNCH30 actually charges on the first payment. So a reported $24.99
    Purchase is $17.49 received. ROAS read straight off Meta is overstated by
    that factor for every first payment; renewals are at list and are exact.
    (META-ADS-RUNBOOK.md section 8 has the arithmetic and the QA rows.)
- Placements: Threads is on by default under Advantage+ placements. The
  in-app-browser hint now covers Threads and TikTok as well as Instagram and
  Facebook, but those detector strings were written from documented user-agent
  shapes, not captured from a phone. Either do the Threads check below or keep
  batch 1 on Facebook and Instagram placements only.

## 7. Ten minutes on a phone, after deploy

- Open the ad link (`stydra.xyz/try?lang=en&utm_source=meta&...`) from inside
  Instagram, and once from Threads. The "open this in your browser" strip should
  show; "Copy link" should paste the full address including the
  `?lang=...&utm_...` part; and the demo, the claim and Google sign-in should
  all work from that pasted link in Safari or Chrome.
- The /auth Google button has never been pressed on a real phone. Press it.
- **The EEA/UK consent strip: the override half is now verified, the header
  half is still yours.** This said the strip had never run anywhere it could be
  seen. It has now, on the deployed site, in a browser, from a cleared origin:

  `https://stydra.xyz/try?region=eu&lang=en&utm_source=meta&fbclid=EUTEST999`
  shows the strip with Accept and Decline. Before either is pressed, `fbq` is
  undefined, no `connect.facebook.net` script is in the document, and **the
  origin has no cookies at all** — no `_fbc` and no `_fbp` despite an `fbclid`
  sitting on the URL, and no `stydra_anon`, so the first-party log is held back
  too. After pressing Decline, all of that is still true and the single cookie
  written is `stydra_consent`, which records the refusal. No request goes to
  facebook.com or to `/api/events`. That is opt-in, which is the posture the
  region needs, rather than opt-out with a banner over it.

  One caution about reading that result: `_fbc` and `_fbp` *did* appear on a
  first pass, and they were residue from ordinary non-EU browsing in the same
  tab, not from the EU path. Clear the origin's cookies before you re-check
  this, or you will find the same two and think it is broken.

  What is **not** verified is the part the override exists to bypass: whether a
  real European visitor is put on that path at all. That depends on Vercel's
  `x-vercel-ip-country`, which no override can exercise. So the strip works;
  whether it is *shown to the right people* still needs one visit from an EEA
  or UK IP, or a look at the header in a production request log. If it appears
  with `?region=eu` but never for a real European visitor, the header is the
  thing to check.
- After one real signup through the ad link, open the pixel in Events Manager
  and check the CompleteRegistration row: fbc should now be present. That is
  the item in §6 resolving.

## 8. Decisions left open (not blockers)

None of these stop the ads. They are the places a fixer stopped and said the
call was yours.

- **The landing page still shows $7.99 / $24.99 with no tax note.** The tax
  sentence lives on /upgrade, one screen after the price an ad visitor actually
  reads. If you want it earlier, the cheap home is a new
  `landing.pricing.taxNote` under the risk-reversal box — not appended to
  `riskBody`, which would bury the refund promise again.
- **`upgrade_shown` carries no email on two surfaces.** The nudge and the
  last-free-pack prompt both hold an email and send only the user id, so those
  impressions join to a person but match to Meta slightly worse than the wall's
  do. Same for the deep-dive and podcast walls, which now send the id (added
  this round) but have no email in scope to send.
- **`/try`'s "sample notes" button is now asynchronous** in the nine
  non-English locales — it fetches that locale's notes before filling the box,
  so on a slow connection the text lands a beat after the press. English, which
  is the campaign's locale, takes a synchronous path and never fetches.
- **`pack.demoBridgeTitle`** ("Only the flashcards, so far") now sits slightly
  at odds with a body that says the quiz already runs on them.

## 9. `db/profiles-plan-grant.sql` — the paywall is writable from the browser

> **Run on 2026-09-07**, against the production branch, and verified by the two
> checks below: twelve UPDATE columns and thirteen INSERT, with `plan`,
> `plan_updated_at`, `plan_subscription_id` and `customer_portal_url` in
> neither, `user_id` on INSERT only, and `service_role` still able to write
> `plan`. The rest of this section is kept as written — it is the reasoning,
> and the file is idempotent, so re-running it is a no-op rather than a risk.
> BOSS-LOOP.md records the check.

This belongs with section 3, and it is appended here because section 3 was
already written when it was found. The intro above says "one database
statement"; this is a second one, and it is the only item in this file that is
a security hole rather than a setting.

**Until this file is run, any signed-in student can give themselves Max.**
Supabase grants `authenticated` UPDATE on every column of every table by
default, and the publishable key carrying that role ships inside the client
bundle. Row-level policies decide *which row* a student may write, never which
columns, so:

```
PATCH /rest/v1/profiles?user_id=eq.<their own id>
  {"plan": "max"}
```

is a request they are entitled to make against their own row, and it is a Max
subscription for free. Nothing downstream disagrees with it: the row is theirs,
the value is one the app expects, and the Lemon Squeezy webhook is the only
other writer, so there is no reconciliation that would ever notice. It stays
until someone reads the table by hand. Everything the ads are for — the pack
quota, the card counts, the deep dives, the podcast — is on the other side of
that one column.

- **Run `db/profiles-plan-grant.sql` in the SQL editor.** It is idempotent, it
  is two `revoke`s and two `grant`s inside one transaction — the same lock aimed
  at UPDATE and at INSERT — and it is reversible with `grant update, insert on
  profiles to authenticated`. The header comment in the file explains where its
  column list comes from and why this is a column privilege rather than a
  policy.
- **Verify it, in the same editor.** Twelve UPDATE rows and thirteen INSERT
  rows, and `plan`, `plan_updated_at`, `plan_subscription_id` and
  `customer_portal_url` must be in neither list. `user_id` must be on the INSERT
  list and *not* on the UPDATE one — on an insert it is the value that says
  whose row this is, and on an update it is the filter, where granting it would
  let a row be retargeted at somebody else's account:

  ```sql
  select privilege_type, column_name
  from information_schema.column_privileges
  where table_name = 'profiles'
    and grantee = 'authenticated'
    and privilege_type in ('UPDATE', 'INSERT')
  order by privilege_type, column_name;
  ```

  An empty result for either verb means that `revoke` ran and its `grant` did
  not. With UPDATE empty, settings saves, the username save, the avatar save and
  the language switch are all broken; with INSERT empty, nobody can finish
  signing up at all, because the first save an account makes is the one that
  creates its row. Re-run the file in either case.
- **Then check a save still works**, signed in as a real account: change your
  username on /settings and reload. That exercises eleven of the twelve columns
  by proxy — they are granted by the same statement — and it is the one thing
  the test suite cannot check, because tests do not have grants.
- **Check the other verb too, on a throwaway account.** Revoking UPDATE narrows
  updates and nothing else, and a profile row is created *from the browser* the
  first time a student saves anything (`updateOrInsert` in lib/upsert.ts) — so
  for as long as INSERT stayed open, a brand-new account with no row yet simply
  chose what went on its first one: `POST /rest/v1/profiles {"user_id":
  "<their id>", "plan": "max"}` was the same Max subscription by the other verb,
  against a test board that was green either way. The file now closes both in
  the same transaction, and the INSERT half is the one that can lock students
  out rather than merely refuse them, so it is worth seeing for yourself. Sign
  up a throwaway account and finish onboarding: the username save at the end is
  the insert, and it must succeed. Then, signed in as that account before it has
  a row, `POST /rest/v1/profiles {"user_id": "<its id>", "plan": "max"}` must
  come back 403 with `42501` — permission denied for column plan — and the same
  request without `plan` must still succeed. Run this before the ads scale, and
  remember the success case leaves a real row behind.

## 10. The activation email — read one dry-run before it can send

Nothing to configure; this is one look at a number before the ads start filling
the table it counts.

The reminder cron now has a second message for accounts that have a pack and
have never rated a card — which is every account an advert buys, since `/claim`
writes a `packs` row and nothing else. It is capped at one send per account by
`profiles.last_reminder_sent`, it names no card count, and it links `/review`.
`REMINDERS-SETUP.md` has the whole of it; what belongs here is the check.

- **Hit the endpoint once with the secret** (it is dry-run wherever
  `RESEND_API_KEY` is unset, and reports rather than sends):

  ```
  curl -H "Authorization: Bearer $CRON_SECRET" https://stydra.xyz/api/cron/reminders
  ```

- **Read three fields.** `withActivation` is how many of these nudges tonight's
  run would send; `withDue` is the ordinary daily reminders; `activationKnown:
  false` means the "who has ever rated a card" read was truncated and the nudge
  was deliberately skipped for the night. On the day you deploy this,
  `withActivation` counts the accounts made in the last fourteen days that never
  started reviewing — if that number is large, look at `wouldEmail` before
  adding the key, because it is one mail each and it cannot be recalled.
- **The backlog is out of scope by design.** The fourteen-day window on the
  pack's own `created_at` means old dormant accounts are not mailed at all, so
  turning this on cannot become a blast at everyone who ever signed up.
