# MILLION-PLAN — making Stydra a $1M/year business

State doc for every session working on revenue. Written 2026-09-18 after an
8-lens audit (market, product, activation, retention, monetization, growth,
risk, live site) that produced 143 findings — all listed in Appendix A.
**Update the wave tables as items ship. Never delete a finding; mark it.**

---

## 1. The goal in numbers

$1M ARR is a subscriber count, not a vibe:

| Mix | ARPU / yr | Subscribers for $1M ARR |
|---|---|---|
| All monthly Pro ($7.99) | $95.88 | 10,430 |
| All yearly Pro ($59.99) | $59.99 | 16,670 |
| Realistic 60% yearly / 40% monthly | ~$74 | ~13,500 |

Working backwards through a consumer study-app funnel at benchmark rates
(Coconote / Turbo AI / StudyFetch / Cal AI class):

```
visitors ──(35% try the demo)──▶ demo users ──(30% create account)──▶ accounts
accounts ──(60% build a real pack)──▶ activated ──(4–6% pay within 30d)──▶ subscribers
subscribers ──(~8%/mo monthly churn, ~35%/yr yearly churn)──▶ retained base
```

≈13,500 retained subscribers needs roughly **300k–450k accounts** over the
life of the business, i.e. ~2–4M visitors. Every comparable app that got there
did it with **organic short-form video** (founder + paid student creators), a
**value-first demo**, a **paywall shown to nearly every new user at the moment
of peak value**, **annual as the default plan**, and **push notifications**
tied to an exam date. Stydra has none of those five today.

The product is not the problem. Unit economics are fine (~$0.04 AI cost per
Sonnet pack). The site is fast (110–160 ms), healthy, and translated into 10
languages. **The business is blocked by the funnel, not the engine.**

## 2. Where Stydra is today (verified 2026-09-18, lifetime unless stated)

- 100 accounts (22 in the last 30 days, 1 in the last 7). 59 packs ever.
- 36 real people ever built a pack; **25 of them built exactly one and left.**
- Last 7 days: 56 page views, 1 signup, **0 packs, 0 studiers.**
- **0 paying customers.** All three `plan='pro'` rows are the owner or comps.
- A price has been shown to **12 of ~99 accounts** (upgrade nudge at pack #2,
  pack offer only after a finished recall session).
- Meta ads: ₩70,028 spent → 1 signup → ₩0. Paused. Cold paid traffic cannot
  profitably sell a $7.99 product at ~$1.18/visitor.
- Outreach: 28 personal emails on 2026-09-13 → 0 human replies.
- Email channel (Resend on stydra.xyz) bounces at Gmail: "very low reputation".
- Lemon Squeezy: tax form pending ("Action required") → **payouts blocked**.

## 3. What the $1M study apps did (and what we copy)

| App | What got them there | What Stydra copies |
|---|---|---|
| **Coconote** (~$10M ARR) | Founder TikToks of recording a lecture → notes; paywall after first note; yearly default | Value-first demo on the landing page; paywall right after the first pack; yearly default |
| **Turbo AI / TurboLearn** | Student creator network paid per video; "upload lecture → notes + flashcards + quiz" in one tap | Creator engine (owner); one-tap full pack; quiz alongside cards |
| **Cal AI** ($30M+ ARR) | Hard paywall shown to 100% of users after onboarding; 80% annual; aggressive creator affiliate program | Price shown to every new account; annual plan; affiliate links |
| **StudyFetch** | Exam-date-driven study plan; "your exam is in 9 days" push | Exam date asked at signup, countdown on home, push reminders |
| **Quizlet / Knowt** | Millions of public, indexable user-made sets = SEO moat | Public pack library (opt-in) + readable share pages |
| **Duolingo** | Streaks + push + reverse trial (full product first, then take it away) | First pack built at Pro size, later packs show what Free loses; streak grace day |

Principle taken from all of them: **show the value before asking for anything,
then show the price to everyone while the value is still on screen.**

## 4. Diagnosis — the 6 walls between Stydra and $1M

1. **The front door asks for an account before showing value.** Every primary
   CTA on `/` goes to signup; the no-account demo is a ghost link. Paid
   visitors: 27/27 did nothing. (`activation#0`, `live#0`)
2. **Almost nobody sees a price, and Free covers almost the whole product.**
   12 of 99 accounts ever saw an offer; the first pack is a thin 10 cards with
   no felt loss; no annual plan; Max splits every prompt. (`monetization#0`,
   `market#1`, `market#2`, `product#1`)
3. **Nothing brings a student back.** No push, email bounces, exam date buried,
   session end asks for nothing. 25 of 36 pack-makers never returned.
   (`retention#0`, `retention#1`, `product#0`, `activation#3`)
4. **The only free growth loop is broken.** Shared packs show strangers a sign-up
   wall with zero cards, share pages are noindex, no share prompt, no referral.
   (`growth#0`, `market#3`, `growth#1`)
5. **Money can leak or be abused.** A payment with a missing user_id is logged
   and dropped; quotas race; the demo pool can be drained; forged events reach
   Meta. (`risk#1`, `risk#2`, `risk#3`, `risk#5`)
6. **No distribution engine.** No creator videos, no affiliate program, not
   listed in directories. This is the owner's lane (marketing), but the product
   must hand creators a demo worth filming and a link that pays them.
   (`market#0`, `growth#5`, `growth#7`)

## 5. Strategy — six pillars

### Pillar 1 — Value-first front door (wall 1)
- `/` hero primary CTA → `/try` ("Paste notes → get flashcards, no account").
  Signup becomes secondary. Headline says what it is in 3 seconds.
- `/try` → signup → claim carries the notes forward, never charges the demo
  against the free quota, and survives email confirmation in another browser.
- Log in visible on mobile. Signed-out `/upgrade` shows plans, not "Welcome back".
- Purchase intent from "Get Pro" survives signup.

### Pillar 2 — Paywall at peak value + annual default (wall 2)
**Pricing decisions (owner granted full control):**
- **Free:** 3 packs/month (unchanged), 10 cards/pack — **but the first pack is
  built at full Pro size (25 cards)** — a reverse trial. The student feels the
  real product, then sees what Free drops.
- **Pro monthly $7.99** (unchanged — Lemon Squeezy price, test-enforced).
- **Pro yearly $59.99 (= $5/mo, save 37%)** — new, shown as the default choice
  wherever Pro is offered. Code ships env-gated; it switches on the moment the
  owner creates the Lemon Squeezy variant and the URL is set in Vercel.
- **LAUNCH30** moves to the first purchase CTA visibly ("$5.59 first month").
- **Max $24.99** stays on `/upgrade` as a price anchor only; removed from
  in-flow prompts (pack offer, nudges, walls asking for Pro).
- Every free pack at the card cap shows the locked cards it didn't get
  ("15 more cards on Pro — Get 25 cards per pack").
  *Copy changed 2026-09-24 (2d0f697): it said "Unlock all 25", but paying
  never adds cards to a pack that exists — checkout buys the size of the next
  pack, so the button sells that.*
- Offer placement: under the cards on every free pack (not behind a finished
  recall session), under the study-session summary, and on the claim bridge.

### Pillar 3 — Return engine (wall 3)
- Session-complete screen: "Next review: tomorrow (N cards)" + **Remind me**
  (web push) + **exam date** input + Add-to-Google-Calendar fallback.
- Exam date asked in onboarding and after the first pack; countdown on home;
  scheduler never says "all clear" days before an exam.
- **Web push** via the existing service worker (VAPID keys set by CLI,
  `push_subscriptions` table), day 1/3/7 sequence then stop; due-cards push
  replaces bouncing email as the main channel.
- Streak grace day; XP rewards reviewing, not library size.
- Signed-in Instagram-webview users are told how to get back (open in Safari
  / add to home screen).

### Pillar 4 — Viral + SEO loop (wall 4)
- Shared packs readable by strangers; CTA to `/try?utm_source=share`.
- Share prompt with native share sheet after the first pack and quiz result.
- `share_created` / `share_saved` funnel events → measurable viral rate.
- Opt-in **public pack library** (indexed, in sitemap) → programmatic SEO.
- Referral: `?ref=` attribution first; reward later (Lemon Squeezy affiliates).

### Pillar 5 — Money safety (wall 5)
- Webhook: fall back to buyer email when user_id is missing; 500 (retry) if no
  account matches; variant-id mapping; ignore test-mode; paused/refunded
  downgrade.
- Atomic quotas (insert-then-count); fail closed on AI-cost routes.
- Pro/Max generate ceilings resized for Sonnet.
- `/try` per-IP daily cap; claim by anon id only.
- Public `/api/events` stops accepting forgeable conversion events.
- Account deletion refuses while a paid subscription is live.

### Pillar 6 — Distribution (wall 6, owner leads; product supports)
- Owner: 2–3 native TikTok/Reels a day of real notes → pack → quiz; recruit
  5–10 student creators at a flat fee + per-signup bonus with `?utm_source=`.
- Owner: Lemon Squeezy affiliate program; AlternativeTo / TAAFT / Futurepedia /
  Product Hunt listings pointing at `/try`.
- Product: `/try` must be filmable in one take (fast, pretty, obvious result).

---

## 6. Execution waves

Each wave: ≤8 agents in isolated worktrees, one branch each → one integrator
merges, runs the four AGENTS.md checks, pushes to `main` (auto-deploys
stydra.xyz) → one verifier checks production. Then the loop question is asked
again: **"what is still stopping this from being a $1M website?"**

### Wave 1 — code-only, highest leverage (started 2026-09-18, **complete 2026-09-18**)

| Agent | Scope | Findings |
|---|---|---|
| W1-A front door | Landing hero/nav/pricing cards, mobile header, copy truth | activation#0, live#0, live#2, live#4, live#6, live#8, live#14, live#21–25, monetization#3, activation#9, live#9, growth#14, activation#16, product#17 |
| W1-B try→claim | Demo quota, notes carry-over, IP caps, claim by anon id, /try UX | activation#1, activation#2, activation#11, risk#3, risk#11, live#10–12, product#6, live#7 (the 'no reviews' line) |
| W1-C1 pack conversion | Locked tiles, offer placement, Max out of in-flow, offer copy, upgrade_shown on view | monetization#0, market#1, product#2, market#4, monetization#4–6, market#9, monetization#9 |
| W1-C2 pack return hooks | ?study=1, session-complete next review + exam date + calendar, share prompt, exam date prompt | activation#7, product#0, retention#1 (UI half), activation#3, retention#2 (pack half), growth#3 |
| W1-D generate/upload/onboarding | Reverse-trial first pack, fail-safe cardTarget, onboarding exam date + skip, upload tweaks | product#1, risk#7, activation#4, activation#6, market#6, activation#13–15, retention#2 (upload half), risk#12, product#11 |
| W1-E money safety | Webhook fallbacks, atomic quotas, Sonnet ceilings, events hardening, cron compare, delete guard | risk#1, risk#2, risk#5, risk#6, risk#9, risk#10, risk#13, risk#14, risk#15–17, product#20 |
| W1-F share/growth | Readable shares, share CTA, 404s, share events, invite previews, KakaoTalk/Line | growth#0, market#3, growth#2, growth#16, growth#12, growth#11, growth#9, growth#6, growth#8 |
| W1-G upgrade + auth | Yearly plan (env-gated), signed-out /upgrade, auth page mode/title, BrowserHint placement | market#2 (code), monetization#1 (code), live#5, live#24, activation#5, monetization#7, market#8, monetization#11 |

#### Batch 1 status (W1-A, W1-B, W1-E, W1-F — merged 2026-09-18)

Integration branch `million/w1-int-1`; gate on the merged tree: tsc 0 errors,
build 76/76 static pages, eslint silent, `npm test` fail 0. C1, C2, D and G are
the next batch.

- **Shipped — W1-A front door:** activation#0, live#0 (hero, nav and closing
  CTA lead to `/try`; signup demoted to secondary), live#6 (eyebrow says what
  the product is), live#2 (Log in visible on mobile), live#21, live#22, live#23,
  live#25, live#4 + monetization#3 (Get Pro/Max keep `/upgrade?plan=` through
  signup, all 10 homepages), activation#9 + live#9 (one speed claim, "about 20
  seconds"), live#14 (LAUNCH30 first month on the Pro card, computed by
  `lib/launch-price.ts`), live#8 (/vs FAQs quote Free's tutor replies),
  growth#14, activation#16, product#17, live#18.
- **Shipped — W1-B try→claim:** risk#11 (claim by anon cookie only),
  activation#2 (claimed demo not charged), risk#3 (IP caps 5/hour and 10/day),
  activation#11 (sample pack is not a first pack), activation#1 (/try notes
  carried to `/upload?draft=try`), live#1 code half (`/claim` with no pack
  asks for the paste), product#6 (/try on `AI_GENERATE_MODEL`), live#12,
  live#11, live#10.
- **Shipped — W1-E money safety:** risk#1 (webhook matches by buyer email,
  500 on paid-but-unmatched), risk#9 (variant ids first), risk#13 (test-mode
  deliveries ignored), risk#14 (paused and refunded lose the plan), risk#6 and
  risk#12 (fair-use ceilings resized for Sonnet: generate base 10/month, so Pro
  30 and Max 80; free extract and YouTube 10), risk#2 (insert-then-count
  metering, 503 when usage can't be read), risk#5 (`/api/events` refuses
  `purchase`; registration and checkout need a session), risk#17, risk#16,
  risk#15, risk#10 (paid accounts must cancel billing before deletion),
  product#19, product#20.
- **Shipped — W1-F share/growth:** growth#0 + market#3 (shared packs readable
  signed out; Save needs an account), growth#2, growth#16 (real 404), growth#12
  (share_created / share_saved), growth#11 (saved copies keep study guide and
  key concepts), growth#9 (invite previews), growth#6 (KakaoTalk and LINE
  detected), growth#8 (llms.txt share line made true).
- **Held back at integration:** W1-A's Free-card note "your first pack is built
  at full Pro size — 25 cards". It depends on W1-D's reverse trial, which is not
  in this batch, so it would have sold a pack nobody gets. Removed from the page
  and all 10 dictionaries; the translations are in commit 7e9e8b9. **W1-D must
  put it back in the same change that makes it true.**
- **Skipped:**
  - activation#12: no social proof invented (owner rule).
  - live#24: `app/auth/**` belongs to W1-G.
  - live#3: a graded typed-answer step on /try needs a new unauthenticated AI
    grading call with its own caps and metering. Moved out of this wave.
  - growth#11, friend-request half: an unasked social write outside F's scope.
  - growth#6, `kakaotalk://web/openExternal` redirect: it lands in `app/auth`,
    which belongs to W1-G.
  - live#7 ("no reviews" line): listed in the table, but not in B's brief.
- **Owner / operator actions this batch created:**
  1. **Vercel:** `ANON_TRY_IP_PER_HOUR` is set in production and overrides
     B's new default of 5 (risk#3 does nothing until it is removed or set to 5).
     `ANON_TRY_IP_PER_DAY` is unset, so the default of 10 applies.
  2. **Supabase SQL editor:** re-run `db/funnel-events.sql`. Until then the
     check constraint rejects `share_created` / `share_saved`, and the share
     loop stays unmeasured.
  3. **Lemon Squeezy webhook:** add the `subscription_paused` and
     `subscription_payment_refunded` events (risk#14). You can also set
     `LS_VARIANT_PRO` / `LS_VARIANT_MAX` in Vercel (risk#9); the name fallback
     works without them.
  4. **Vercel:** set a fresh `UNSUB_SECRET` (risk#16). Links keep working without
     it because `CRON_SECRET` is set and keeps signing. `ANON_IP_SALT` is
     already set.
  5. Lemon Squeezy test-mode purchases no longer grant a plan unless
     `LS_ALLOW_TEST_MODE=1`. Deleting a paid account now asks for billing to be
     cancelled first.

#### Batch 2 status (W1-C1, W1-C2, W1-D, W1-G + `million/sec-profiles` — merged 2026-09-18)

Integration branch `million/w1-int-2`; gate on the merged tree: tsc 0 errors,
build 76/76 static pages, eslint silent, `npm test` fail 0 (5,000 passing).
With this batch Wave 1 is complete — all eight agents merged.

- **Shipped — W1-C1 pack conversion:** monetization#0 (the offer leads with the
  cards *this* pack lost — padlocked tiles and "Get {cards} cards per pack" —
  not "unlimited packs"; the button said "Unlock all {cards} cards" until
  2d0f697 on 2026-09-24, a promise checkout never kept), market#1 (offer moved from the page foot to directly
  under the flashcards), market#4 (a Pro-size first pack gets the quiet
  reverse-trial line instead of a sales panel), monetization#9 (`upgrade_shown`
  fires from an IntersectionObserver over the panel, once per screen, so the
  denominator counts what was actually on screen), monetization#5 +
  monetization#6 (no in-flow prompt sells Max: out of `UpgradePrompt`, out of a
  Pro `UpgradeWall`, out of the free home banner; kept on /upgrade, the podcast
  wall and Max-badged rows), live#15 (a Pro subscriber is no longer asked "want
  unlimited?" — the line names what Max adds, in 10 locales), monetization#11
  (the pack-quota refusal says "Resets on the 1st.", route sentence and 10
  locales), product#2, market#9.
- **Shipped — W1-C2 pack return hooks:** activation#7 (`/pack/<id>?study=1`
  deals the deck on mount), monetization#4 (the study summary carries the same
  offer node the recall summary does, one counted impression), retention#1 UI
  half + activation#3 (every session ends on `components/SessionNextSteps`:
  the named next-review day and its card count, an exam-date field, and a
  Google Calendar link for each), retention#2 pack half (the exam-date ask
  moved under the pack header; the Study plan section is gated on a date
  existing so nothing asks twice), growth#3 (one dismissible, per-account
  "send this pack to whoever you study with" card).
- **Shipped — W1-D generate/upload/onboarding:** product#1 + risk#7 (**the
  reverse trial**: a free account with no prior `generate` row builds
  `PLAN_CARDS.pro` cards — `isFirstFreePack` in lib/rate-limit.ts, all-time and
  fail-safe; `cardTarget(null/""/undefined)` is now free rather than max, so an
  unreadable plan no longer hands out an unlimited pack; `FIRST_PACK_TERMS` in
  Terms 5 is derived from the two numbers), the **landing note restored** on
  both landing surfaces and in all 10 dictionaries in the same change that made
  it true (the batch-1 hold-back, 29f1763, is reverted), product#11 (the prompt
  asks for 2–4 fill-in-the-blank cards), activation#14 (a new account's upload
  screen no longer opens on "0 of 3"), activation#13 ("Photo / file" tab and a
  photo hint), activation#4 + market#6 (onboarding step 2 asks one optional
  "when is your exam?" instead of listing four features; the answer waits in
  account-scoped storage, `lib/exam-intent.ts`, and lands on the first pack),
  activation#6 (the saved-pack banner goes straight into study), activation#15
  ("We picked a name for you" when the box came pre-filled).
- **Shipped — W1-G upgrade + auth:** market#2 + monetization#1 (**Pro yearly
  $59.99** — $5.00/month, 37% off — through `billingFor`/`checkoutUrl`/
  `CheckoutLink`, env-gated on `NEXT_PUBLIC_CHECKOUT_PRO_YEARLY` so nothing
  changes until the owner creates the variant), live#5 (**/upgrade left
  `PROTECTED_ROUTES`**: the one page that names a price no longer bounces
  strangers to a sign-in form; buy buttons become "create an account" links
  carrying `?plan=`), activation#5 + retention#3 (BrowserHint variants: a short
  line under the auth form, and a "you're in Instagram's browser" strip at the
  top of the signed-in home — aimed at the 25-of-37 who built one pack and
  never came back), live#24 (the auth tab title follows the mode; "Forgot
  password?" only in sign-in mode), monetization#7 (the discounted first
  payment rides the primary CTA, and the anchor argues the price the reader is
  actually looking at).
- **Shipped — `million/sec-profiles` (new, off-audit):** the "Public profiles
  are viewable by authenticated users" RLS policy let any signed-in account read
  every other user's Lemon Squeezy customer-portal link, plan, subscription id
  and ad attribution. Every read of other people goes to a `public_profiles`
  view (id, user_id, created_at, username, avatar_url) and falls back to
  `profiles` exactly once, only on "relation does not exist", so the code is
  correct both before and after the migration. **`db/public-profiles.sql` must
  be run — see the owner action below.**
- **Skipped:**
  - activation#4, the optional *subject* half: it needs a DB column
    (`exam_dates` holds only a date) and this wave allows no migrations; an
    input whose answer is thrown away is worse than not asking. → Wave 2.
  - product#0, the push half: the calendar link is the delivery channel for
    now. Web push (service worker, subscriptions table, VAPID, cron) is Wave 2
    by instruction.
  - product#8: podcast quotas unchanged by design; its Max-out-of-in-flow half
    shipped as monetization#6.
  - activation#8: overridden by the reverse-trial decision — on a Pro-size pack
    the line sits under the cards, below "Start studying" in weight.
  - live#24, the "default to signup when `redirect=/upgrade`" clause: live#5
    removed the gate that produced unmarked bounces.
  - product#15, risk#12: already satisfied in code (risk#12 shipped on W1-E).
  - market#8, monetization#8: OWNER — Lemon Squeezy dashboard only.
- **Owner / operator actions this batch created:**
  1. **Supabase SQL editor — SECURITY, do this first:** run
     `db/public-profiles.sql`. Until it runs, every signed-in account can still
     read every other user's billing link, plan, subscription id and ad
     attribution. The deployed code works before and after.
  2. **Lemon Squeezy + Vercel:** create the Pro yearly variant ($59.99/year,
     name must contain "Pro") and set `NEXT_PUBLIC_CHECKOUT_PRO_YEARLY` to its
     checkout link. The yearly toggle, the per-month figure and the savings
     line are all written and tested, and all of it stays invisible until that
     variable is set.
  3. **Lemon Squeezy (already on the §7 list, now blocking revenue copy):**
     the confirmation modal title/message/button back to stydra.xyz
     (monetization#8), and the price/discount strategy decision (market#8).

### Wave 2 — needs a DB migration or keys (I run these via Supabase SQL editor + Vercel CLI)
- Web push end to end (VAPID via CLI, `push_subscriptions`, cron sender,
  opt-in at session end, day 1/3/7 sequence). (retention#0, retention#9,
  retention#12)
- Home retention: exam countdown, streak keeper, grace day, XP formula,
  webview way-back, install prompt after first session. (retention#3, #5, #6,
  #8, #13, #14, activation#10)
- Exam-aware scheduler. (retention#10)
- `packs.source_text` → better quiz, "15 more cards" (Pro), chat grounded in
  the pack. (product#3, product#4, product#16)
- Public pack library + sitemap. (growth#1, market#10)
- Funnel events: first_study, return_visit, reminder utm tags. (product#7,
  retention#11, retention#15)
- Reminder cron: never-built-a-pack nudge (push first), static subjects.
  (retention#7, product#14)

#### Batch A status (merged 2026-09-18 from `million/w2a-int`)

Gate on the integrated tree: tsc 0 errors, `npm run build` 76/76 static pages,
eslint silent, `npm test` fail 0 / pass 5,076.

- **R — reminder subjects, tagged links, never-built-a-pack nudge. SHIPPED.**
  Every link in every reminder now goes through `reminderUrl` and carries
  `utm_source=reminder` + medium + campaign, so a return can finally be
  attributed; until now all of them were untagged. The AI subject call is
  **deleted**, not made opt-in: the templated path was the branch that only ran
  with no `ANTHROPIC_API_KEY`, i.e. never in production, so every rule its tests
  proved was being proved about dead code. Subjects now always come from the ten
  dictionaries. The no-pack nudge is gated four ways (no pack, never emailed,
  not signup day, within 14 days of signup), so the 62-account backlog is
  deliberately *not* mailed. Kill switch `REMINDER_NOPACK=0`, default on.
- **H — exam countdown, streak keeper, grace day, install-after-first-session.
  SHIPPED.** The install prompt now waits for a completed session and a "no"
  expires instead of being permanent.
- **S — exam-aware scheduler. SHIPPED.** `clampToExam` shortens an interval so
  no card is scheduled past the student's exam; wired through the pack screen,
  `/review` and `/weak-spots`. A pack with no exam date, or a failed date read,
  schedules exactly as before.
- **V — `first_study` and `return_visit` funnel events. SHIPPED DARK.** The code
  is live but **the two names are refused by the production CHECK constraint
  until `db/funnel-events.sql` is re-run** — see owner-items.md. Verified by
  reading the write path: `logEvent` swallows transport and server failures
  (`try/catch` + `.catch(() => {})`), `track()` never rethrows, and both call
  sites are fire-and-forget, so the refusal costs a log row and cannot break a
  rating, a page load or surface an error. Until the SQL is run the two events
  simply do not accumulate.

Not in this batch: **P, T and L are deferred to the next session** and branch
from R, S and V respectively.

#### Batch B status (merged 2026-09-18 from `million/w2b-int`)

Gate on the integrated tree: tsc 0 errors, `npm run build` **81/81 static
pages** (79 before, plus `/api/push/key` and `/api/push/subscribe`), eslint
silent, `npm test` fail 0 / pass 5,155.

T and L reached `main` ahead of this integration — `f6f6c40` and `eec19a4`,
merged by the session running alongside this one — so `million/w2b-int` carries
only the `--no-ff` merge of P. Both were re-verified as ancestors of
`origin/main` with `git merge-base --is-ancestor` rather than assumed, and
re-merging them answered "Already up to date". One conflict, in
`HANDOFF-CONVERSION.md`, and it is the batch-A failure mode exactly: `main` said
1,489 and P said 1,477, **neither was right**, and the true merged leaf count is
**1,497**, recomputed with the same counter `tests/docs.test.ts` uses. Two
branches bumping one tripwire number is now a pattern, not an accident.

- **P — web push end to end. SHIPPED, and it needs nothing from the owner.**
  The brief asked for a `push_subscriptions` table and VAPID keys pasted into
  Vercel; neither ships, because both would have left the feature dead until
  somebody did something. Subscriptions live in `auth.users.app_metadata.push`
  (service-role writable, student-unwritable, and already in every `listUsers`
  page the cron fetches, so the send half costs no extra query); the VAPID pair
  is **derived from `CRON_SECRET`** by HKDF when the explicit env vars are
  absent, and the cron already refuses to run without that secret. So push
  works on deploy with zero pastes. Cap of one subscription per account,
  because `app_metadata` rides in every access token. `/api/push/subscribe`
  validates the endpoint against an allowlist of the three real push services
  (suffix matches are true suffixes, so `…mozilla.com.attacker.test` fails) —
  an authenticated SSRF is otherwise exactly what "POST to a URL the client
  chose" means. The day 1/3/7 never-built-a-pack nudge sends over push without
  touching `profiles.last_reminder_sent`, so a push can never decide who gets
  an email tomorrow. Reminder links now carry `utm_source=push` for the push
  half and keep `utm_source=reminder` for email.
- **T — quiz and tutor grounded in the pack's source. SHIPPED DARK.** The
  column `packs.source_text` does not exist in production, and this batch could
  not add it. `lib/pack-source.ts` asks for it, recognises the one error that
  means "no such column" (`42703`, or `PGRST204` from PostgREST's cached
  schema), remembers it for the life of the process and falls back to today's
  behaviour with no retry storm. The write is an `UPDATE` **after** the insert
  rather than a field in it, because PostgREST refuses an entire insert that
  names an unknown column — as a field it would have cost a student the pack
  they spent quota on. `/api/chat` and `/api/quiz` both wrap the read in
  try/catch and contribute `""` when there is nothing, so today's prompt bytes
  are unchanged. One paste turns it on: see owner-items.md.
- **L — public pack library + sitemap. SHIPPED WITH AN EMPTY SHELF, on
  purpose.** `/library` is live and `CURATED` in `lib/public-library.ts` is
  `[]`, with `tests/public-library.test.ts` failing the moment anything is
  added — the tripwire reads "a pack was added to CURATED: was its owner
  asked?". Nothing is listed because no pack on this service has an owner who
  was ever asked: the homepage FAQ promises the opposite in ten languages,
  pressing Share mints a group-chat link and not a publication, and a select
  naming `packs.is_public` comes back `42703`, so there is no column where a
  yes could have been recorded. `LIBRARY_LISTED` is one boolean driving the
  page's robots tag, its body and its sitemap entry together, so the three can
  never disagree; every share link that exists today keeps the `noindex` it has
  and the sitemap is byte-identical to yesterday's. The column that would let a
  student say yes is in owner-items.md.
- **Fixed at integration** (both in `lib/push-store.ts`, both cases of a comment
  being truer than its code):
  1. `patchMeta` documented "returns false rather than throwing", and
     `runPushSends` walks the account list with no per-user catch — but
     `getUserById` / `updateUserById` reject from the layer under GoTrue on a
     socket reset or DNS failure. One unreachable account would have ended the
     whole push pass. The body is now in a `try`.
  2. `removeSub` claimed a DELETE on `/api/push/subscribe` called it. That route
     exports only POST; the only caller is the cron's 404/410 arm. Turning
     reminders off is still the Settings switch, which `prefsVerdict` reads from
     the same `profiles` row the email half reads, so one "no" silences both
     channels.
- **Checked by reading the code, not the reports:** the cron's auth is still the
  single `if (!secret || !sameSecret(...)) return 401` branch, with no separate
  answer for an unset secret, and the push pass sits after the email loop with
  its own per-send try/catch, so it cannot kill the email half. Nothing P added
  asks for notification permission on load — `Notification.requestPermission()`
  is reached only from the click handler in `components/PushAsk.tsx`, which is
  rendered only from the two session-summary screens. `stydra/vapid` and
  `CRON_SECRET` are absent from `.next/static` in the built bundle.
- **Owner / operator actions this batch created:** none are required. Two
  optional pastes (`packs.source_text`, `packs.is_public`) and one set-once
  env-var decision (`VAPID_*`) are written out in full in
  `.claude/million/owner-items.md`. Push, `/library` and the fallback path all
  work untouched.

### Wave 3 — depth and polish
- Landing page length/perf (lazy below-fold), real screenshots. (live#17,
  live#19, activation#17, live#13, live#7)
- Stories-format quiz result share card. (growth#13)
- Friends/leaderboard invite to non-users + `?ref=`. (growth#10)
- Large PDFs parsed client-side. (risk#0, product#18)
- Tutor answers directly then checks. (product#13) Solver parallel calls.
  (product#12) Source anchors on cards. (product#10)
- CSP report-only. (risk#18) Cancel save offer (market#12, once payers exist).

### Deferred on purpose
- Native app wrapper (market#11) — only once organic video produces signups.
- Lecture audio upload (product#9) — only if one-pack users ask for it.
- Model switch to Sonnet 5 (product#21) — cards aren't wrong, they were thin.
- Trials (market#7) — only on yearly, only after yearly exists.

---

## 7. Owner-only checklist (logins I must not do)

1. **Lemon Squeezy** (log in at app.lemonsqueezy.com):
   - Fill the **tax form** (payouts are blocked until done).
   - Pro product → **add variant "Pro Yearly" $59.99/year** (name must contain
     "Pro"). Copy its checkout link → give it to Claude or set
     `NEXT_PUBLIC_CHECKOUT_PRO_YEARLY` in Vercel.
   - Rewrite Pro/Max descriptions (currently say "10 packs per month").
   - Confirmation modal: title "You're on Stydra Pro", button "Start using
     Pro" → `https://stydra.xyz/dashboard`.
   - Turn on **Affiliates**; restrict LAUNCH30 to first payment of any Pro.
   - Check whether sub 2483027 (owner's school account) is still billing you.
2. **Supabase**: confirm `api_usage` RLS denies user deletes (query in
   `risk#4`); decide on "Confirm email" (off = demo pack can't be lost).
3. **Email**: Gmail Postmaster Tools for stydra.xyz; DMARC `rua=`; consider a
   `mail.` subdomain or Workspace sender; support@ forwarder.
4. **Search Console / Bing**: request indexing for the 10 listed URLs.
5. **Directories**: AlternativeTo, There's An AI For That, Futurepedia,
   Product Hunt → `/try?utm_source=<dir>`.
6. **Creators**: the video engine in Pillar 6.

## 8. The loop

After each wave ships and is verified live, re-run the question with fresh eyes
(a short audit against production + funnel_events), append findings to
Appendix B, and schedule the next wave. Metrics to read each loop:
`/` → `/try` click rate, try → signup, signup → first real pack, price-seen
rate (target: >80% of accounts), checkout opens, purchases, D1/D7 return,
share_saved per pack.

## 9. Progress log

- 2026-09-18 — audit complete (143 findings), plan written, Wave 1 launched.
- 2026-09-18 — Wave 1 batch 1 (A, B, E, F) merged and pushed to `main`. The first-pack-at-Pro-size note was held back until W1-D ships. Four owner/operator actions are listed under §6 "Batch 1 status". C1, C2, D and G are next.
- 2026-09-18 — **Wave 2 batch A merged and pushed to `main`** from `million/w2a-int` (R, H, S, V; `--no-ff`, all four independent). Gate: tsc 0, build 76/76, eslint silent, `npm test` fail 0 / pass 5,076. One conflict, in `HANDOFF-CONVERSION.md`: R and H each bumped the key-parity number to a different value (1,466 vs 1,462) and **neither was right** — the true merged leaf count is **1,469**, recomputed with the same counter `tests/docs.test.ts` uses rather than taking a side. Reminder links are tagged for the first time; the exam clamp is live; the AI subject call is gone. `first_study`/`return_visit` are **dark until the owner re-runs `db/funnel-events.sql`** — the refusal is silent by construction and costs only log rows. **P, T and L are deferred to the next session and branch from `million/w2-R`, `million/w2-S` and `million/w2-V`** — those three branches are kept for that reason.
- 2026-09-18 — **Wave 1 complete.** Batch 2 (C1, C2, D, G) plus the off-audit `million/sec-profiles` merged and pushed to `main` from `million/w1-int-2`: tsc 0 errors, build 76/76 static pages, eslint silent, `npm test` fail 0 / pass 5,000. The reverse trial ships, so the held-back Free-card note is back on both landing surfaces; /upgrade is readable signed out; Pro yearly is written and waits on one Lemon Squeezy variant; no in-flow prompt sells Max any more. Three owner actions under §6 "Batch 2 status" — **the Supabase `db/public-profiles.sql` paste is a live security hole until it is run.** Next: verify production, then re-ask the loop question and schedule Wave 2.

- 2026-09-18 — **Wave 2 batch B merged and pushed to `main`** from `million/w2b-int` (P, T, L). T and L had already landed on `main` from the session running alongside this one (`f6f6c40`, `eec19a4`), proven with `git merge-base --is-ancestor` rather than assumed, so the integration branch carries only the `--no-ff` merge of P. Gate: tsc 0, build **81/81** static pages, eslint silent, `npm test` fail 0 / pass 5,155. One conflict, the same one as batch A: `HANDOFF-CONVERSION.md`'s key-parity number, 1,489 on `main` against 1,477 on P, **both wrong**; the true merged count is **1,497**, recomputed with the counter `tests/docs.test.ts` uses. Web push ships **needing nothing from the owner** — no table (subscriptions live in `auth.users.app_metadata`), no keys (the VAPID pair is derived from `CRON_SECRET`), and permission is asked only at the end of a finished session. `packs.source_text` ships **dark** behind a `42703`/`PGRST204` probe, and `/library` ships **with an empty shelf on purpose** — no pack here has an owner who was ever asked, the FAQ promises the opposite in ten languages, and `tests/public-library.test.ts` fails if anything is added to `CURATED`. Two integration fixes in `lib/push-store.ts`, both where a docstring promised more than the code did; the worse one would have ended a whole night's push pass on one unreachable account. Three optional owner items, none blocking, all in `owner-items.md`.

---

## Appendix A — every flaw found (143, from 8 independent audits, 2026-09-18)

Severity 5 = blocks revenue outright, 1 = polish. `OWNER` = needs a login or decision only the owner can make. IDs are `lens#n` so status can be tracked in the wave tables.


### analytics

- **[2] The sample pack counts as "first pack", inflating built-a-pack and activation numbers** (`activation#11`, effort S)  
  Fix: Remove the trackFirstPack call from DemoPackOffer (or fire a separate sample_pack event), and exclude titles ending in "(sample pack)" when counting pack-makers.
- **[2] Share and invite actions aren't tracked, so the viral rate can't be measured** (`growth#12`, effort S)  
  Fix: Add "share_created" and "share_saved" to FunnelEvent and FUNNEL_EVENTS, and fire them from generateShareLink and from runSavePack's success branch. Then viral rate = share_saved per share_created per pack-maker.
- **[2] 'upgrade_shown' fires on page load, not when the offer is actually seen** (`monetization#9`, effort S)  
  Fix: For the pack-foot ProOffer, fire upgrade_shown from an IntersectionObserver on the offer element instead of on load.

### checkout

- **[3] Landing-page 'Get Pro' and 'Get Max' buttons drop purchase intent at signup** (`monetization#3`, effort S)  
  Fix: Use signupPath('/upgrade') for the Pro and Max cards in app/landing-page.tsx and components/LocalizedLanding.tsx. /upgrade is already in PROTECTED_ROUTES (lib/protected-routes.ts:35), so the sign-in redirect round-trips; confirm /onboarding forwards the redirect.
- **[1] A refunded buyer keeps Pro until the subscription expires** (`monetization#10`, effort S · OWNER)  
  Fix: No code: when issuing a refund in LS, also cancel the subscription with 'end immediately' so subscription_expired fires. Write it down in the owner runbook.

### copy

- **[3] Headline doesn't say what the product is within 3 seconds** (`live#6`, effort S)  
  Fix: Keep the H1 and add a one-line eyebrow above it in en.ts hero copy: 'Paste your notes → flashcards + a quiz in seconds'. Or rewrite the H1 to 'Turn your notes into flashcards that quiz you.'
- **[3] /vs pages still say the AI tutor is Pro-only, contradicting the free plan's 10 tutor replies** (`live#8`, effort S)  
  Fix: Edit the three FAQ lines to 'Free includes 10 AI tutor replies a month; unlimited is on Pro; audio recap is on Max', and add 'freeF7: 10 AI tutor replies a month' to the landing Free card in en.ts and all locales.
- **[2] Contradictory speed promises on the landing hero** (`activation#9`, effort S)  
  Fix: Pick one honest number measured from production logs (e.g. "cards appear in seconds, full pack in under a minute") and use it in all three strings across the locales.
- **[2] Speed claims contradict each other and the measured result** (`live#9`, effort S)  
  Fix: Pick one claim, 'about 10 seconds', and replace the other strings in lib/i18n/dictionaries/en.ts (and the /pdf-to-flashcards metadata title).
- **[2] Mobile landing page is 12,680px (about 15.6 screens) with three sections making the same claim** (`live#17`, effort M)  
  Fix: Merge the three into one section in app/landing-page.tsx and move pricing up directly after 'How it works'.
- **[2] Pro description leads with browser caveats** (`live#18`, effort S)  
  Fix: Shorten to 'Unlimited AI tutor — type or talk' and move the browser note to the FAQ.
- **[2] The pack-page Pro offer leads with 'unlimited packs' to users who still have packs left** (`monetization#6`, effort S)  
  Fix: Lead with what this pack is missing: 'This pack has 10 cards. Pro makes 25 from the same notes, plus an AI tutor with no cap — $7.99 a month.' Update en.ts and the 9 other dictionaries.
- **[1] The username step is pitched as a social feature at the moment the user wants their first pack** (`activation#15`, effort S)  
  Fix: Change the copy to "We picked a name for you - change it anytime" with the pre-filled name, and make Continue the obvious single tap (or auto-accept the freeNameFor name and let users edit it in settings).
- **[1] The 38-word hero subtitle is long for a phone-sized first screen** (`activation#16`, effort S)  
  Fix: Cut it to one line of 12 words or fewer, e.g. "Paste your notes. Get flashcards and a quiz in seconds."
- **[1] Desktop nav links hidden below 1280px** (`live#25`, effort S)  
  Fix: Change xl:flex to lg:flex at :496, or at least keep a 'Pricing' anchor visible from md.
- **[1] The pack-quota wall doesn't say when the quota resets** (`monetization#11`, effort S)  
  Fix: Append 'Resets on the 1st.' to the pack-quota message and its i18n key in all 10 dictionaries, so waiting is a visible, honest alternative next to the Pro button.
- **[1] Anki/Quizlet export already exists but isn't mentioned in any sales copy** (`product#17`, effort S)  
  Fix: Don't build .apkg. Add 'Export to Anki or Quizlet' as a line on the free plan's feature list and landing page. It lowers the lock-in fear that keeps people from investing in a pack.

### cost

- **[2] Unit economics are fine, so don't cut quality to save cents** (`product#15`, effort S)  
  Fix: No change. Keep FAIR_USE_HEADROOM as the abuse guard, and spend the margin on the free first pack (25 cards) and on Sonnet for /try instead of downgrading models.
- **[2] Pro and Max usage ceilings were sized for Haiku, but packs run on Sonnet, so one subscriber can cost more than their price** (`risk#6`, effort S)  
  Fix: Set the generate caps so the worst case costs less than the price: for example, a per-plan generate perMonth of Pro 60 and Max 200 (the youtube limit already has a paidPerMonth pattern). Enable prompt caching on the tutor's pack context.
- **[2] When a limit or plan check fails, the request is allowed, so a Supabase hiccup gives free users Max limits** (`risk#7`, effort S)  
  Fix: On AI-cost routes, return 503 'try again' when the plan or count can't be read instead of allowing the request. At minimum, change cardTarget(null) to return PLAN_CARDS.free.
- **[2] Free accounts get YouTube (Supadata) and vision extraction allowances that are not tied to the 3-pack limit** (`risk#12`, effort S · OWNER)  
  Fix: Lower free youtube to about 10 a month and free extract to about 10 a month (3 packs rarely need more). Check the Supadata plan's monthly credit allowance.
- **[1] cache_control on the generate and /try prompts is a no-op (below the cache minimum)** (`product#19`, effort S)  
  Fix: No cost action needed; the savings would be under $0.002 per pack. Correct the comment at generate/route.ts:82-87 so future decisions aren't built on caching that doesn't happen.
- **[1] Stale comments label generate as Haiku although it runs on Sonnet 4.6** (`product#20`, effort S)  
  Fix: Change the comment at rate-limit.ts:114 to '(Sonnet 4.6, core feature)'.
- **[1] Don't switch generate to Sonnet 5 as a quality fix** (`product#21`, effort S)  
  Fix: Keep claude-sonnet-4-6. Fix the card count, sources and cloze instructions first, and revisit the model only if cards are judged wrong, not thin.

### mobile

- **[3] In Instagram's in-app browser the signup page leads with "Open this in your browser" and has no Google button** (`activation#5`, effort S)  
  Fix: Once the landing CTA points to /try, this matters less. For /auth, move BrowserHint below the form (as /try already does at app/try/page.tsx:2342-2346) and shorten it to one line, so an in-app visitor can sign up in place first.
- **[2] iOS "install the app" banner appears 2.5s after landing on / and /try, before any value, and one dismissal hides it forever** (`activation#10`, effort S)  
  Fix: Add "/" and "/try" to the suppressed routes in lib/owns-screen.ts and trigger the prompt after the first completed study session.
- **[2] Comparison table on phones shows only Stydra's all-green column** (`live#13`, effort M)  
  Fix: Below sm, render the table as stacked rows ('Feature — Stydra ✓ / TurboLearn ✓ / Solvely ✗'), use 'TurboLearn AI' in the header, and use one date.
- **[2] Web-only, while most comparable apps convert through App Store installs and native paywalls** (`market#11`, effort L · OWNER)  
  Fix: Defer. Don't build native before the organic video engine and the first-value offer are producing signups. When that happens, the minimal path is wrapping the existing PWA (TWA for Android / Capacitor for iOS) rather than a rewrite.
- **[1] Brand name hidden on phones narrower than 420px** (`live#21`, effort S)  
  Fix: Remove 'hidden' and 'min-[420px]:block' at :492 (drop the unlabelled theme button on mobile if space is tight).
- **[1] Unlabelled green-dot theme button in the mobile header** (`live#23`, effort S)  
  Fix: Hide <ThemePicker/> below sm in the header (keep it in settings/footer).

### onboarding

- **[5] Every primary CTA on "/" sends cold visitors to the signup wall, not the no-account demo** (`activation#0`, effort S)  
  Fix: Point the hero primary CTA and the nav "Get started" at /try, keep "Log in" going to /auth, and make the signup link the secondary text link. Better still, render the /try paste box plus "Try the sample" button directly in the hero so the first tap produces cards.
- **[4] /try -> signup -> claim ends on a thin 6-card pack and the user has to re-paste notes that were deliberately wiped** (`activation#1`, effort S)  
  Fix: Stop calling clearPendingNotes() when the pack is stashed; clear the notes only after a successful /upload generation. Change the bridge href to /upload?draft=try so the notes arrive pre-filled and the user gets a one-tap "Build the full pack".
- **[4] Onboarding captures only a username: no subject, goal or exam date, and the exam date is buried at the bottom of the pack page** (`activation#4`, effort M)  
  Fix: Replace step 2's feature list with one optional "When is your exam?" date field (plus an optional subject), saved to exam_dates or the profile, then go straight to /upload. Show the pack-page exam-date prompt right under the header when no date is set.
- **[4] Hero primary CTA is an account wall; the no-account demo is the ghost button** (`live#0`, effort S)  
  Fix: Swap the two classes at :545/:551 and :950/:956: make the /try link the btn-glow primary labelled 'Paste notes → get 6 flashcards (no account)' and demote 'Start free' to btn-ghost.
- **[3] About 8 screens and taps from landing to the first card flip** (`activation#6`, effort S)  
  Fix: Cut two screens. After the username, router.replace('/upload') and skip the step-2 feature screen (keep DemoPackOffer as a link on /upload). Make "Start studying" open study mode directly (see the next finding).
- **[3] Onboarding asks nothing (no exam, no date) and ends on a username instead of an offer** (`market#6`, effort S)  
  Fix: Add two questions to onboarding: 'What are you studying for?' and 'When is it?'. Write the date through the existing saveExamDate (lib/profile.ts:516), which gives the reminder cron a reason to email. Then show the Pro offer framed against that date. No new tables.
- **[3] /try showcases the cheap model (Haiku, 6 cards), not the product's Sonnet output** (`product#6`, effort S)  
  Fix: Change model to AI_GENERATE_MODEL in app/api/try/route.ts:265, which moves the cost from about $0.007 to about $0.02 per demo at the 500/day cap. Then time notes-to-first-card, which was about 20s on Haiku. If it gets much slower, keep Haiku and raise the demo to 10 cards instead.
- **[2] The /upload file tab gives no hint that a photo of paper notes works** (`activation#13`, effort S)  
  Fix: Rename the tab to "Photo / file" (with a camera emoji) in all locales and add accept="image/*" hint text under it.
- **[2] /try save box is a wall of text, and 'just an email and a password' ignores Google sign-in** (`live#11`, effort S)  
  Fix: Keep the heading, the button and one line: 'Free — Google or email, no card.' Move the pricing note and the model caveat behind a 'What's free?' disclosure.
- **[2] 'Get my 6 flashcards' stays active after the one allowed demo, and a second try hits a hard error** (`live#12`, effort S)  
  Fix: Once a pack exists in state, replace the generate button with 'Make more packs free — create account' (signupPath('/claim')) rather than letting the visitor run into the error.
- **[1] Signup screen is titled 'Sign in · Stydra' and shows 'Forgot password?'** (`live#24`, effort S)  
  Fix: In app/auth/page.tsx set the title from mode ('Create account · Stydra') and render 'Forgot password?' only when mode !== 'signup'.

### perf

- **[2] About 6 seconds of a near-empty 'Building your pack… writing…' screen during the demo** (`live#10`, effort S)  
  Fix: Show 6 skeleton cards with the notes' first detected heading as the pack title, plus rotating step text ('Reading notes → Finding key facts → Writing cards'). Or stream the cards if /api/try can already yield them.
- **[2] 324KB of compressed JS on first load for mostly in-app-browser traffic** (`live#19`, effort M)  
  Fix: Lazy-load (next/dynamic, ssr:false) the below-the-fold AppPreview reel, comparison table and FAQ accordion components in app/landing-page.tsx.
- **[1] The landing page ships ~313KB of brotli JS to in-app browsers before the first tap** (`activation#17`, effort M)  
  Fix: Keep the hero (headline plus CTA links) server-rendered and split below-the-fold sections into dynamic imports. This is low priority compared with the CTA destination change.
- **[1] Above-the-fold logo is lazy-loaded and rendered blank at first paint** (`live#22`, effort S)  
  Fix: Set loading="eager" (or priority on next/image) for the header logo in app/landing-page.tsx.

### pricing

- **[5] The price is shown to almost nobody: offer sits behind a 2nd pack or a finished recall session** (`market#1`, effort S)  
  Fix: Show the existing ProOffer on the pack page the first time a free owner opens a freshly generated pack, above the cards and not behind recall completion, with a plain 'Keep studying free' dismiss. Set NEXT_PUBLIC_UPGRADE_NUDGE_AT=1 in Vercel (NUDGE_AT accepts any integer ≥1, lib/upgrade-nudge.ts) so the dashboard nudge also appears after pack 1. Hold the quota and prices unchanged so the only variable is exposure; the upgrade_shown funnel event already measures it.
- **[5] Paid value is never felt in the first session, so the paywall almost never bites** (`monetization#0`, effort M)  
  Fix: On a free user's pack, show the 10 cards plus locked or blurred tiles for the other 15 Pro would make, with one CheckoutLink 'Get 25 cards per pack — Pro' (this finding first proposed 'Unlock all 25 cards — Pro'; 2d0f697 changed it, because paying never adds cards to an existing pack). Cheapest version: render 15 placeholder tiles, no extra AI cost. Stronger version: generate PLAN_CARDS.pro for free users and hide cards 11-25 on the client; accept the leak, and check that no save-path cap rejects more than 10 cards. Leave the 3-pack quota as it is.
- **[4] The free /try demo is charged as 1 of the 3 free packs, so a claimed user hits the upgrade nudge after one real pack** (`activation#2`, effort S)  
  Fix: Don't write the claimed demo into api_usage (keep the anon_try_usage row for abuse limits only), so a new account starts at 0 of 3. If a charge is kept for abuse reasons, exclude claimed demo rows from the quota and nudge counts.
- **[4] No annual plan: monthly-only, while comparable apps take ~80% of buyers on annual** (`market#2`, effort M · OWNER)  
  Fix: In Lemon Squeezy, add a yearly variant to the Pro product (e.g. $59.99/yr ≈ $5/mo) with 'Pro' in its variant name, so the webhook's planFromVariant maps it with no code change (lib/subscription.ts:45-49). Add a third CHECKOUT_BASE entry for it in lib/checkout.ts. On /upgrade and in the pack-page offer, show Pro annual (per-month equivalent) as the highlighted option next to Pro monthly.
- **[4] No annual plan and no weekly or student price anchor** (`monetization#1`, effort M · OWNER)  
  Fix: Owner creates an LS variant 'Stydra Pro Yearly' at $39.99/yr; the name contains 'pro', so planFromVariant in lib/subscription.ts already maps it. Add a pro_yearly buy URL to CHECKOUT_BASE (lib/checkout.ts:20), make it the primary Pro button on /upgrade with '$3.33/mo, billed $39.99/yr (save 58%)', and show $7.99 monthly beside it as the anchor. No student tier.
- **[4] The upsell is generic instead of pointing at the cards this pack just lost** (`product#2`, effort S)  
  Fix: When plan is free and flashcards.length equals PLAN_CARDS.free, show one line directly under the card list: 'This pack stopped at 10 cards. Pro builds 25 from the same notes.' Link it to checkout. Add the key to all 10 locales.
- **[3] Get Pro / Get Max drop purchase intent and route to onboarding** (`live#4`, effort S)  
  Fix: At :344 and :361 use signupPath('/upgrade') (optionally '/upgrade?plan=pro|max'), so a visitor who clicked a paid plan lands on checkout after signup.
- **[3] Signed-out /upgrade shows a generic 'Welcome back' sign-in with no plans or prices** (`live#5`, effort S)  
  Fix: When redirect=/upgrade, have app/auth/page.tsx show a plan-aware heading ('Create a free account to upgrade to Pro — $7.99/mo, 30% off your first month') and default to signup mode rather than sign-in.
- **[3] The offer sells more packs, which 34 of 37 pack-makers never needed** (`market#4`, effort S)  
  Fix: Change only the pack-offer and nudge copy to lead with what this user just hit, e.g. 'These notes made 10 cards on Free; Pro makes 25 from the same notes, plus an uncapped tutor.' Reuse the proWouldMake string/count in the pack offer. Don't change quotas until more than 12 people have seen an offer.
- **[3] No trial on any plan; comparable apps put a short card-required trial on the annual plan only** (`market#7`, effort S · OWNER)  
  Fix: Once the annual variant exists, give only that variant a 7-day card-required trial in Lemon Squeezy, and keep monthly trial-free. Set TRIAL_DAYS.pro to 7 (the table drives the badge/terms copy) and add 'on_trial' back to LIVE in lib/subscription.ts:33.
- **[3] Max ($24.99) is not credible and splits every upgrade prompt** (`monetization#5`, effort S)  
  Fix: Remove the Max button from UpgradePrompt kind 'free', from UpgradeWall when requiredPlan is 'pro', and from the free home banner. Keep Max on /upgrade as the price anchor and on the podcast wall. Change onProPrefix to 'Want audio recaps and unlimited cards?' in all 10 locale dictionaries. Do not reprice Max until Pro sells.
- **[3] Monthly-only with no trial doesn't match how students buy (around exams)** (`product#5`, effort S · OWNER)  
  Fix: In Lemon Squeezy, create a one-time 'Exam pass — 30 days of Pro' product at about $6.99. Add it as a second link in lib/checkout.ts and show it in the ProOffer when the pack has an exam date. Don't build a trial system.
- **[3] Max ($24.99) is set apart mainly by 7 robot-voice podcasts a month** (`product#8`, effort S)  
  Fix: Set PLAN_PODCAST_QUOTA.pro to 7 (the cost is negligible) and take Max off the pricing and offer surfaces until it has a real differentiator. One paid plan is easier to choose.
- **[2] The upgrade price is shown on every free user's very first pack, competing with Start studying** (`activation#8`, effort S)  
  Fix: Add a condition such as `used >= 2` (or reuse lastFreePackShows) so the price line first appears after the second pack. On pack #1 leave "Start studying" as the only action.
- **[2] LAUNCH30 is invisible on public pricing** (`live#14`, effort S)  
  Fix: On the landing Pro/Max cards add a one-line badge from DISCOUNT_PERCENT: '30% off your first month — $5.59' (also usable in ad copy).
- **[2] Max ($24.99) sells device text-to-speech that doesn't match the podcast-style mock** (`live#15`, effort S)  
  Fix: Either relabel the mock as 'read aloud by your phone's voice', or drop Max from the landing pricing grid until it has a distinct value, leaving Free vs Pro as the one choice.
- **[2] Pro is priced at the bottom of the AI-study market, and the discount only covers the first payment** (`market#8`, effort S · OWNER)  
  Fix: Don't lower the monthly price or deepen LAUNCH30. Put the 'cheap' number in the annual plan (≈$5/mo billed yearly). Point the launch discount at annual, or retire it once annual ships.
- **[2] Three paid choices on first-purchase surfaces where competitors sell one** (`market#9`, effort S)  
  Fix: On first-purchase surfaces (pack-page ProOffer, UpgradeNudge), offer only Pro monthly vs Pro annual. Leave Max lower on /upgrade for people who look for it.
- **[2] LAUNCH30 is hidden in small print and has no deadline** (`monetization#7`, effort S)  
  Fix: Now: put the discounted price on the primary CTA ('Get Pro — $5.59 first month'). Once yearly exists, restrict LAUNCH30 to the yearly variant in LS ($27.99 first year).
- **[1] A new user's first creation screen opens with a "0 of 3" quota meter** (`activation#14`, effort S)  
  Fix: Render UsageMeter only when used >= 1.
- **[1] Pricing is monthly only** (`live#20`, effort M · OWNER)  
  Fix: Add one Lemon Squeezy variant, 'Pro — 4 months $24', and a toggle on the Pro card. No other plans are needed.

### product

- **[4] The /try demo only shows flip cards and never demonstrates the 'teaches' difference the page sells** (`live#3`, effort M)  
  Fix: On /try, after the cards, add one 'Type the answer from memory' step on card 1 that grades the typed answer (reuse the app's existing grading call) before the save box, so the visitor feels the retrieval-practice difference before the account ask.
- **[4] A free pack is hard-capped at exactly 10 cards, so the first impression is thin** (`product#1`, effort S)  
  Fix: Set PLAN_CARDS.free to 25, or give a user's first pack Pro's count: in cardTarget() use the pro value when the user has 0 packs. That adds about $0.01–0.02 output per pack. Keep the free limit on packs per month and tutor messages instead.
- **[4] Source notes are discarded, which blocks real practice tests, 'more cards' and PDF chat** (`product#3`, effort M · OWNER)  
  Fix: Add a `source_text text` column to packs and write notes.slice(0,80000) in the three inserts. Pass it (truncated) to the quiz and chat routes when present. That turns 'Chat with your PDF' and a 'Generate 15 more cards' button (Pro) into small follow-ups.
- **[3] "Start studying" opens a busy pack overview instead of the first card** (`activation#7`, effort S)  
  Fix: Link to /pack/${packId}?study=1 and, on the pack page, call setStudyMode(true) on mount when that param is present, so the first tap after generation is the first card.
- **[3] No offer when a study session, quiz or review ends, the moment value peaks** (`monetization#4`, effort S)  
  Fix: Pass the same offer={offersUpgrade ? <ProOffer .../> : null} to StudyMode and render it under the session-complete summary, as RecallMode does. Leave quiz and review alone for now.
- **[3] Practice test is 10 MCQs rewritten from the same 10 flashcards** (`product#4`, effort M)  
  Fix: Once source_text exists, feed it to the quiz prompt. Add a Pro-only 'Exam practice test' on packs with an exam date: 20 questions mixing MCQ and short answer, graded through the existing /api/grade.
- **[3] No lecture audio upload; recording only works live in browsers that support SpeechRecognition** (`product#9`, effort L · OWNER)  
  Fix: Don't build this yet. If one-pack users' replies mention recordings, add an audio upload that goes to a speech-to-text vendor and then the existing generate flow, gated to Pro. Until then, hide the record button when `supported` is false instead of offering a dead end.
- **[2] Only basic Q/A cards: no cloze, no image occlusion, and diagrams are lost** (`product#11`, effort S)  
  Fix: Cheapest step: add one line to TEACHING_GUIDANCE asking for some fill-in-the-blank questions ('The ___ converts…'). No new type or UI is needed. Add a line to the vision prompt: 'For diagrams, list each label and what it points to.' Skip image occlusion.
- **[2] Photo solver makes two sequential Haiku vision calls with no math formatting** (`product#12`, effort S)  
  Fix: Run both fetches with Promise.all. Add 'Write math in plain Unicode (x², √, ½, ≤), never LaTeX' to both prompts. If accuracy complaints show up, switch only the solution call to AI_GENERATE_MODEL (about $0.03 per solve at the 40/mo Pro cap).
- **[2] Tutor refuses direct answers, which pushes students back to ChatGPT** (`product#13`, effort S)  
  Fix: Replace line 183 with 'If the student asks directly, give the answer clearly, then ask one short check question.' That keeps the teaching loop without stonewalling a student the night before an exam.
- **[2] Chat is not grounded in the student's documents (no 'chat with your PDF')** (`product#16`, effort S)  
  Fix: After source_text lands, have app/api/chat/route.ts include the open pack's source_text (cap ~20k chars) when chatting from a pack page, and label the entry 'Ask about this document'.
- **[1] Scanned PDFs stop at about 12 pages of transcription** (`product#18`, effort M)  
  Fix: When the stop_reason is max_tokens, offer 'Build a second pack from pages 13+' by re-calling with a page-range instruction. Leave it until a user actually hits it.

### reliability

- **[3] Uploads over ~4.25 MB are refused, and many lecture PDFs and slide decks are bigger than that** (`risk#0`, effort M)  
  Fix: For text PDFs, pull the text out in the browser (unpdf or pdfjs) and POST only the text to /api/generate, which already accepts 80k characters (lib/notes-limits.ts:69). Keep the server upload path for scanned pages only. For PPTX, either do the same or upload to a Supabase Storage signed URL and extract from there.
- **[3] One script can use up the /try demo pool, so real visitors are told the demo hit today's limit** (`risk#3`, effort S)  
  Fix: Add a per-IP daily cap (for example 5 per 24h per ip_hash) next to the hourly check, lower IP_PER_HOUR to about 5, and send an alert whenever global_limit is returned so the owner can raise ANON_TRY_GLOBAL_PER_DAY.
- **[2] Daily reminder emails keep going out from a domain Gmail rejects, with no bounce handling** (`risk#8`, effort S · OWNER)  
  Fix: Pause the cron by removing CRON_SECRET in Vercel (the route returns 503 when it is unset, route.ts:190-192) until sending works. Then send from a subdomain such as mail.stydra.xyz, add a Resend bounce webhook that sets reminders_enabled=false, and watch Google Postmaster Tools.

### retention

- **[5] Spaced repetition has no delivery channel, so students never come back** (`product#0`, effort S)  
  Fix: Right after the first study session on app/pack/[id]/page.tsx, add an 'Add my reviews to Google Calendar' button. It is a plain calendar.google.com/calendar/render?action=TEMPLATE link per due date (day 1, 3, 7) and for the exam date, pointing back to /pack/[id]?due=1, and it needs no infra. Web push for installed PWAs can come after.
- **[5] No web push anywhere, and the only outbound channel (email) mostly bounces** (`retention#0`, effort M · OWNER)  
  Fix: Follow the PWA guide §2-3. (1) `web-push` dependency; generate VAPID keys; set NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Vercel. (2) db/push-subscriptions.sql: push_subscriptions(user_id, endpoint unique, p256dh, auth, created_at), with RLS so users insert and delete only their own rows. (3) public/sw.js: add a `push` listener → showNotification(title, {body, data:{url}}) and a `notificationclick` listener → clients.openWindow(url). (4) POST app/api/push/subscribe (requireAuth) that upserts the row. (5) In app/api/cron/reminders/route.ts, just before the send at line 502, send the same due/activation text as a push to that user's subscriptions, linking /review, and delete a subscription on a 404/410. Keep email as the fallback. Ask for permission only from the session-complete screen (next finding), never on page load.
- **[5] The end of a study session asks for nothing: no next-review date, reminder opt-in or exam date** (`retention#1`, effort S)  
  Fix: Add one small block to both completion screens: 'Next review: tomorrow (N cards)' plus a 'Remind me' button. On Android/desktop it requests notification permission and subscribes (previous finding). On iOS when not standalone it shows the existing pwa.iosHint ('Tap Share, then Add to Home Screen'). In an in-app browser it renders the existing <BrowserHint/>. If the pack has no exam date, also show one date input that saves through the existing saveExamDate (lib/profile.ts:516). Add the new i18n keys to all 10 dictionaries.
- **[4] The first study session ends with no reason to return: no next-due time, reminder or exam-date ask** (`activation#3`, effort M)  
  Fix: On that screen add one line with the next review time (e.g. "8 cards due tomorrow", from the existing spaced-repetition due data) and an inline optional exam-date input that saves to the existing exam_dates table, plus an "Add to Home Screen" ask on iOS. Keep "Done" as the secondary action.
- **[4] Demo pack can be lost at signup: localStorage-only pack plus email confirmation opens in another browser** (`live#1`, effort M · OWNER)  
  Fix: In Supabase Auth > Providers > Email, check 'Confirm email' and which SMTP sends it. Simplest fix: turn confirmation off (or allow unconfirmed sign-in) so /claim runs in the same webview immediately. Otherwise POST the pending pack to the server before signUp and put its id in emailRedirectTo.
- **[4] 'Log in' is hidden in the mobile header; returning users only find it in the footer** (`live#2`, effort S)  
  Fix: Change 'hidden ... sm:block' to always visible at :515 (e.g. 'px-2 py-2 text-sm'), and if space is tight hide the ThemePicker below sm instead.
- **[4] No working channel brings one-pack users back; comparable apps run lifecycle push/email offers** (`market#5`, effort M · OWNER)  
  Fix: Send the existing cron reminders from a sender that isn't blacklisted (e.g. a Google Workspace mailbox on stydra.xyz, or a transactional ESP with warmed shared IPs), and only send two triggers: 'review is due' and '3 days before your exam'. Nothing else until delivery is confirmed in Gmail.
- **[4] Exam date, a student's strongest reason to return, is buried, never asked for and used by nothing that drives return** (`retention#2`, effort M)  
  Fix: (1) On the upload success screen (app/upload/page.tsx ~1408, next to 'Start studying'), add 'When's your exam?' with a date input saving through saveExamDate. (2) On signed-in-home, read `exam_dates` for the nearest future date and put 'Biology exam in 9 days' above the due heading (line ~511). (3) In the cron, read exam_dates and, when one exists, use an 'exam in N days, M cards due' subject/push body instead of buildSubject.
- **[4] Signups inside the Instagram webview have no way back: install prompt hidden, browser hint suppressed, password-only login** (`retention#3`, effort S)  
  Fix: After sign-in, render the existing <BrowserHint/> (gated by lib/use-in-app-browser.ts useInAppBrowser()) at the top of app/signed-in-home.tsx and on both session-complete screens. Change the growth.webview copy for signed-in users to 'Open stydra.xyz in Safari/Chrome and sign in with {email} — your cards will be waiting'. Its copy-link button already carries the full URL.
- **[4] Email reputation has not been worked on: no Postmaster Tools verification, no DMARC reports, no Reply-To, no MX on the From domain** (`retention#4`, effort S · OWNER)  
  Fix: Owner: (1) verify stydra.xyz in Gmail Postmaster Tools (add its TXT record) and watch domain reputation there. (2) Change DMARC to `v=DMARC1; p=none; rua=mailto:<owner inbox>`. (3) Add `reply_to: '<owner's monitored address>'` to the Resend body at lib/reminders.ts:453; replies are a positive engagement signal. (4) Until Postmaster shows reputation above Bad, only send mail a student explicitly asked for (the 'Remind me by email' choice from the session-complete finding). Low volume of wanted mail is what rebuilds reputation. Don't count on a new sending subdomain as a quick fix, because it starts with no reputation either. Make push the main channel.
- **[3] Funnel has no study or return events, so the one-pack drop-off can't be diagnosed** (`product#7`, effort S · OWNER)  
  Fix: Now: run one SQL query on the dashboard counting card_progress rows per user for the 25 one-pack accounts. In code: add a 'first_study' FunnelEvent fired on the first card_progress write, plus 'return_visit' when a pack page opens on a later calendar day than the pack was created.
- **[3] A streak dies silently whenever nothing is due, and the home screen tells the student to wait** (`retention#5`, effort S)  
  Fix: In signed-in-home.tsx's hero, when dueCount===0 && streak>0 && today is not in study days, replace the heading with 'Keep your {streak}-day streak' and link the primary CTA to `/pack/${newestPack.id}`. In the cron, compute studyDaysFor over all users with a pack (not just due.keys()) and send a 'streak at risk' push to users with streak≥2 who haven't studied today, linking that pack.
- **[3] The install prompt appears 2.5 s into the first visit, before any value, and one dismissal is permanent** (`retention#6`, effort S)  
  Fix: In InstallPrompt's effect (line 63), also require authHint()==='in' plus a localStorage flag set on the first completed session (or trigger it from that screen). Change the pwa.installHint copy to 'Add Stydra to your home screen to get a reminder when your cards are due'. Store a timestamp in INSTALL_DISMISS_KEY and re-offer after 7 days instead of never.
- **[3] 62 of 99 accounts never built a pack, and the reminder system never contacts them** (`retention#7`, effort S)  
  Fix: Add a third kind in the cron. Condition: no packs row, account created within 14 days, last_reminder_sent null. Send one templated message (same single-send rule as activation) linking /upload: 'Paste one page of notes and get 10 flashcards in 20 seconds'. Deliver as push if subscribed, email otherwise. Add a test next to tests/reminder-activation.test.ts.
- **[3] XP and the leaderboard reward library size, never reviewing, so coming back earns nothing** (`retention#8`, effort S)  
  Fix: Change to xp = cards*10 + studyDays*20. signed-in-home already loads the study_sessions rows (line 266), and app/api/leaderboard/route.ts already uses the admin client, so it can count study_sessions per friend id with the same chunked read it uses for packs (line 88). Update leaderboard.footer copy in all 10 locales.
- **[3] A single activation email for the life of the account, and dormant students are held forever after one send** (`retention#9`, effort S)  
  Fix: Once push exists, give push a separate short sequence: day 1, day 3 and day 7 after the first pack, then stop for good. Store the step in a new `profiles.push_nudge_step` smallint (write it with saveProfile) instead of reusing last_reminder_sent. Leave the email rules as they are.
- **[3] The spaced-repetition scheduler ignores the exam date, so a student can be told they're 'all clear' days before the exam** (`retention#10`, effort S)  
  Fix: Add an optional `examDate` parameter to gradeCard/getNextReviewDate and clamp daysUntilReview to max(1, floor(getDaysUntilExam(examDate)/2)) while the exam is in the future. Pass examDate from the pack page's rating handler (and from ReviewSession where the pack's date is known). Add a unit test.
- **[2] Saving a shared pack gives a flashcards-only copy with no connection to the sharer** (`growth#11`, effort S)  
  Fix: Add `study_guide, key_concepts` to the select in readSharedPack and to the share API's response, and copy them into the insert. After a successful save, send a friend request from the saver to ownerId so the two start with a leaderboard rival.
- **[2] After purchase: unedited LS confirmation page, no route back, no welcome** (`monetization#8`, effort S · OWNER)  
  Fix: LS dashboard, product, confirmation modal: title 'You're on Stydra Pro', button text 'Start using Pro', button link https://stydra.xyz/dashboard. Optionally show a one-line toast 'You're on Pro — packs are now unlimited' when usePlanRefresh sees the plan change.
- **[2] Reminder cron keeps mailing a bouncing domain and pays Haiku for each subject line** (`product#14`, effort S)  
  Fix: Use a static localized subject template instead of the Haiku call. Pause the cron (remove it from vercel.json) until sending is fixed, and rely on the calendar-link return channel meanwhile.
- **[2] The due-cards email links to /dashboard instead of /review, and neither reminder link is tagged, so reminder-driven returns can't be counted** (`retention#11`, effort S)  
  Fix: Set studyUrl to `${APP_URL}/review?utm_source=reminder&utm_medium=email&utm_campaign=due` at line 242, and to `...&utm_campaign=activation` at line 338. Use utm_medium=push for push notifications.
- **[2] Reminders go out once a day at 16:00 UTC for every locale** (`retention#12`, effort S) — **SHIPPED, by the other half of the fix.**  
  The prescribed fix here is not available: it needs an hourly cron, and this
  project is on Vercel Hobby, whose crons run once a day. It also needs a zone
  per account, and the only `tz` the app stores is on the push subscription row
  (`lib/push-store.ts:28`, nullable) — so email recipients, who are most of the
  99 accounts, would still fall back to a fixed hour. The best fixed hour
  therefore decides this either way, and it had never been scored.  
  What shipped instead: the hour moved from `0 16 * * *` to `0 14 * * *`.
  `tests/reminder-hour.test.ts` scores all 24 hours against the offsets each
  shipped locale's readers live in and holds the schedule on the efficient
  frontier. 16:00 was the worst plausible choice — it wakes five zones including
  Seoul, Tokyo and Beijing, i.e. all three East Asian locales and everyone who
  has actually used this product. 14:00 wakes two (Sydney, Auckland), neither
  with a shipped locale or a known user. This is not cosmetic: `runPushSends`
  is deliberately not gated on the mail switch, so the job sends a **phone
  notification**, and a 1 a.m. notification is how an app loses notification
  permission for good.  
  Still open, and now much smaller: the per-user schedule. The residue is
  UTC+10 and east.
- **[2] A streak has no grace day: one missed day resets it to zero** (`retention#13`, effort S)  
  Fix: In streakFromDays, allow a single one-day gap per 7-day window (treat day-2 as contiguous once per week). This is a one-function change with a test in the existing dates tests. It stops the streak-reset churn that Duolingo-style loops are known for.
- **[1] Cancelling goes straight to Lemon Squeezy with no save offer** (`market#12`, effort S)  
  Fix: Once paying users exist, put one interstitial in front of the manage-plan link offering an extra free week (a one-off 100%-off-next-payment discount in Lemon Squeezy), then continue to the Lemon Squeezy portal.
- **[1] 'Reviewed today' and the daily-goal ring are per-device localStorage counters** (`retention#14`, effort S)  
  Fix: When localStorage has no entry for today but today is in study days (already loaded at signed-in-home.tsx:266), show the ring as met instead of 0. The exact count isn't recoverable without a rated_at column.
- **[1] The manifest start_url is untagged, so home-screen launches can't be told apart** (`retention#15`, effort S)  
  Fix: Set start_url to "/?utm_source=pwa" and the shortcuts to "/review?utm_source=pwa". Keep "id": "/" unchanged so existing installs aren't treated as a new app.

### security

- **[3] Quotas check the count before inserting, so parallel requests get unlimited Sonnet packs** (`risk#2`, effort S)  
  Fix: Insert first: write the api_usage row, then count including that row, and if the count is over the limit, void the row and return 429/403. That is a small reorder inside meterRequest and enforcePlanQuota. It can also be done atomically in one Postgres function using pg_advisory_xact_lock(hashtext(user_id||route)).
- **[2] Every quota depends on api_usage RLS, which is not in the repo** (`risk#4`, effort S · OWNER)  
  Fix: In the Supabase SQL editor, run: select * from pg_policies where tablename in ('api_usage','profiles'); and select has_column_privilege('authenticated','public.profiles','plan','UPDATE'). api_usage should allow only SELECT and INSERT with check (user_id = auth.uid()). Commit that policy SQL to db/.
- **[2] Anyone can post fake purchase and complete_registration events to the public /api/events endpoint** (`risk#5`, effort S)  
  Fix: Remove 'purchase' from the events the public route accepts. For complete_registration and initiate_checkout, require a Bearer token and take user_id from requireAuth, not from the body.
- **[1] The IP hash salt has a public default, so stored IP hashes can be reversed** (`risk#15`, effort S · OWNER)  
  Fix: Set ANON_IP_SALT to a random secret in Vercel, and make hashIp log an error when it is missing in production.
- **[1] The unsubscribe token key falls back to the service-role key or a hardcoded dev key** (`risk#16`, effort S · OWNER)  
  Fix: Use a dedicated UNSUB_SECRET env var and refuse to create links when it is unset.
- **[1] The cron secret is compared with a plain !== instead of a constant-time compare** (`risk#17`, effort S)  
  Fix: Compare with crypto.timingSafeEqual on equal-length buffers, the same way the webhook route does.
- **[1] No Content-Security-Policy header** (`risk#18`, effort M)  
  Fix: Start with Content-Security-Policy-Report-Only allowing script-src 'self' plus the Meta pixel and Supabase hosts, then enforce it once reports are clean.

### seo

- **[4] No indexable public packs and no programmatic SEO; the site is 21 URLs against Quizlet/Knowt's user-set moat** (`growth#1`, effort M · OWNER)  
  Fix: Add `is_public boolean not null default false` to `packs`, plus a 'List publicly' checkbox in the share panel (app/pack/[id]/page.tsx around line 2337). When `is_public` is true, share page.tsx sets `index: true`, passes the flashcards from readSharedPack into SharePackView so the cards are in the server HTML, and adds a CTA to /try. app/sitemap.ts appends public packs to PUBLIC_PAGES. The owner then seeds 20–30 hand-reviewed packs, one per exam syllabus unit (AP Bio/Chem/Psych, GCSE, MCAT), built from his own notes or CC-BY OpenStax with credit. Keep it curated, not mass-produced, to stay inside SEO-PLAN.md's no-content-mill rule.
- **[3] Search index shows only the homepage, with a stale title; several URLs never had indexing requested** (`growth#4`, effort S · OWNER)  
  Fix: Owner, in Google Search Console: URL Inspection, then Request indexing for /vs/anki, /vs/solvely, /hi, /fr, /pt, /de, /zh, /ja, /ko, /si (about 10/day quota, so two days). Verify Bing Webmaster Tools (import from GSC) and submit the sitemap. Run `npm run indexnow` after the next deploy.
- **[3] Missing from AlternativeTo and similar directories that rank for 'Anki alternatives'** (`growth#7`, effort S · OWNER)  
  Fix: Owner, about an hour: list Stydra on AlternativeTo as an alternative to Anki, Quizlet and TurboLearn, then on There's An AI For That, Futurepedia and Product Hunt. Link each listing to /try with `?utm_source=<directory>` so signups can be attributed.
- **[2] User-made packs can never become search traffic (share pages are noindex)** (`market#10`, effort M)  
  Fix: After the share page shows cards (see the share-link finding), add an owner opt-in 'Make public' flag. Only packs with that flag get index:true and a sitemap entry; everything else stays noindex.
- **[1] Homepage links to only 3 of the 8 intent/comparison pages** (`growth#14`, effort S)  
  Fix: Add the five missing links to the landing page footer's link list (app/landing-page.tsx), next to the three already there.
- **[1] Sitemap lastmod dates are stale** (`growth#15`, effort S)  
  Fix: Bump the `updated` dates in PUBLIC_PAGES whenever a page's copy changes (today: '/' → 2026-09-12, use-case pages → 2026-09-17), then run `npm run indexnow`.
- **[1] Unknown share IDs return HTTP 200 instead of 404** (`growth#16`, effort S)  
  Fix: In app/share/[share_id]/page.tsx Page, call readSharedPack and `notFound()` when status is 'missing'. Do this together with finding 2, which already moves the pack read into the server component.

### trust

- **[4] Lemon Squeezy checkout describes Pro as '10 packs per month', contradicting 'unlimited'** (`monetization#2`, effort S · OWNER)  
  Fix: In the LS dashboard, rewrite the Pro product and variant description to 'Unlimited study packs, 25 flashcards per pack, unlimited AI tutor, 40 photo solves a month, deep-dive articles.' Rewrite Max to match lib/plan.ts, without implying Pro is capped.
- **[3] No proof: zero screenshots of the real app, zero user quotes, and an explicit 'no reviews' line** (`live#7`, effort M · OWNER)  
  Fix: Replace one mock section with 2–3 real phone screenshots of a generated pack/quiz, and add any genuine replies from the 28-person outreach as quotes (with permission). Delete the 'no invented reviews' line from the /try save box, where it adds doubt at the moment of the ask.
- **[3] Paid but never upgraded: checkouts with no user_id or a bad user_id get a 200 and only a log line** (`risk#1`, effort S · OWNER)  
  Fix: When user_id is missing or invalid, look up the account by data.attributes.user_email with the admin client and grant the plan to that user. If nothing matches, return 500 so Lemon Squeezy retries and the failure shows up in its dashboard. Also turn off the public storefront/product page in Lemon Squeezy.
- **[2] No social proof anywhere on the landing page** (`activation#12`, effort S)  
  Fix: Don't invent quotes. Add an honest live number (e.g. "59 study packs built" from a cached count of packs) near the hero CTA, or rely on the embedded demo as proof.
- **[2] llms.txt tells AI assistants that shared packs open without an account, which is false** (`growth#8`, effort S)  
  Fix: Ship finding 1, which makes the line true. Otherwise change it to "A share link classmates can open after a free sign-up."
- **[2] Personal Gmail is the public contact on /vs and privacy pages** (`live#16`, effort S · OWNER)  
  Fix: Create a support@stydra.xyz forwarder (Cloudflare/ImprovMX) and replace the address in those 6 places.
- **[2] Cards carry no source anchor, so students can't check them against the lecture** (`product#10`, effort M)  
  Fix: Add an optional `src` string to the card line in JSONL_CONTRACT: 'the ≤10-word phrase or slide/page number from the source this card is based on'. Render it as a muted caption under the answer in study mode, and ignore it when missing.
- **[2] Lemon Squeezy variant names are matched by substring to pick the plan, so renaming a variant breaks upgrades** (`risk#9`, effort S · OWNER)  
  Fix: Map data.attributes.variant_id using LS_VARIANT_PRO and LS_VARIANT_MAX env vars, and use the name only as a fallback.
- **[2] Deleting an account does not cancel the Lemon Squeezy subscription, so the user keeps being billed for a deleted account** (`risk#10`, effort S)  
  Fix: Before deleting, read the profile. If plan != 'free' and the subscription is still active, return 409 with code cancel_billing_first and a link to MANAGE_SUBSCRIPTION. An alternative is to cancel through the Lemon Squeezy API with LS_API_KEY.
- **[2] A new signup can be charged one of their 3 free packs for a stranger's demo on the same IP** (`risk#11`, effort S)  
  Fix: Remove the ip_hash fallback and claim by anon_id only.
- **[1] No check for test_mode on Lemon Squeezy events** (`risk#13`, effort S · OWNER)  
  Fix: Add: if (payload.meta?.test_mode && process.env.LS_ALLOW_TEST_MODE !== '1') return 200 {ignored:'test_mode'}. Confirm in Lemon Squeezy that the test webhook does not use the production URL and secret.
- **[1] Paused subscriptions and refunded payments keep the paid plan** (`risk#14`, effort S)  
  Fix: Add 'paused' to DEAD, and downgrade to free on the subscription_payment_refunded event.

### virality

- **[5] Shared packs are hidden behind sign-up, so the only free acquisition loop fails before the visitor sees any cards** (`growth#0`, effort S)  
  Fix: In route.ts, return `{ pack: { id, title, flashcards }, owner: false }` to signed-out callers too, keeping the token branch only to work out `owner`. In SharePackView, render the card list whenever `pack` is set, whether or not the visitor is signed in, and delete the `gate` branch. In runSavePack (SharePackView.tsx:254), send a signed-out visitor to `signUpHref`, not `logInHref`, so 'Save to my packs' becomes the sign-up moment. Leave noindex as it is. The share link is already something the owner chose to hand out.
- **[5] No organic short-video creator engine; every comparable $1M study app grew on founder/creator videos, not paid ads** (`market#0`, effort M · OWNER)  
  Fix: Keep Meta paused. The founder posts 2-3 native TikTok/Reels a day of a real lecture going to notes, cards and a quiz, the way Arora did. Recruit 5-10 student creators at a flat ~$20/video plus a bonus per signup, each with their own ?utm_source=<creator> link (the campaign carry in lib/use-campaign-carry.ts already keeps utm through signup). Start before October midterms. StudyFetch reports finals-season returns (1 in 6 users came back for 3+ sessions, https://www.studyfetch.com/blog/studyfetch-helps-millions-of-students-learn-responsibly-with-ai-in-2025-2). Judge it by signups per creator link, not views.
- **[4] No share-page CTA leads to /try, the no-signup demo** (`growth#2`, effort S)  
  Fix: Once the cards are visible to signed-out visitors (finding 1), a signed-out visitor should get a closing CTA linking to `/try?utm_source=share&utm_medium=pack`, labelled with the existing string share.ctaButton. Keep '/upload' only for signed-in visitors. Point the nav logo link (line 308) at /try when signed out.
- **[4] A shared pack link shows the classmate a sign-up wall with zero cards** (`market#3`, effort S)  
  Fix: In the share route, return the pack's flashcards to anonymous readers (the owner already chose to share the link) and render the existing flip-card list in SharePackView. Move the signup gate to the actions that need an account: 'Save to my packs', quiz/recall grading and tutor. Keep index:false for now.
- **[3] Nothing prompts sharing, and phones get no native share sheet** (`growth#3`, effort S)  
  Fix: Show one card after a user's first pack loads (and on the quiz result screen): 'Studying with classmates? Send them this pack, free to open.' Its button calls generateShareLink(), then `navigator.share?.({ title: pack.title, url: shareUrl })`, falling back to the existing copyLink(). Put the same navigator.share call in the header Share button.
- **[3] No referral reward and no affiliate tracking, so neither users nor the influencer can be paid for bringing signups** (`growth#5`, effort M · OWNER)  
  Fix: Step 1, no product code: the owner turns on Lemon Squeezy Affiliates, adds the two-line config + affiliate.js script to app/layout.tsx (and allows lmsqueezy.com in the CSP), and gives the Sinhala influencer a tracked link that pays commission on paid plans. Step 2, only once finding 1 produces share-sourced signups: give the sharer +3 packs this month when a signup that landed on their /share link builds a first pack. Store `referred_by` at signup and add it to the allowance in lib/usage-month.ts readAllowance.
- **[3] KakaoTalk in-app browser isn't detected, so Google sign-in is shown there and fails with 403** (`growth#6`, effort S)  
  Fix: Add "KAKAOTALK" (and " Line/") to IN_APP_TOKENS so the Google button is hidden and BrowserHint shows. Optionally, when the UA contains KAKAOTALK, send the auth page to `kakaotalk://web/openExternal?url=` + encodeURIComponent(location.href) so it reopens in the system browser.
- **[2] Invite links get no rich preview: robots.txt blocks /invite/ and the title is generic** (`growth#9`, effort S)  
  Fix: Remove "/invite/" from robots.ts's disallow list; the layout already sets `index: false`. Update tests/crawl-contract.test.ts to match. Add a generateMetadata to an app/invite/[token]/page wrapper that loads the invite and uses its pack title and card count, the same way app/share/[share_id]/page.tsx does.
- **[2] Friends and leaderboard have no way to bring in someone who isn't already a user** (`growth#10`, effort M)  
  Fix: Add an 'Invite a friend' button to the friends empty state and the leaderboard empty state. It shares `https://stydra.xyz/try?ref=<username>` through navigator.share or copy. On sign-up with `ref` stored, send a pending friend request to that user, reusing planFriendRequest.
- **[2] No Stories-format result card; the only branded share asset is the link-preview image** (`growth#13`, effort M)  
  Fix: Add one app/api/og/result route that returns a 1080x1920 ImageResponse ('9/10 on <pack title>, stydra.xyz/try'). On the quiz result screen, add a 'Share result' button that fetches it and calls `navigator.share({ files: [png] })`, falling back to download. Leave the CSV alone: a watermark row would break Anki/Quizlet imports.
