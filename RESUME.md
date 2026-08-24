# Resume — Stydra autonomous run

State as of 2026-08-24 evening, written for a fresh session. Trunk is
`feat/conversion-funnel` in /Users/brandon/memora and its committed history is
gate-green under all four checks in AGENTS.md. Nobody pushes.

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

`wt/icon-system` (WIP — see below), `wt/wt-knowledge` (2 incl. the
locked-badge fix), `wt/wt-seo` (1: dead bottom-nav scroll reserve), plus
whatever the killed hunters committed before the weekly limit ended them:
survey every worktree with `git -C <wt> status` and `git log trunk..` —
several died mid-unit (wt-solve was amending, wt-sub had committed 40de256,
wt-vt was writing its commit message, wt-i18n2 was strengthening a test after
a survived mutant; wt-friends2, wt-hunt-b, wt-notes2, wt-cards, wt-onb,
wt-study, wt-share2 were mid-flight). Uncommitted worktree changes are
half-done units: finish or discard on their own branch, never merge them raw.

## wt/icon-system — parked WIP, closest to done

A custom geometric icon component (square caps, miter joins, 24px grid)
replacing every emoji-as-icon and the Phosphor dependency. On that branch
tsc/eslint/build are green but a handful of hunter tests fail — hunter tests that premise-lift
the old spellings (literal tick/cross glyphs in the quiz page, `icon: null`
on the ungraded verdict in the pack page, faded-contrast and doc-path scans).
The branch's commit message lists the failing files and which two are real product
rules to honour rather than respell. Reconcile the rules, gate, mutate, merge.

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
  `api_usage` "generate" row as the charge). `db/anon-try.sql` gained the
  `claimed_by uuid` column — re-run it in Supabase before this works in prod.
- Notes input: FIXED 2026-08-24 (396b6d0). The ~20k failure was the
  transport, not a cap — /notes was the only non-streaming caller of
  /api/generate, so the 120s until-headers deadline covered the whole
  generation and long lectures came back `ai_timeout`. /notes streams now;
  tests/generate-asks-for-the-stream pins that every caller asks for the
  stream.

## Waiting on a human

`db/invite-owner.sql` is applied in Supabase. The friends-table owner policy
was never written (no db/ file for it yet) — wt-friends2 was working on it.

## House rules already learned the hard way

Ten locales must stay in parity with `lib/i18n/dictionaries/en.ts`. New error
codes go in `CODE_KEYS` in `lib/api-response.ts` and the vars table in
`tests/i18n.test.ts`. Never write profiles with a bare insert/update — use
`saveProfile` in `lib/profile.ts`. ESLint's baseline is silence. All five
themes are dark; there is no light mode. Read the Next docs in node_modules
before trusting your priors — this Next differs from training data.
