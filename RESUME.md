# Resume — Stydra autonomous run

State as of 2026-08-24 (conversion-polish session), written for a fresh
session. Trunk is `feat/conversion-funnel` in /Users/brandon/memora and its
committed history is gate-green under all four checks in AGENTS.md (4257
tests). Nobody pushes. The conversion-polish queue is EMPTY — the last unit
(0ba7a59) put each locale's price on the quota wall's upgrade buttons
(`common.upgradePro`/`upgradeMax`, used only by components/UpgradePrompt on
/notes and /upload). The rest of the conversion surface was surveyed and is
already honest: no trial claims anywhere (ee3bc6e purged them; grep for
"trial" hits only code comments and TRIAL_DAYS), every quota refusal's claim
matches lib/plan.ts (Pro unlimited packs, 40 solves; Max unlimited solves,
7 recaps), both /notes and /upload raise the upgrade on both channels
(guarded by tests/quota-refusal-offers-the-upgrade.test.ts and
tests/upgrade-offer-follows-the-sentence.test.ts), and every stated price is
held to PRICE_USD by tests/price-truth.test.ts.

## The working model

Hunter agents each own a git worktree under /private/tmp (branches named
`wt/...`). One unit of work = one student-visible defect → root fix → a test
derived from the rule (seeded corpus, deterministic RNG, discrimination
guards) → four gates in AGENTS.md order (build BEFORE test — the head-metas
test skips pages older than the layout when `.next` is stale) → commit at the
green gate → mutation driver (Python, scratchpad only, ≥8 behavioural mutants,
every one killed, amend if one survives) → delete driver → report. Commit
titles are prose starting with `Stop `; the body's last line is exactly
`N mutants, N killed.`; no Co-Authored-By trailer. In a worktree: webpack
build (`rm -rf .next && npx next build --webpack`), `./node_modules/.bin/tsx`
not `npx tsx`, always `--test-timeout=60000`.

## Branches ahead of trunk, to merge and gate one at a time

`wt/wt-knowledge` (2 incl. the
locked-badge fix), `wt/wt-seo` (1: dead bottom-nav scroll reserve), plus
whatever the killed hunters committed before the weekly limit ended them:
survey every worktree with `git -C <wt> status` and `git log trunk..` —
several died mid-unit (wt-solve was amending, wt-sub had committed 40de256,
wt-vt was writing its commit message, wt-i18n2 was strengthening a test after
a survived mutant; wt-friends2, wt-hunt-b, wt-notes2, wt-cards, wt-onb,
wt-study, wt-share2 were mid-flight). Uncommitted worktree changes are
half-done units: finish or discard on their own branch, never merge them raw.

## wt/icon-system — MERGED 2026-08-24

Merged to trunk at 3d9ad47 (reconcile in 6d0f7a3), all four gates green.
Emoji-as-icon is gone; components/Icon is the icon system (aria-hidden unless
given `label`). The reconciled tests accept both the glyph and the
`<Icon name="check">` spellings without loosening their rules.

## Swept surfaces — do NOT send anyone back

wt-dates, wt-meta, wt-gam, wt-remind, wt-weak-spots, plus knowledge/
leaderboard (wt-knowledge read them end to end and found them clean).

## Business facts that override older copy

- **There is no free trial any more.** The owner removed the 7-day trial from
  both paid plans. The pricing dictionaries still sell it — `proTrial`,
  `maxTrial`, `proCta`, `maxCta`, `riskBody`, FAQ `a4` in
  `lib/i18n/dictionaries/en.ts` and all nine other locales — and any test
  that asserts trial copy. Purge the claim everywhere; a promised trial that
  Lemon Squeezy no longer grants is a lie at the checkout.
- ~100 users, zero paying. The next arc of work is conversion and revenue,
  not more defect sweeps.
- Anonymous try (`app/api/try/route.ts`, `db/anon-try.sql`) allows ONE free
  pack generation without an account, ever — DONE 2026-08-24. `claimDemo`'s
  per-IP count is lifetime; `claimAnonPack` in `lib/anon-quota.ts` folds the
  demo into the account (called from the generate route before its quota
  check, race-safe via the `claimed_by is null` update filter, one
  `api_usage` "generate" row as the charge). `db/anon-try.sql` was RE-RUN IN
  SUPABASE PRODUCTION 2026-08-24 (table + 3 indexes + RLS, "Success. No rows
  returned") — this is live in prod now, nothing left to apply.
- Notes input: FIXED 2026-08-24 (396b6d0). The ~20k failure was the
  transport, not a cap — /notes was the only non-streaming caller of
  /api/generate, so the 120s until-headers deadline covered the whole
  generation and long lectures came back `ai_timeout`. /notes streams now;
  tests/generate-asks-for-the-stream pins that every caller asks for the
  stream.

## Waiting on a human

Nothing. `db/invite-owner.sql` and `db/friends-owner.sql` are both applied in
Supabase production (friends-owner run 2026-08-24, "Success. No rows
returned") — the forged-friendship RLS hole is closed live. `db/anon-try.sql`
is also live (see above). The conversion arc's three migrations —
`db/funnel-events.sql`, `db/anon-try-cookie.sql` and `db/profile-attribution.sql`
— were pasted into the Supabase SQL editor and run against production
2026-08-25, each returning "Success. No rows returned"; a follow-up query
confirms the `funnel_events` table and its three indexes, `anon_try_usage.anon_id`,
the eight `profiles.signup_*` columns and `profiles_signup_campaign_idx`. No
pending Supabase migrations remain.

## The revenue arc — owner checklist, state at 2026-08-25

The decisions are made and written down: MONETIZATION-DECISION.md chose
**A + B + D**, GDPR-POSTURE.md chose **Posture A with A2** and no EU spend.

Applied already: `ANON_TRY_GLOBAL_PER_DAY=500`, `ANON_TRY_IP_PER_HOUR=25` and
`NEXT_PUBLIC_UPGRADE_NUDGE_AT=2` are in Vercel Production, all three as
**Config** and not Secret (Vercel renamed the old "Sensitive" toggle to a
Secret/Config radio; a `NEXT_PUBLIC_` marked Secret reads as an empty string in
the bundle, which is the Google-auth failure). Supabase "Confirm email" was
already OFF and was verified, not changed — it lives in the User Signups panel
of Authentication → Sign In / Providers now. Lemon Squeezy's confirmation modal
has an "Open Stydra" button pointing at https://stydra.xyz, and `LAUNCH30`
(30%, first payment, all products, no expiry, no cap) is active.

Waiting on the owner, and nothing measures until they land:

- Two secrets pasted into Vercel Production as **Secret**:
  `ANON_COOKIE_SECRET` and `META_CAPI_ACCESS_TOKEN`. `RESEND_API_KEY` is
  **done** — checked in the Resend dashboard 2026-08-25, the key is live and
  the cron really sent reminders 22h earlier, so the emails are out of dry-run.
- `NEXT_PUBLIC_META_PIXEL_ID`, never supplied, so left unset. The pixel and
  `lib/capi.ts` are inert without it.
- A Production redeploy after the secrets are in. `NEXT_PUBLIC_` values are
  inlined at build time, so the three variables already set change nothing
  until a rebuild.
- The whole Meta side: Business Manager, the pixel, Test Events QA, the
  $10–20/day test and the readout.

## The reminder emails send, and Gmail blocks them

Found 2026-08-25 while confirming `RESEND_API_KEY`. The cron is live and sends;
almost nothing arrives. Of the seven reminders sent 2026-08-25 01:54, one was
delivered, one was suppressed, and every other one bounced with the same
Gmail reply:

    550-5.7.1 Gmail has detected that this message is likely suspicious due to
    the very low reputation of the sending domain.

It is not a misconfiguration. stydra.xyz is Verified in Resend, and DNS has
DKIM (`resend._domainkey`), SPF (`send.stydra.xyz`, amazonses) and a DMARC
record (`p=none`) — all checked. It is a cold domain being asked to deliver a
daily batch of emoji-loaded subject lines ("Your brain called—41 Stydra cards
are evaporating 🧠") to Gmail addresses, one of which is a dead tester account
Resend already suppresses. Gmail reads that as bulk mail from a stranger.

Reputation itself is earned outside this repository, but the two things that
feed it are in it, and both are now done.

The content half (commit "Stop writing the reminder email that Gmail refuses to
deliver"): `subjectPrompt` asked the model for casual, funny lines that create
urgency about forgetting, with an emoji allowed. It now asks for a plain
factual sentence with no emoji, no exclamation marks and nothing manufacturing
alarm. `cleanSubject` strips emoji from the header itself, because the prompt is
a request and the header is the thing Gmail reads, and the `🔥` came out of
`subjectStreak` in all ten dictionaries.

The volume half (commit "Send the daily reminder only to students who are still
studying"): `REMINDER_ACTIVE_WITHIN_DAYS` makes the cron skip students who
haven't studied inside that window. Set to `14` in Vercel Production on
2026-08-26; unset it once Gmail accepts the mail again. Unset is the old
behaviour exactly. A held-back student is not marked as reminded, so they hear
from us the day they come back, and the run reports `activeWithin` and
`skippedDormant` so a quiet list can be told apart from a window set too tight.
A daily cap was considered and skipped: at ~7 recipients a day it would be
theatre.

What is still outside the repo: dropping the dead tester address Resend
suppresses, and tightening DMARC past `p=none` once traffic is real. Worth
knowing that the ad readout will otherwise show reminders having no effect for
a reason that has nothing to do with the ads.

## House rules already learned the hard way

Ten locales must stay in parity with `lib/i18n/dictionaries/en.ts`. New error
codes go in `CODE_KEYS` in `lib/api-response.ts` and the vars table in
`tests/i18n.test.ts`. Never write profiles with a bare insert/update — use
`saveProfile` in `lib/profile.ts`. ESLint's baseline is silence. All five
themes are dark; there is no light mode. Read the Next docs in node_modules
before trusting your priors — this Next differs from training data.
