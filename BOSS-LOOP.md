# Boss loop: state at the end of Round 8

Paste a `PROMPT.md`-style block into a cleared session to continue. This file is
the state; the prompt is the instruction.

## Where the loop is

- **Round 1** (fixes) landed. **Round 2** (12 adversarial critics) graded the funnel
  **4/10** and left 36 verified survivors (10 at severity 4) + 48 unverified minors.
- **Round 3** was written as one 12-agent wave, which died whole to the 5-hour usage
  limit. It was then rerun as **two launches of at most 8 agents**, each fixer capped
  at six items with ranged reads and a progress note per item:
  - **Launch 1** — 8 agents, 1,132,216 tokens, ~60 min, 0 errors.
  - **Launch 2** — 7 agents, 886,863 tokens, ~57 min, 0 errors.
- **Round 3 graded 7/10.** See the rubric below.
- **Round 4** (12 critics in two batches, 3 refuters per finding) graded the funnel
  **4/10**. Batch A left 22 survivors, batch B left 19, and batch B's `unjudged`
  count came back at zero once the accounting was fixed.
- **Round 5** (fixes) is launched as `wf_e89c25a1-375`: one strings fixer alone,
  then three surface fixers over disjoint paths, then a gatekeeper.
- **Rounds 5–8** were graded 4, 3, 2 and **5**. Round 8 is the first that landed
  every item it owned, mutation-checked every guard it wrote, and shipped —
  production carries it. The report and the pre-registered Round 9 rubric are at
  the bottom of this file, which is where the current state is.

## Gates, verified by the boss after launch 2 and again after the audit fixes

| Gate | Result |
| --- | --- |
| `npx tsc --noEmit` | 0 errors |
| `npm run build` | ✓ Compiled 8.9s, 75/75 static pages |
| `npx eslint app components lib scripts tests` | exit 0, zero bytes |
| `npm test` | 4623 pass, 0 fail |

## What Round 3 landed

Nothing committed. `git diff --stat` is the current size of the branch.

- **/try fold.** `h1` is `text-2xl sm:text-4xl`; the result scrolls into view when a
  run starts; `authHint()` is read before Supabase so no 58 KB auth chunk downloads
  for a signed-out ad visitor; the demo pack is a dynamic import with a `catch`.
- **BrowserHint** renders only on `!hasPack && !accountId`, last on the page, and
  shows origin + path while copying the full href.
- **/upgrade** renders prices behind skeletons, discloses the launch discount behind
  `DISCOUNT_PERCENT > 0`, carries refund and payment-trust lines inside the cards, a
  one-tap support email, and a one-line Free strip on mobile.
- **Instrumentation.** `upgrade_shown` carries `userId` from all seven surfaces that
  fire it; `/auth` reports a funnel event; `complete_registration` is latched across
  `/claim` and `/onboarding`; `view_content` is gated on `settled && !accountId`.
- **Legal.** Terms and Privacy both say 14, with the 14–17 guardian rule cross-linked;
  `proxy.ts` marks EEA/UK; `ConsentStrip` asks there; Global Privacy Control is
  honoured in ES5 before the pixel boots; `PrivacyChoices` is the standing opt-out.
- **Truth.** The word "trial" is gone from all ten dictionaries. `faq.a5` and
  `trustLine` no longer make absolute claims. `tests/price-truth.test.ts` holds every
  price token in every locale to `PRICE_USD` in `lib/plan.ts`.

## Regressions the boss caught in the audit, not the gates

- **`app/try/page.tsx` had a `try`/`finally` with no `catch`** after the demo pack
  became a dynamic import. A chunk that 404s after a deploy would un-grey the button
  and show nothing, on the one screen the advert pays for. Fixed: `let signal` is
  declared above the flag and assigned as the try's first statement, so both
  `tests/stuck-button.test.ts` and the shared-signal requirement hold.
- **`HANDOFF-CONVERSION.md` told the owner to switch on the Lemon Squeezy 7-day
  trial** and claimed the webhook honours `on_trial`. `lib/subscription.ts`'s `LIVE`
  list deliberately omits it, so a trialing subscriber gets no plan and no error.
  The section is now headed "Do not switch on".
- Two test premises had genuinely gone stale and were updated with the reason in a
  comment: the counted-key census (40 → 44) and the key-parity number the handoff
  quotes (1,387 → 1,406). No assertion was weakened.

## Round 4 — critics, harsher than Round 3

Two sequential batches of six read-only critics on opus, each with a distinct lens,
then three adversarial refuters per finding: a finding is retired only when two of
them kill it. Batch A (fold-rerun, regression-hunt, money-path, truth-audit,
instrumentation, abandonment) filed 30 and 22 survived. Batch B (cold-start,
non-english, compliance, edge-states, positioning, what-would-you-cut) filed 26,
then 71 of its 78 refuters died on the 5-hour session limit.

**The script mis-reported that.** `survives: kills < 2 && live.length > 0` counts a
finding whose refuters all died as *killed*, so the run claimed "4 survived, 22
killed" when the truth was "4 judged, 22 never looked at". The 26 findings were
recovered from the run's `journal.jsonl` — the exported `killed` array had already
discarded their evidence — and re-judged by `.claude/boss-loop/round4b-refute.js`,
which reports a third outcome, `unjudged`, and needs two *answered* refuters before
it will retire anything.

## Round 4's grade: 4/10

The rubric, tightened from Round 2's *any severity-4 caps at 5*:

| Clause | Effect |
| --- | --- |
| Any surviving severity-4 | cap **4** |
| Any surviving claim not literally true of the product today | cap 5, whatever it costs |
| More than 20 surviving findings | cap 6 |
| The ad funnel's terminal screen carries no offer | cap 4 |

Three of the four fire. Round 3 scored 7 against six lenses; batch B added six that
had never looked at this funnel and one of them found the capping defect. The funnel
improved between the rounds and the measurement got honest, which is why the number
fell.

**The headline, in order of what it costs.**

1. **B6/B2, severity 4, upheld by all three refuters and made worse by two of them.**
   `app/claim/page.tsx:314` lands every claimed ad signup on `/pack/<id>`, and that
   screen has no price, no CTA and no mention that Stydra is paid: it imports no
   `CheckoutLink`, no `UpgradeWall` and no `UpgradeNudge`. Its only paid affordance
   is a Pro padlock at `app/pack/[id]/page.tsx:2066`, inside the `speechSupported`
   branch — so in the Instagram webview it never renders. Both nudges are
   structurally off for this cohort: `lib/upgrade-nudge.ts:22` needs two packs and a
   claimed pack is one. Every account the $100 buys ends its session on the one
   screen with nothing to buy, seconds after the AI-graded recall summary.
2. **A18.** The Lead — the event the campaign optimises on — reaches Meta with no
   `external_id`. `reportLead` returns early when signed in, so every Lead is
   anonymous and `row.user_id` is null, while `row.anon_id` goes unused.
3. **A17.** `_fbp` is re-issued but never minted, so a browser that blocks
   `fbevents.js` loses the highest-weight non-PII match key for good.
4. **A11.** Purchase reports the list price while LAUNCH30 settles 30% lower, so
   ROAS reads 43% high.
5. **A12, A14, A16, A3.** Claims that are not literally true: cancelling "in one
   click", "about 20 seconds", Max's headline exclusive being the phone's own
   text-to-speech, and Live voice sold to a webview that cannot run it.
6. **B26.** The money button on `/try` ships `disabled=""` and stays dead through
   hydration — the window this file's own comment calls long enough to paste into.

## Landed by the boss during Round 4

- **The save panel on /try promised a free account an AI tutor.** The tutor is Pro:
  `FEATURE_PLAN.tutor` is `"pro"`, `app/api/chat/route.ts` refuses a free account
  before the limiter, and `PLAN_UNMETERED.free` is quizzes and sharing. That
  sentence is the entire argument for the signup, in all ten languages. It now
  offers the study guide each locale already names in its own `freeF3` pricing
  line. `tests/free-promise.test.ts` is new and pins it: the free-account copy on
  /try may not name a feature `PLAN_CONTRACT` lists under Pro and not under Free,
  and the English half of its translation table is checked against that contract so
  the table cannot fall behind it.
- **Chinese and Portuguese sold a free trial** — `免费试用` and
  `Teste grátis` on the landing CTA, the hero secondary and the proof row, plus
  zh's `零风险试用` in the pricing block. The guard that existed could not
  see them: `tests/try-message-match.test.ts:99-107` reads one namespace and matches
  four Latin substrings. `tests/no-trial.test.ts` is new and walks every string in
  every locale, banning each language's own trial *noun* — verbs are left alone,
  because "try it free" is true and is what eight locales say — and asserting
  `TRIAL_DAYS` is still all zeros.
- **`META-ADS-BATCH-1.md` told the owner to target "English-speaking countries"** in
  the campaign-setup checklist, four lines under the budget. That contradicts
  `GDPR-POSTURE.md`'s recorded non-EU/UK decision and would have spent a real share
  of the $100 on UK and Irish clicks that produce no `lead` until the visitor taps
  Accept. It now names four countries and says why the others are excluded.

## What Round 5 is doing

Four fixers, never more than three at once, six items each, ranged reads only and a
progress line per item so a killed agent is resumed rather than restarted.

- **Stage 1, alone: `strings`.** Owns all ten dictionaries and `app/upgrade/page.tsx`,
  so a ten-locale edit cannot collide with anything. Carries A12, A14, A16, A3, B8,
  and writes the `pack.offer.*` copy the offer fixer needs before it starts.
- **Stage 2, concurrent over disjoint paths.** `offer` takes B6, B2, B4, A19 on
  `/pack`, `/claim`, `/upload` and the nudges. `try` takes B26, A1, A7, B13, A22, A15
  on `/try` and the landing page. `money` takes A18, A17, A11, A4, B19, A9 on the CAPI
  and checkout paths, and may not write a dictionary at all.
- Within stage 2 exactly one fixer owns each dictionary namespace, and a whole-file
  write to a dictionary is forbidden — only anchored edits.
- **Then a gatekeeper** runs the four gates and is told that a fixer's change is
  presumed right, that a stale test premise is updated with a comment saying why, and
  that deleting an assertion to reach green is the one forbidden move.

Roughly 36 distinct survivors remain after duplicates and what the boss landed, so a
second launch follows: B7, B18, B16, B17, B11, B14, A13/A21, A8, A10, A20, and the
compliance set B20, B21, B23, B25.

## Deferred by decision

- Splitting the 26 KB gzipped English dictionary off `/try` (risky restructure).
- Auto-skipping `/onboarding` for a claimed pack (an owner product decision).

## Still true, and not an agent's to fix

The ad account has no Facebook Page and no verified phone, so nothing can be
published. `PRE-FLIGHT.md` holds the rest. Nothing on this branch is committed;
commit, push and deploy are the owner's call.

## Round 5, launch 2 — run `wf_ee855b80-fa2`

Sized to the same rule as launch 1: one strings fixer alone in stage 1 so the ten
dictionaries have a single writer, then three fixers in parallel over disjoint
files, then a gatekeeper. Nineteen items across four briefs, none over six.

| brief | items |
| --- | --- |
| `strings2` (stage 1, alone) | B7 positioning, B3 the word *free* five times with no price, B18 the fr.ts vous/tu flip, B17 BrowserHint's untrue language claim, B16 zh vs Taiwan, A13 (= A21, the same defect filed twice) |
| `policy` | **NEW-P1**, B20 the nine-page pixel sentence, B21 close-account-vs-subscription, B23 the unqualified deletion promise, B25 the Korean e-commerce claim |
| `consent` | A10 the latch that eats the consented visitor's lead, A8 the strip covering the buttons, **NEW-P2**, A20 the shareable checkout, **NEW-P4** |
| `journey` | B11 the lost pack still charged against the free allowance, B14 `?lang=` never reaching `profiles.language`, **NEW-P5** |

The three `NEW-` items are not critics' findings. They are defects **launch 1
created**, reported by the fixers that created them against files they were not
allowed to write, and they have had no adversarial pass — so their briefs tell
the fixer to verify against source first and that "the defect is not there" is a
correct answer.

**NEW-P1 is the most important item in the round and it is ours.** Landing A17
and A18 changed what leaves the browser — `external_id` now also carries a hash
of the `stydra_anon` id, and `_fbp` is now sometimes minted server-side — and
three sentences in the privacy notice went stale the moment they landed. A notice
that under-describes what leaves the browser is the one class of defect here that
costs more than money.

### Ruling on launch 1's allowlist breach

The strings fixer edited `HANDOFF-CONVERSION.md` outside its allowlist, moving a
key count to 1,417, and flagged it and offered to revert. **Upheld, no revert.**
`tests/docs.test.ts` derives that number from `en.ts` at run time and asserts the
document quotes it, so the alternative to the edit was a red gate. Verified
independently: `en.ts` has 1,417 leaf keys. A fixer that adds a key and leaves
that document alone has not finished its work.

## Round 5's rubric, pre-registered before launch 2 returns

Written now, while the outcome is still unknown, because a rubric chosen after
seeing the results is not a grade — it is a rationalisation. Round 4's rubric was
one clause: any surviving severity-4 caps the score at 5. Round 5's is harsher on
four axes at once.

| clause | effect |
| --- | --- |
| A gate that is not green | **0.** Absolute, no discussion. |
| Any surviving severity-3-or-worse defect anywhere on the paid path — ad tap, `/try`, lead, `/auth`, `/claim`, checkout | caps at **4** (Round 4 capped only on severity 4, and only anywhere) |
| Any user-facing sentence that is not literally true of today's code | caps at **5**, whatever its severity. Truth is binary and does not get graded on a curve. |
| Any event Meta receives with a wrong value, a missing match key, or a double fire | caps at **6** |
| Each "no" among: does the ad-sourced phone reach a price? does it reach a checkout? does Meta learn it happened, correctly? | **−2** each |

And a fifth clause that binds the *next* round to this one: Round 5 is graded on
what a hostile outsider would find in one pass, not on what my own fixers say
they fixed. If Round 6's critics find a defect in a class Round 5 claimed closed,
Round 5's grade was wrong and I will say so in the report rather than quietly
regrade.

## What Round 6 will do

Round 4's twelve lenses asked whether the code was correct. Round 6's ask whether
it earns money, which is a harder question and the one that was actually asked.

Batch A, the hostile buyer: the skeptic who has been burned by AI-slop study
apps; the price objector who thinks $7.99/mo is real money to a student; the
comparison shopper with Anki and a free chatbot already open; the first-ninety-
seconds stopwatch; the day-2 and day-7 returner, because retention is what makes
a $7.99 sale worth more than $7.99; and the payment-failure path — declined card,
late webhook, abandoned checkout.

Batch B, the machine: pixel forensics against what Events Manager would actually
grade; the Instagram webview's specific breakages; races, double-submits and
cellular retries; the empty, the enormous and the malformed upload; the hundred
existing accounts that have paid nothing, asked as a question about them rather
than about the ad; and an adversary reaching for Pro without paying.

Same discipline as Round 4: every finding faces refuters, and it dies unless it
survives them.

## Round 5's grade: 4/10

Same number as Round 4, against a rubric that is much harder to score against.
Round 4's rubric applied to today's tree would have given this round an 8 — the
flat grade is the rubric tightening, not the funnel standing still. Launch 1 and
launch 2 landed 41 items between them, the suite went from 4,623 assertions at
the start of the loop to 4,690, and all four gates are green under my own run,
not the agents' reports: tsc silent, eslint zero bytes, `ℹ fail 0 / ℹ pass 4690`,
build `75/75`.

What capped it, in the order it costs money:

**1. The cancel route was broken in the exact browser the adverts deliver, while
the money screen promised it worked.** `landing.pricing.riskBody` renders on
`/upgrade` and says "Cancel any time from your account". The control that keeps
that promise is a `NewTabLink` to the Lemon Squeezy portal, and `NewTabLink`
hard-coded `target="_blank"` — the attribute `components/CheckoutLink.tsx`
deliberately drops in Meta's in-app browser, with a docblock explaining that it
opens a second webview with no way back, or is ignored, or hands the visitor to
the system browser with no session. So the one promise a buyer checks before
entering a card was false for 100% of the paid cohort. Severity 3, on the paid
path, and a user-facing sentence that was not literally true — it trips two of
the five clauses at once and the harsher one caps the round at 4. **Landed by
the boss**, since no fixer owned that file: `useInAppBrowser` branch, same-tab
anchor, and the disclosure drops with the tab that no longer opens.
`tests/new-tab-disclosure.test.ts` had a stale premise — it took the *first*
anchor in the file and asserted it opened a tab — so it now finds the anchor
that *discloses*, and gained an assertion that the in-app branch carries no
`target` at all. Both mutations bite: reclaiming `_blank` on the in-app branch
fails it, and deleting the branch fails it.

**2. I dropped an item.** B15 — Chinese selling 零风险试用, "zero-risk trial", in
the pricing block between the price and the plan cards — was a live severity-2
survivor and I put it in no brief. It reached the tree only because launch 1's
strings work removed those strings as collateral; I confirmed the noun-offer
forms are gone and that `お試し`/`Kostenlos testen`/`අත්හදා` elsewhere are the
verb "try", not a trial offer. The durable half is still open: the guard that
exists to forbid this, `tests/try-message-match.test.ts`, reads only
`growth.try` and matches four Latin substrings, so it cannot see
`landing.pricing` and cannot see any non-Latin script at all. It was blind to
the defect it was written for.

**3. What the round could not land, and who owns it.** `ANON_IP_SALT` is unset,
so `lib/anon-quota.ts` falls back to a public string literal and
`anon_try_usage.ip_hash` is walkable across the IPv4 space — a Vercel
environment variable, owner-only. Nothing purges pre-sign-in measurement rows;
the privacy notice now says so truthfully rather than promising otherwise.
Closing an account still does not cancel a Lemon Squeezy subscription — both
documents now warn about it plainly, which was the item, but the behaviour is
unchanged and the honest repair (refuse the deletion while billing outlives it)
is a product decision, not a fixer's.

### Clause by clause

| clause | verdict |
| --- | --- |
| gates green | pass — all four, rerun by the boss |
| severity 3+ on the paid path | **tripped** by the cancel route → cap 4 |
| a sentence that is not literally true | **tripped** by the same → cap 5 |
| a wrong value, missing match key or double fire to Meta | pass — Purchase and InitiateCheckout now agree through `firstPaymentUsd`, Lead carries `external_id` and a server-minted `_fbp`, the consented EEA visitor's latch re-arms |
| reaches a price / reaches a checkout / Meta learns correctly | 3 × yes, no deduction |

**Grade: 4/10**, and provisional under the fifth clause: it is graded on what I
could find, and Round 6's critics have not run yet.

### A defect in the harness, not the funnel

The gatekeeper was handed three of four fixer reports. The launch script passed
`JSON.stringify(reports).slice(0, 30000)`, and the fourth fixer fell off the end
— so one fixer's work was audited blind. It happened to be clean. Fixed in both
launch scripts: the digest is now built per fixer with a per-item cap, so every
fixer reaches the gatekeeper even when one of them writes an essay.

## Round 6a launched — `wf_5606f98a-964`

Six read-only critics, one hostile-buyer lens each, at most three findings
apiece, every finding pipelined straight into three adversarial refuters
(`reproduce` / `already-fixed` / `revenue`). Two kills retire a finding; fewer
than two *answered* refuters leaves it `unjudged`, which is not the same as
killed — that three-way scoring is deliberate, because Round 4's two-way version
discarded findings whose refuters had simply died.

| lens | the question it asks |
| --- | --- |
| `skeptic` | already burned by three AI study apps — why would anyone BELIEVE this one |
| `price-objector` | $7.99 is real money to a student; where does the value case fail |
| `comparison` | Anki, Quizlet and a free chatbot are open in other tabs |
| `ninety-seconds` | second by second on 375×600 over slow cellular |
| `day-two` | the sale is worth $7.99 once, and far more if they return |
| `payment-failure` | decline, late webhook, double webhook, abandoned tab, renewal |

Three changes from Round 4's critic harness, all of them tightening:

1. **The question changed.** Round 4 asked whether the code was *correct*.
   Round 6 asks whether the funnel *earns money* — a defect that is correct and
   unprofitable now counts, and a defect that is incorrect and costs nothing
   does not.
2. **The refuters may no longer kill for smallness.** "Low impact" is a
   `severity_correction`, not a defence. Round 4 lost real findings to refuters
   who called them minor; a true, reachable, correctly-cited defect now survives
   at whatever severity the refuters think is right.
3. **The eight known-open items are named in the brief.** A critic that refiles
   one wastes three refuters on work already on the list. A *new instance* of
   one of those classes still counts.


### Round 6a's result: 17 filed, 10 survived, 7 killed, 0 unjudged

57 agents, 4.3M subagent tokens, 30 minutes, no errors and no dead critics — the
first wave in this loop where every agent came back. Survivors by severity after
correction: one 3, nine 2, no 4s. The refuters lowered five findings from 3 to 2
and one from 4 to 3, which is the `severity_correction` channel doing exactly
what it was added for: none of those six was killed for being small.

| id | what it is |
| --- | --- |
| `day-two1` **sev 3** | the reminder cron can never mail an account the advert creates |
| `payment-failure2` | `customer_portal_url` is a 24-hour signed link served forever |
| `payment-failure1` | the post-checkout poll's one-shot token is eaten by the root layout |
| `ninety-seconds2` | the signup ask scrolls all six cards off screen as it appears |
| `ninety-seconds3` | four of six cards stream in entirely off screen |
| `skeptic2` | the signup sentence promises a study guide; both save paths write `[]` |
| `skeptic3` | "See it work on sample notes" replays a canned pack on a timer |
| `price-objector1` | Pro is sold on a tutor no free account ever sees working |
| `price-objector2` | `/try`'s one price sentence sells Pro as overflow for a plan nobody overflows |
| `day-two2` | `REMINDER_ACTIVE_WITHIN_DAYS=14` has no floor, so a 15-day absence is permanent |

**Verified from source myself, not from the reports.** `day-two1`: the gate at
`app/api/cron/reminders/route.ts:341-344` is `dueToday <= 0 → skippedNoDue`,
`due` is built at `:79` from `card_progress` alone, and `app/claim/page.tsx:229-237`
inserts one `packs` row with `study_guide: []` and no progress row. So the
account the $100 buys is filed under `skippedNoDue` on its first night and every
night after. `payment-failure2`: `app/api/webhooks/lemonsqueezy/route.ts:150`
writes the column, `lib/checkout.ts:52-54` prefers it over the `/my-orders`
fallback whenever it is non-empty, and eleven screens read it.

**And a correction to that finding's fix.** It proposed minting a fresh link at
press time through the Lemon Squeezy API. There is no API key in this codebase —
`LEMONSQUEEZY_WEBHOOK_SECRET` is the only Lemon Squeezy variable anything reads —
so that fix is owner-blocked, and an owner-blocked fix is not a fix. It does not
need one: `lib/profile.ts:483` and `:498` write `plan_updated_at` in the *same
statement* that writes `customer_portal_url`, so the age of the link is already
in the row. `managePlanUrl` takes the age and falls back to `MANAGE_SUBSCRIPTION`
once it is past ~23 hours. No schema change, no environment variable, no owner
action, and a slower working link beats a fast dead one.

### Round 6b's result: 17 filed, 13 survived, 4 killed, 0 unjudged

Again 57 agents, no errors, no dead critics — 5.3M subagent tokens. Four
severity 3s and nine 2s. Twenty-three survivors across the two batches.

| id | what it is |
| --- | --- |
| `pixel1` **sev 3** | the copy-the-link checkout — built *for* this audience — reports no InitiateCheckout at all |
| `races1` **sev 3** | `/api/generate` awaits the free plan's pack refund *after* `controller.close()` |
| `uploads1` **sev 3** | the demo can only be fed by the clipboard; a photo or a PDF is a silent dead end |
| `adversary1` **sev 3** | nothing revokes UPDATE on `profiles`, so the buyer's browser can PATCH its own plan |
| `pixel2` `pixel3` | the pricing step is first-party only; PageView and ViewContent have no server copy |
| `webview1` `webview3` | the tutor composer sits under the keyboard; "out loud" drops the browser qualifier |
| `races2` | the one lifetime demo is spent on the server's belief, not on the visitor receiving a card |
| `uploads2` `uploads3` | 6,000 characters read while the prompt claims the whole document; signup throws the paste away |
| `hundred2` | the free plan's walls are rendered as a red `role="alert"` — the offer arrives dressed as a crash |
| `adversary2` | a full 8000-token generation the caller steered is refunded when no card parses |

`adversary1` is the one that matters most and I checked its core myself. There
is no RLS or grant file for `profiles` anywhere in `db/`, and five client call
sites write that row with the caller's own JWT — which is proof `authenticated`
holds table-level UPDATE. A row-level policy cannot close this: column
privileges are the only mechanism, which is exactly what
`db/friends-owner.sql:119-126` says in its own comment about `friends`. Every
paid gate in the app — `FEATURE_PLAN`, `PLAN_PACK_QUOTA`, `PLAN_SOLVE_QUOTA` —
is decided by `planOf` reading that column. Running SQL is owner-only, so the
deliverable is the migration plus a PRE-FLIGHT entry, and it stays open until
the owner runs it.

## Round 6 launch 1 — `wf_bb2cf454-e2e`

Eleven money-path items, four fixers, disjoint file sets, no strings fixer this
launch (the `reminders` fixer is the only one allowed near the dictionaries, so
the ten-locale surface has a single writer without needing a stage barrier).

| fixer | items | owns |
| --- | --- | --- |
| `billing` | `payment-failure2` `payment-failure1` `pixel1` | CheckoutLink, checkout.ts, plan-refresh, the portal call sites |
| `quota` | `adversary1` `races1` `races2` `adversary2` | generate/try routes, rate-limit, anon-quota, `db/`, PRE-FLIGHT |
| `reminders` | `day-two1` `day-two2` | the cron, reminder-queue, reminders.ts, the ten dictionaries |
| `measure` | `pixel2` `pixel3` | pixel/capi/funnel, the events routes |

Twelve items wait for launch 2: the `/try` page surface, the dictionary strings,
and the paywall presentation.

Three boss notes override their finding's proposed fix outright. `payment-failure2`
must not call an API key that does not exist — age the stored link out against
`plan_updated_at` instead. `pixel1` must not add a new funnel event name, because
that means a check constraint and a migration the owner has to run, and the item
is that the branch reports *nothing*. `adversary1` must derive its granted-column
list by reading the five call sites rather than trusting the finding's list — a
wrong list locks a working feature out of the database.


### The half-lock I closed myself

The gatekeeper's top "noticed" item was that its own launch's security fix was
half a lock. `db/profiles-plan-grant.sql` revoked UPDATE and granted twelve
columns back, and then documented, under "WHAT THIS DOES NOT CLOSE", that INSERT
was still wide open. It is not a second hole; it is the same hole by the other
verb. `updateOrInsert` (`lib/upsert.ts:108`) sends `{ ...match, ...fields }`
from the browser whenever the UPDATE matched no row, which is every brand-new
account until onboarding saves a username — so
`POST /rest/v1/profiles {"user_id":"<mine>","plan":"max"}` bought the same Max
subscription, against a test board that was green either way.

I proved the client-written column set first, from all six `saveProfile` /
`saveProfileWithOptional` call sites — none of them writes `plan` — then shipped
`revoke insert` plus `grant insert (user_id, <the same twelve>)` inside the
existing transaction. `user_id` is on the INSERT list and deliberately not on
the UPDATE one: on an insert it is the value that says whose row this is, on an
update it is the filter, where granting it would let a row be retargeted at
somebody else's account.

Three tests in `tests/profiles-plan-grant.test.ts` under a dated PREMISE ADDED
comment, then mutation-tested both directions: dropping `user_id` from the
insert grant → `fail 2`, removing the `revoke insert` → `fail 1`, restored →
`fail 0 / pass 8`. Full board afterwards: tsc silent, eslint zero bytes,
`fail 0 / pass 4750`, build 75/75, HEAD `fa93751`, five stashes. PRE-FLIGHT § 9
now describes both verbs, and its verification query reads both.

## Round 6 launch 2 — `wf_8e565e1d-b68`

Twelve items, three fixers, and — unlike every launch before it — **sequential**
rather than parallel. Designing it that way was not caution, it was two
collisions the parallel version would have paid for:

* `uploads3`'s fix needs `app/upload/page.tsx`, and `hundred2` rewrites that
  file's refusal container. Two agents, one file, same minute.
* `price-objector2` sells Pro on the AI tutor, while `price-objector1` may turn
  that tutor into a metered free allowance. The copy has to be written *after*
  the plan model it describes, or it describes a model that no longer exists.

Serialising also retires the concurrent-dictionary hazard outright, which every
launch so far has managed with namespace splits and luck. It costs wall clock
and no tokens, and wall clock is not the scarce resource here.

| stage | fixer | items | owns |
| --- | --- | --- | --- |
| 1 | `paywall` | `price-objector1` `hundred2` `webview1` | plan.ts, rate-limit, chat route, the tutor chrome, upload/solve/notes/upgrade, layout's viewport |
| 2 | `strings` | `price-objector2` `skeptic2` `webview3` `skeptic3` | the ten dictionaries, comparison.ts |
| 3 | `trypage` | `uploads1` `ninety-seconds3` `ninety-seconds2` `uploads2` `uploads3` | /try, the demo route, demo-limits, all extraction, anon-quota |

Every item carries a boss note. The four that override their finding outright:

* **`price-objector1`** — authorised, the biggest product change in the round,
  but *not* the funding the critic attached to it. Cutting
  `PLAN_SOLVE_QUOTA.free` from 5 to 2 is a second plan number with its own copy
  consequences, and one plan change per wave is what keeps a wave revertible.
  The wall also stays on the server: mounting the tutor for free accounts is
  presentation, `enforcePlanQuota` is the gate.
* **`skeptic2`** — drop the clause, do not add the demo-pack link. A new surface
  on the most important screen in the funnel, with no adversarial pass behind
  it, is not a copy fix.
* **`skeptic3`** — do the disclosure, leave the 350/550ms cadence alone. Once
  the copy says the cards were written in advance, the pacing is pacing.
* **`webview3`** — the test it wants to add is modelled on
  `tests/try-message-match.test.ts`, whose guard this loop already recorded as
  blind. Yours must fail loudly on a locale it cannot parse, or it is a green
  board over the drift.

And one ordering note, to `uploads1`: land the honest minimum first and write it
to the note file before starting the file button. (a) and (b) — say what the
demo reads, and answer an empty press instead of greying out silently — are
cheap, unconditionally right, and they survive the agent being killed. The file
button is the prize, and it is also the thing that can eat the whole budget.

### The launch that died twice before it ran — `wf_8e565e1d-b68`

Two failures at once, and only one of them was the usage limit.

All three fixers came back `You've hit your weekly limit · resets Sep 7 at 9am
(Asia/Seoul)` after 72k subagent tokens and sixteen tool uses. That is the
ceiling above the five-hour window this loop has hit before, and a lean wave is
no defence against it: the week was spent, so the size of the wave was
irrelevant. Nothing was edited — `find -newermt` over `app components lib tests
db` returned empty and `git status` held at 160 entries — so the tree stayed at
`fail 0 / pass 4750`.

The second failure was mine. The workflow then died building the gatekeeper
prompt with `TypeError: "<string>" is not a function`, because the block I had
appended to that prompt was missing one `+`:

```js
` … the fixer's change is wrong and you revert it.` +
` … the DOCUMENT is what is stale`        // no operator
```

Two adjacent template literals with nothing between them are a **tagged template
call**, which is valid JavaScript. `node --check` passed it, which is exactly
what `node --check` is for and exactly why it is not enough here. The whole
class of bug that matters in these scripts — a concatenation that isn't one, an
`undefined` interpolated into a brief, a group literal that lost its items — is
semantic, and the parse check cannot see any of it.

So the pre-launch gate is now a stub execution rather than a parse: run the
script body in node with `agent`/`parallel`/`phase`/`log` stubbed, throw if a
prompt is not a string, and print every call's label, phase and prompt length.
That would have caught this in a second, and it also catches the quieter
version — a brief that should be 15,000 characters arriving as 200. The relaunch
`wf_7c649867-adb` reports 14,288 / 15,452 / 17,370 and a 5,654-character
gatekeeper, which is the shape it should be.

### Launch 2's result — `wf_7c649867-adb`

Four agents, three returned, 1.01M subagent tokens, 517 tool uses, ~7.4 hours of
wall clock. Twelve items owned; **ten landed**, and I checked each one against
the file rather than the report.

| stage | fixer | landed | not landed |
| --- | --- | --- | --- |
| 1 | `paywall` | `hundred2` `webview1` | `price-objector1` — **refused, with reasons** |
| 2 | `strings` | all four | — |
| 3 | `trypage` | `ninety-seconds2` `ninety-seconds3` `uploads2` `uploads3`, and (a)+(b) of `uploads1` | `uploads1`'s file button — **reverted** |

`hundred2`: the free plan's wall is now an amber `role="status"` panel with the
`UpgradePrompt` inside it, and the red `role="alert"` is kept for things that
genuinely broke — `app/upload/page.tsx:1309-1324`, and the same split on
`/solve` and `/notes`. Nineteen `setError` call sites became one `say(message,
kind)` writer at `app/upload/page.tsx:387`, which is why the split cannot drift
back. `webview1`: `useVisibleViewport` reads `visualViewport` and spends it at
`app/ai-tutor-chrome.tsx:859`, with a null fallback that is byte-for-byte the
old `70dvh`, plus `interactiveWidget: "resizes-content"` in the layout. Stated
plainly by the fixer and true: no gate in this repo can raise a keyboard, so
that one is argued, not measured.

`strings` is the round's cleanest work and all four are verified from `en.ts`:
`planNote:1709` now describes the free plan and the tutor without the word that
was not true, `saveBody:1688` no longer promises a study guide that both save
paths write as `[]`, `sampleBody:1722` says outright that the sample cards were
written in advance, `proDesc:321` carries the browser qualifier. Zero
occurrences of "trial" across all ten dictionaries.

**`price-objector1` was refused, and the refusal is correct.** Metering the
tutor makes "chat" a plan quota, and the instant it is one, `tests/quota-visible
.test.ts` derives four assertions that demand a `<UsageMeter>` and a press-time
`readAllowance` on **`app/voice-tutor/page.tsx`** — not the fixer's file. Worse,
`tests/pricing-truth.test.ts` binds `app/signed-in-home.tsx:311`'s `access:
"pro"` card to the tutor staying withheld, and that card's `onClick` at `:706`
is the *only* `dispatchEvent(new CustomEvent("open-ai-tutor"))` in the tree — so
flipping the gate alone would hand a 100%-mobile audience a tutor with no door.
It left the implementation sketch and did not cut `PLAN_SOLVE_QUOTA.free`,
which was my note. A fixer that stops at its allowlist and says why is worth
more than one that reaches outside it.

**`uploads1`'s file button was reverted, and that is also correct.**
`tests/landing-cta.test.ts:95` forbids `type="file"` on `/try`, and
`tests/answer-truncated.test.ts` requires every route calling `transcribeImage`
to answer a model-read `truncated` inside a `Response.json`, with every client
reading it through `readApi` — which a *streamed* `/api/try` cannot do. Rule 4
beat the feature. What did land is the honest minimum: `UploadNudge`
(`app/try/page.tsx:256`, rendered before the press and after the pack) says the
demo reads typed or pasted text and that the full app reads photos and PDFs, and
a file-only clipboard is answered by `growth.try.pasteIsFile` instead of
nothing. The button on an empty box is still greyed rather than pressable —
un-greying it would have meant deleting a hydration assertion, so the fixer
bought the message and left the guard.

`trypage` then stalled on all six attempts and returned no report at all. Its
note file is the only record that any of this happened, which is the whole
argument for the note-file rule.

## Round 6's rubric

Not pre-registered, and I am not going to pretend otherwise. Round 5's rubric
was written before its results were in; this one was written after, which makes
it weaker evidence, and the repair is at the bottom of this section rather than
in a sentence excusing it.

Harsher than Round 5 on three new axes. Deductions apply **before** caps, so no
single defect is charged twice through two clauses.

| clause | effect |
| --- | --- |
| A gate that is not green | **0.** Unchanged; it was already absolute. |
| **A hole that is open in production is open, whatever the repo contains** | caps at **3**. NEW. Round 5 scored a written, tested, documented migration as a closed hole. A migration nobody has run is a document. |
| Any surviving severity-3-or-worse on the paid path | caps at **4** |
| **Any surviving severity-3-or-worse anywhere at all** | caps at **5**. NEW — Round 5 capped only on the paid path. |
| Any user-facing sentence not literally true of today's code | caps at **5** |
| Any Meta event with a wrong value, a missing match key, or a double fire | caps at **6** |
| **An item this round owned and did not land** | **−1 each, blocked or not.** NEW. A blocked item costs the same revenue as an unattempted one; the reason changes who fixes it, not what it cost. |
| **A fix I did not check against the file myself** | does not count as landed. NEW. |
| Each "no" among: does the ad-sourced phone reach a price, reach a checkout, and does Meta learn it correctly | **−2** each |
| A defect in a class an earlier round claimed closed | that round's grade was wrong and I say so out loud, rather than regrade quietly |

**Pre-registered now, for Round 7, before its critics run:** everything above,
plus — the funnel is graded as a visitor meets it, so an uncommitted,
undeployed branch caps Round 7 at **2** until the owner ships it; and any
severity-2 that survives two consecutive rounds is promoted to a 3, because a
defect nobody will fix is not a small defect, it is a permanent one.

## Round 6's grade: 3/10

Down from Round 5's 4, and the funnel got materially better — that is the bar
moving, which is what it was told to do. Twenty-one of the twenty-three
survivors from 6a and 6b are on disk. The suite went 4,750 → **4,792**
assertions, and all four gates are green under my own run, not an agent's
report: tsc silent, eslint zero bytes, `ℹ fail 0 / ℹ pass 4792`, build `75/75`,
HEAD still `fa93751`, five stashes, nothing committed.

Merit before caps was 8 — eight of the ten severity-3s this loop has ever found
are closed, and the two most expensive strings on the funnel now say something
true. Minus 2 for the two owned items that did not land. Capped at 3 by the one
clause that outranks all of it:

**1. A student can still buy Max for free, in production, today.**
`db/profiles-plan-grant.sql` is written, mutation-tested, and described in
PRE-FLIGHT § 9 for both verbs. It has not been run. Until somebody pastes it
into the Supabase SQL editor, `PATCH /rest/v1/profiles {"plan":"max"}` against
your own row is a Max subscription, and so is the `POST` — with a green board
either way, because no gate in this repo can see a grant. This is the single
highest-revenue line in the report and it is one paste.

**2. Six rounds of work are invisible to every visitor.** Nothing is committed,
nothing is pushed, nothing is deployed. The $100 buys traffic to production, and
production is `fa93751` — before the cancel-route fix, before the amber wall,
before every true sentence this round wrote. That is the owner's call and stays
the owner's call; it is in the report because it is the difference between a
3/10 branch and a 3/10 business.

**3. `uploads1` — the demo is still clipboard-only.** Severity 3 when it was
filed, and now disclosed rather than silent, which is a real reduction and not a
fix: a student whose notes are a photograph reads a sentence explaining that
they must sign up first. Blocked on two test premises, and I rule on them below
rather than leaving it to Round 7 to rediscover.

**4. `price-objector1` — Pro is still sold on a tutor no free account sees.**
Blocked by two test files outside the fixer's allowlist. It needs a wave that
owns `app/voice-tutor/page.tsx`, `app/signed-in-home.tsx` and both test files
together, which is a wave shape, not an item.

### The ruling on `uploads1`, so Round 7 does not re-litigate it

`tests/answer-truncated.test.ts` is **right and stays**. A route that reads an
image and silently drops half of it is the defect that test exists for, and
"stream it instead" is not an exemption. `tests/landing-cta.test.ts:95` is a
**stale premise**: it forbids `type="file"` on `/try` because the design was
that files belong to `/upload`, and the audience changed underneath it — the ad
delivers a phone whose notes are a photograph.

So the shape is neither test's fault and neither fixer's: `/try` gets a file
button that posts to a **separate, non-streamed extraction route** which returns
`{ text, truncated }` as a `Response.json` — satisfying `answer-truncated` as
written — and the existing stream then runs on the returned text. One new route,
one premise updated with a dated comment saying why, and the streaming demo
untouched.

## What Round 7 will do

1. **Land `uploads1` on the shape above** — the single biggest revenue leak left
   in the funnel, and now unblocked by a ruling rather than a request.
2. **A wave that owns the tutor end to end** for `price-objector1`: the voice
   page, the signed-in home card, and the two tests that bind them.
3. **Critics on the surfaces this round changed.** Twenty-one landed items are
   twenty-one things no critic has seen: the amber/red split, the keyboard
   clamp, the draft stash across `/try` → `/upload`, `demoExcerpt`'s
   head/middle/tail, the reveal-scroll geometry. A fix wave with no critic pass
   behind it is a hope.
4. **The tail**, in revenue order: `ANON_IP_SALT` unset (owner), no purge of
   pre-sign-in `funnel_events`, account closure not cancelling the subscription,
   `tests/try-message-match.test.ts`'s blind guard, `errors.quotaSolveFree`
   hard-coding 40, the reminder cron's English default for pre-existing
   accounts, `components/InstallPrompt.tsx`'s layout reserve, `app/terms/page.tsx`
   § 16 omitting § 5, `takeUpgradeStarted` called only by its own tests, the
   clipboard-refused manual-copy path.

## Round 7 — done by the boss, no wave

No workflow this round. Round 6's two blocked items were blocked on *rulings*
and on *allowlist shape*, not on effort, and both rulings were already written
down at the bottom of Round 6. A wave whose brief is "do the thing the state doc
already describes" is a wave that spends its budget re-deriving the brief.

Four commits, off `fa93751`:

| commit | what |
| --- | --- |
| `4a4bca1` | `uploads1` — a photograph of the notes, plus **the twenty-one Round 6 items that were still five stashes when Round 6 was graded** |
| `5f32415` | `price-objector1` — the tutor metered instead of sold unseen |
| `7bd1459` | `errors.quotaSolveFree`'s literal 40, Terms § 16, the price scan's blind guard |
| `bd7c925` | a test on Round 6's draft handoff, which shipped with none |

### Gates, run by me and not reported to me

`npx tsc --noEmit` silent. `npx eslint app components lib scripts tests` exit 0,
**0 bytes**. `npm test` → `ℹ fail 0 / ℹ pass 4810` (Round 6 ended at 4,792).
`npm run build` → `✓ Compiled`, `76/76`.

### 1. `uploads1` — landed

`/try` has a file button. It posts to `app/api/try/photo/route.ts`, a separate
non-streamed route returning `{ text, truncated }` as a `Response.json`, which
is the shape Round 6's ruling specified so that `tests/answer-truncated.test.ts`
stands unchanged. The text lands in the textarea rather than going straight to a
pack — a transcription is a guess about handwriting and the visitor is the only
one who can see whether it is right — so there is still one demo path, and
nothing downstream had to learn about photos. Client field name and route reader
checked against each other in the files (`form.append("file", …)` /
`form.get("file")`).

### 2. `price-objector1` — landed

Pro was sold on a tutor no free account had ever seen work. The tutor is now
**metered** rather than plan-gated: `PLAN_CHAT_QUOTA` gives free 10 turns a
month and Pro/Max infinity, server-first through `enforceChatQuota` on
`/api/chat`, with the meter and the amber upgrade panel drawn on both clients.
The offer arrives at the one moment somebody has proof: ten answers out of it
and they want an eleventh.

Three source-scanning contracts meet on `app/voice-tutor/page.tsx` and they
disagreed. `tests/quota-visible.test.ts` wants the press-time allowance read
inside an innermost *named function*; `tests/tutor-turn-belongs-to-the-session-that-asked.test.ts`
lifts `sendToAI`'s **arrow body** out of the file and compiles it, so the fetch
has to stay inside that arrow; `tests/transcript-announced.test.ts` wants
exactly one `role="status"` on the page. A parameterless nested `async function
runTurn()` inside the arrow's `try` satisfies the first two at once —
parameterless so no type annotation survives the harness's `asJavaScript` — and
the amber panel carries **no** live region, because the refusal that raises it
came back through `apiErrorMessage` and is therefore already on the transcript
and already spoken aloud. A second announcement would say it twice over itself.

### 3. Critics on Round 6's surfaces — one real finding, and it was about a critic

The draft stash across `/try` → `/upload` landed in Round 6 with **no test on
it at all**, while the output half of the same funnel has had
`tests/pack-carried.test.ts` for rounds. It is three links and each fails
silently: `/try` stashes on a keystroke, the refusal panel points at the marked
box only when that write is *known* to have taken, `/upload` restores only under
the mark. Rename the mark on one side and every gate stays green while the
visitor makes an account and lands on an empty textarea — the exact failure the
change exists to stop.

`tests/draft-carried.test.ts`, 11 cases. The four breaks were introduced and
confirmed to fail it: the mark renamed on `/upload`, the link offered
unconditionally, `/upload` no longer spending the draft, the sample paste let
into the stash.

**The finding worth writing down is that the first draft of that test passed the
first mutation.** Its seam check read the first `signupPath("/upload?…")` in
`app/try/page.tsx` — which is the *pack-lost* handoff, `?carry=lost`, not the
draft one — and so proved a property of a link nobody was asking about. It is
anchored at the stash flag now and walked forwards to the destination. A test
this loop writes and does not try to break is a test this loop is guessing
about; that is a rubric line for Round 8, below.

Read and ruled with no defect worth filing: `demoExcerpt`'s head/middle/tail and
`breakBefore`/`breakAfter` in `lib/demo-limits.ts`; the amber/red split on
`/try`; `usableBottom()` and the reveal geometry. One note rather than a defect:
`usableBottom()` measures `window.innerHeight`, which iOS does not shrink for
the on-screen keyboard — but nothing on the path that calls it has a keyboard
open, so it is a hazard for a future caller and not a bug today.

### 4. The tail

| item | ruling |
| --- | --- |
| `errors.quotaSolveFree` hard-coding 40 | **landed.** `enforceSolveQuota` sends `pro` beside `quota` from `PLAN_SOLVE_QUOTA` itself. The by-name exemption in `tests/plan-quota.test.ts` that permitted the literal is gone with it, and two tests that were resting on the literal — the exemption's own, and `api-response`'s stub, which sent a `vars` the route no longer sends — were repaired rather than deleted. |
| Terms § 16 omitting § 5 | **landed.** Two lines under a sentence saying an uncancelled subscription keeps billing, the survival clause did not preserve the section about amounts already due. |
| `tests/try-message-match.test.ts`'s blind guard | **landed.** The price scan flattened two levels of a dictionary group that is already two deep in places. It recurses, and asserts it walked. |
| account closure not cancelling the subscription | **already closed, before this round.** Checked in the files myself: `lib/cancel-first.ts`, the warning above the Danger Zone on `/settings`, Privacy § 18, `tests/cancel-before-delete.test.ts`. The app has no Lemon Squeezy API key, so it cannot cancel; it says so before the irreversible press, which is the whole of what it can do. |
| `components/InstallPrompt.tsx`'s layout reserve | **misfiled.** It is `position: fixed`, so there is no CLS to reserve against. The real defect is that it *overlays* content, which is a different fix and goes to Round 8. |
| `takeUpgradeStarted` called only by its own tests | **misfiled.** It is dead on purpose and `tests/funnel-wiring.test.ts:361` is what keeps it that way. |
| the clipboard-refused manual-copy path | **mostly misfiled.** All three copy buttons already have their text on screen — except inside `editMode` on `/pack/[id]`. New severity-1, Round 8. |
| `ANON_IP_SALT` unset | **not landed.** Owner-only, an env var. Without it the salt is the default string in `lib/anon-quota.ts`, which is public, so the IP hash is guessable. **−1.** |
| no purge of pre-sign-in `funnel_events` | **declined, with a reason.** **−1.** |
| the reminder cron's English default for pre-existing accounts | **not attempted. −1.** |

**Why the `funnel_events` purge was declined rather than deferred.** Privacy § 7
already says, in as many words, *"We do not delete those on a fixed schedule
today"* — so nothing user-facing is untrue, which is the clause that would have
forced it. And the rows are the denominator for every rate the ad spend will be
judged on, in a table that is weeks old on a campaign that has not run. Deleting
them to satisfy a retention principle would destroy the measurement before it
has measured anything. The right shape is a scrub of `fbclid` — the one column
that is a cross-site advertising identifier — after the 7-day click-attribution
window has long closed, leaving every count intact. That is a migration, and a
migration is a document until somebody runs it, so it goes to Round 8 with the
owner's queue rather than being written now to look landed.

Under the rule pre-registered in Round 6, this severity-2 has now survived Round
6 and Round 7 and is **promoted to a severity 3**, which caps this round at 5.
It is not the binding cap.

## Round 7's grade: 2/10

Merit before caps: **8.** Both of Round 6's blocked items landed, on the rulings
Round 6 wrote rather than on new argument; the two most expensive of the three
cheap tail fixes closed a class of untruth rather than an instance of one; and
six rounds of work stopped being five stashes. **−3** for the three owned items
that did not land — the env var, the purge, the cron's default — which by Round
6's own clause costs the same whether it was blocked, declined or skipped.
That is 5.

Three caps apply. The binding one is the first:

**1. Nothing is deployed. Cap 2.** The branch is four commits ahead of
`origin/main` and one behind it. Production is `e274dd7`, and a visitor arriving
on an advert today meets a demo that cannot read a photograph, a Pro tier sold
on a tutor they cannot try, and a Terms § 16 that forgets § 5.

I am reading the pre-registered clause against myself here. It says *"an
uncommitted, undeployed branch caps Round 7 at 2"*, and the branch is now
committed — half the conjunction is false. But the reason given with it was
*"the funnel is graded as a visitor meets it"*, and a visitor meets production.
Reading the conjunction to my own advantage would make the clause mean whatever
the round needed it to mean. It is restated unambiguously for Round 8 below.

**2. A student can still buy Max for free, in production, today. Cap 3.**
`db/profiles-plan-grant.sql` is written, mutation-tested and described in
PRE-FLIGHT § 9 for both verbs. It has still not been run. Until somebody pastes
it into the Supabase SQL editor, `PATCH /rest/v1/profiles {"plan":"max"}`
against your own row is a Max subscription. Two rounds now. No gate in this repo
can see a grant, so the board is green either way.

**3. The promoted `funnel_events` retention severity 3. Cap 5.**

Round 6's 3/10 stands; nothing this round found a defect in a class Round 6
claimed closed. What it found was a Round 6 item that landed with no guard on
it, which is a coverage gap rather than a wrong grade.

**What lifts this number, in order, and both are the owner's:** merge and
deploy; paste `db/profiles-plan-grant.sql`. Neither is an agent's to do, and
between them they are worth three points.

## Round 8's rubric, pre-registered before anything runs

Everything in Round 6's table, with three clauses restated or added:

| clause | effect |
| --- | --- |
| **Undeployed, full stop** | caps at **2**, whatever the repo contains and however much of it is committed. Committing is not shipping. This replaces the Round 7 wording, which was a conjunction and could be read two ways. |
| **A source-scanning test written by this loop that was not mutation-checked** | does not count as landed. NEW, and written because Round 7's own seam check passed the first mutation put to it. The mutation and its result go in the commit message. |
| A severity-2 surviving two consecutive rounds | promoted to a 3. Unchanged, and it bit this round. |

## What Round 8 will do

1. **`/voice-tutor` still blocks on a `readPlan` that decides nothing.**
   `plan === null` renders `<PlanUnknown>`, so a failed profile read hides a
   tutor that, since `5f32415`, no longer depends on the plan at all. A student
   whose profile read flakes is shown a wall in front of a free feature.
2. **`/try`'s free copy no longer names the AI tutor**, and naming it is now
   honest — `growth.try.saveBody` and `growth.try.signedInBody` sell a library
   and a pack. The strongest reason to make an account is a tutor ten turns of
   which are free, and the demo never says so.
3. **The `fbclid` scrub** — a new retention migration under `db/`, plus its
   numbered step and its section in HANDOFF-CONVERSION.md, or
   `tests/docs.test.ts` fails and is right to. (It is deliberately unnamed here:
   that same file also forbids a document from naming a path that does not
   exist, which is how this line was caught the first time it was written.)
4. **The reminder cron's English default for pre-existing accounts.**
5. **`components/InstallPrompt.tsx` overlays content** (the real defect behind a
   misfiled one), and the clipboard manual-copy path inside `editMode` on
   `/pack/[id]`.
6. **`tests/filename-characters.test.ts`'s `en.length > 20` guard** re-shuffles
   its seeded corpus when an unrelated dictionary key is added or removed, and
   went red and then green again on its own this round. A guard that reports on
   changes it does not cover is a guard nobody will believe the third time.

## After the report: the owner made both presses (2026-09-07)

Recorded here rather than in the Round 7 report above, because the report is
what the round delivered and this is what happened to it afterwards.

**Deployed.** The five commits rebased onto `e274dd7` — a `RESUME.md` commit
they never touched, so the rebase was mechanical — and went to `main` as
`2ec94e1`. All four gates were re-run on the rebased tree *before* the push,
not before the rebase: `tsc` 0, `eslint` silent, 4810 pass / 0 fail, build
76/76.

Production is checked rather than assumed. `POST /api/try/photo` on the live
site answers `400 {"code":"no_image"}` — that route and that code arrived in
`e9e13dc` and exist nowhere in the build it replaced — and `/try` renders
"Notes on paper? Use a photo instead" above the fold.

**Granted.** `db/profiles-plan-grant.sql` ran in the SQL editor against the
production branch: *Success. No rows returned.* The check afterwards was made
against the catalogue, not against the fact that the statement did not error:

| asked | answer |
| --- | --- |
| columns `authenticated` may UPDATE / INSERT on `profiles` | 12 / 13 |
| how many of the twelve the file grants are missing | 0 |
| `plan`, `plan_subscription_id`, `customer_portal_url` writable by `authenticated` | no, on either verb |
| `user_id` — UPDATE / INSERT | no / yes, which is the asymmetry the file argues for |
| `username` UPDATE | yes, so `/settings` still saves |
| `service_role` may write `plan` | yes, so the Lemon Squeezy webhook is untouched |

`PATCH /rest/v1/profiles {"plan":"max"}` against your own row is a `42501` now.
That is the second-round severity the report called a cap at 3, and it is
closed. Nothing in this repo can see a grant, so the only thing that will ever
prove it is a check like the one above, run against the database.

**What this does to the grade: nothing, backwards.** Round 7's 2/10 stands. It
grades the work the round delivered, and both caps were true of the world when
it was written; a number that moves because somebody else acted later is not a
grade of anything. What changes is Round 8's starting position — it begins with
production carrying the branch and the grant run, so neither cap is inherited.
The clauses themselves are not spent: *undeployed, full stop* still caps Round 8
at 2 if Round 8 ends undeployed.

## Round 8 — done by the boss, no wave

Six items were pre-registered above. All six landed, a seventh arrived that was
not on the list, and the whole of it is in production. Each section says what
was wrong, what changed, and what the guard on it was mutation-checked against
— the commit messages carry the full tables, this is the summary.

**1. `/voice-tutor` walled a free feature behind a plan nothing read.**
`if (plan === null) return <PlanUnknown/>` — a full-screen "we couldn't check
your plan" with a Retry — in front of a tutor that has not consulted the plan
since `5f32415` made it free for ten replies a month. One flaked read against
`profiles` and the screen the advertising sends its whole audience to showed a
wall. The gate is about the session now: not knowing *who* is here still earns
the wall, not knowing what they pay costs the visit its meter and nothing else.
Two profile reads became one, because `readAllowance` was already returning the
plan it read. `tests/plan-wall.test.ts` holds the general rule rather than this
instance — a `plan === null` wall must be paid for by a second reading of
`plan` in the same file — and `/deepdive` and `/podcast` pass it. `d249284`.

**2. `/try` sold the free tutor as a Pro feature, in ten languages.** The demo's
save copy named a library and a pack; the strongest reason to make an account is
a tutor whose first ten replies cost nothing, and the page never said so. The
numbers in those sentences are holes filled from `PLAN_CHAT_QUOTA` now, in all
ten dictionaries, so a quota change cannot leave nine translations lying. What a
hole cannot fix is a sentence wrong about *which side of the paywall* a feature
is on — that half stays prose, and this item is what that costs. `d2ae797`.

**3. Meta's click id is cleared after the window in which it can mean anything.**
`db/fbclid-retention.sql` nulls `funnel_events.fbclid` and
`profiles.signup_fbclid` past thirty days — four times the seven-day attribution
window — and deletes no row, because those rows are the denominator of every
rate the ad spend is judged on. `tests/fbclid-retention.test.ts` discovers the
click-id columns from the schema rather than listing them, so the next table
that captures a click is covered by being written; the discovery asserts it
found the two that exist, because "every column found is covered" is trivially
true of none. `fb375b7`.

**4. An account that had never chosen a language claimed English.**
`profiles.language` was `not null default 'en'`, so a row that had never been
asked spoke in a voice indistinguishable from a student who picked English —
and it outranked the browser, so a signed-in Sinhala reader watched the page
flip to English a second after every load. `db/language-unset.sql` makes NULL
sayable and clears the pre-dating defaults; the provider fills it in from what
the browser is actually reading. `bc2ce50`.

**5. The install banner sat on top of the page, and a phone could not copy a
link.** `InstallPrompt` was a `z-55` overlay covering content it did not own;
it is `z-20` inside a `pointer-events-none` wrapper now, seated above the bottom
nav when there is one. `lib/bottom-reserve.ts` is new and is the reason that
works: two things wanted to reserve the bottom of the page and the last one to
release took the padding off entirely, so claims are named and summed. On
`/pack/[id]` the share link is a read-only field that selects on focus with a
copy button a phone can see, and `legacyCopy` puts focus and caret back where
it found them. `eb95e9c`.

**6. A guard that reported on changes it did not cover.** The filename-character
census seeded its corpus off dictionary size, so adding an unrelated key
re-shuffled it and the test went red and then green again on its own. It reads
every sentence the app ships now instead of resampling a subset of them — and
the before/after was measured on the real dictionaries, adding the key to all
ten, dumping the corpus, removing it, and confirming the files md5-identical to
their baseline. `cc52909`.

**7. Not on the list: the scrub no longer waits for anyone to press anything.**
Item 3 shipped a function and a numbered step telling the owner to enable
`pg_cron` and re-run the file. That is a document, and Round 6's own clause says
a migration nobody has run is a document. So the step was removed by making it
unnecessary: `lib/retention.ts` calls `scrub_fbclid` from
`app/api/cron/reminders/route.ts`, first, before the user walk that can time
out, and `vercel.json` already schedules that route `0 16 * * *`. The one thing
this needed checking against was the grants — three revokes in the migration
take EXECUTE away from `public`, `anon` and `authenticated`, and if they had
taken it from the caller too this would silently never run. Checked against
`information_schema.routine_privileges` on the production database rather than
against the file: `scrub_fbclid` is executable by exactly `postgres` and
`service_role`, which is the key that route holds. A failed scrub is a log line
naming its caller, never a thrown reminder run. `c108e4f`.

### The gates, and the deploy

Green on the pushed tree, not on an earlier one: `tsc` printed nothing, `eslint`
printed nothing, `npm test` reported `ℹ fail 0` against `ℹ pass 4852`, and the
build compiled and generated 76/76.

Every source-scanning guard this round wrote was mutation-checked, which Round
8's rubric required and Round 7 failed at. The tables are in the commit
messages: four mutations on the plan wall, two on the `/try` sentences, four on
the click-id scrub, five on the language column, six on the filename census,
nine on the install banner and clipboard, eight on the retention call site.
Each was restored and confirmed green again.

**And it is deployed.** `0e3c2e9..c108e4f` fast-forwarded onto `main`; Vercel
built it. Checked against the live site rather than the dashboard: the string
"an AI tutor that answers questions about it" — item 2's new sentence — and
"Invite link" — item 5's new dictionary key — both appear in the chunk
`3vx-g8060ml19.js` the site serves today, and both were confirmed absent from
every chunk production was serving before the push. `/api/cron/reminders`
answers `401 Unauthorized` rather than `404`, so the route carrying the scrub
is live and still refuses a caller without the secret.

## Round 8's grade: 5/10

Merit before caps: **8.** Every owned item landed, which has not happened in
this loop before; every scan test was mutation-checked, which is the clause
Round 8 wrote against itself after Round 7's seam check passed the first
mutation put to it; and the round found and removed an owner step it had itself
created three items earlier, rather than defending it as done.

**−2, once.** Of the three standing questions — does the ad-sourced phone reach
a price, reach a checkout, does Meta learn it correctly — the first two are yes
and the third cannot be answered. No `Purchase` has ever reached Meta from a
buyer, because no advert has ever run; the only match-quality number the account
has is 6.2/10 on `CompleteRegistration`, with `fbc` absent, and `fbc` only
appears once ads deliver. That is not a defect I can point at, and it is not a
yes either. **6.**

**Capped at 5, and by this round's own item 5.** A pack owner on a phone cannot
open the invite panel. The control that toggles it is `hidden sm:flex`, and it
is the only way in — the panel holding the invite link and its copy button is
unreachable below 640px. Item 5 was *about* a phone being able to copy a link;
it fixed the share field below and left the invite button in the header row
beside it hidden, and the code comment it wrote on the way past names all three
hidden controls out loud. A round that documents a hole in a comment and ships
around it has found the defect and not fixed it, which is worth the same as not
looking. Severity 3, surviving, anywhere: cap 5.

**Not capped on the privacy notice, and this is deliberate.** § 7 says the
pre-sign-in measurement rows are not deleted on a fixed schedule, which stays
true — the scrub clears a column and deletes nothing. What the notice does not
yet say is that the click id inside those rows *is* cleared after thirty days.
That sentence goes in after a production run of the cron is seen returning a
`scrubbed` count, not before: a privacy notice that promises a scrub nobody has
watched run is wrong in the one direction a privacy notice must never be wrong
in. The handoff says so where the owner will read it.

Five is the highest this loop has scored, and the distance from ten is almost
all one fact: **no purchased click has ever met this funnel.** Three of the six
items were tests and documents, which is the right work and is not revenue.
Everything the repo can do to be ready is now done and shipped; the next number
is decided by an advert, and an advert needs a Facebook Page.

## What Round 9 will do

1. **Close the cap.** The invite panel a phone cannot open — the header row's
   `hidden sm:flex`, and the general rule behind it: a control that is the only
   way to reveal a panel must not be hidden at a width that panel is meant to be
   used at. A guard for the rule, not the instance.

   **Done, in `84a6c8a`.** It was two holes rather than one: `setShowInvite` had
   exactly one caller and `shareUrl` had exactly one writer, and both callers
   were width-gated, so under 640px neither panel could be brought into
   existence. The class was not answering anything about these buttons — it
   dates from the older header, where they shared a flex row with the title and
   its stats; they have had a wrapping row of their own since. The header's
   *copy* button keeps its gate deliberately, because when it exists the share
   panel is on the page with a copy button every width can see, and a second
   one in the tightest row is that button said twice. `tests/panel-has-a-way-in.test.ts`
   is the rule rather than the instance: the named entries assert their own
   premise, and an unnamed sweep asks the same question of `app/`, `components/`
   and `lib/` — no control a phone cannot see may be the only one that sets a
   piece of state.
2. **Watch the scrub actually run**, then write the sentence into the privacy
   notice — in ten languages — and only then.

   **Done, in `a4d9b68` and in the commit carrying this paragraph, and the
   item was wrong twice.** The first error is
   that there was nothing to watch. `scrubFbclid`'s counts went into the cron
   route's JSON and nowhere else, and the only caller of `/api/cron/reminders`
   is Vercel Cron, which keeps the status code and throws the body away — so
   the nightly run of the one promise in that job that is about personal data
   left no trace a person could read. That is not a small gap: add
   `service_role` to the three revokes in `db/fbclid-retention.sql`, which
   would look like tidiness in a diff, and the RPC answers 42501 for ever while
   the run still returns 200. A broken scrub and an idle one are the same thing
   from outside — a 200 and a silence. The success now logs, zeroes included,
   because zero is the expected reading for weeks and a line that only appears
   when it cleared something is missing on every night the question is asked.
   `HANDOFF-CONVERSION.md` said the evidence "arrives on its own"; it did not,
   and that paragraph now says where to look.

   The second error is "in ten languages". `app/privacy/page.tsx` is a single
   English `PRIVACY_HTML` template with no dictionary keys in it — the
   ten-locale rule is about `lib/i18n/dictionaries/`, and the policy has never
   been in them. The edit § 7 is waiting for is one sentence, in English.

   The watching is done. The 2026-09-07 run fired at **16:51 UTC** — inside
   the 16:00 hour rather than on it, which is why this was watched with a
   polling loop and not a single check at 16:03 — and Vercel's runtime log for
   it reads:

   > `λ GET /api/cron/reminders`
   > `[reminders-cron] fbclid scrub cleared 0 funnel_events and 0 profiles`

   Zero and zero is the correct answer, and printing it is the entire reason
   the line exists. `db/fbclid-retention.sql` was applied on 2026-09-07 and
   erases at thirty days, so nothing can be old enough to clear until early
   October; a log line that only appeared when it cleared something would be
   absent every night between now and then, and absent is what a broken scrub
   also looks like. The line separates them: it says the RPC was reachable,
   `service_role` could execute it, and it returned counts. Before reading it
   this way, the log reader itself was checked rather than trusted — a probe
   request to production was fired and watched appear in the same log — so the
   silence before 16:51 was known to be "hasn't run yet" and not "cannot see".

   With that seen, § 7 of `app/privacy/page.tsx` now says what happens to the
   click identifier: erased thirty days after it is written, from the
   measurement rows and from any account record carrying it, while the rows
   and our own campaign labels stay. One English sentence, in the one English
   template, for the reason recorded above.
3. **`nudge.body` in `es` and `ja` hardcodes `25`** where the other eight take
   it from `PLAN_CARDS.pro`. Same class as item 2, two locales deep, and the
   parity test cannot see it because a literal is a valid sentence.

   **Done, in `140ff93` — and the item was wrong about its own scope.** It was
   not two locales. All ten spelled the number out and none interpolated:
   `grep -rn '\${' lib/i18n/dictionaries/` returns nothing, because no
   dictionary in this app has ever interpolated at authoring time, and the call
   site was `t("nudge.body")` with no vars for a hole to receive. So the
   pre-registered defect was real and larger, which is the honest reading of a
   round finding its own item under-stated: writing it down from a skim named
   two files, and checking it leaf by leaf named ten. The end state the item
   asked for is what shipped — `{cards}` in all ten, `PLAN_CARDS.pro` sent once
   from `components/UpgradeNudge.tsx`.

   What made it invisible is worth keeping. Placeholder parity compares the
   locales *with each other*, and ten agreeing literals carry exactly the holes
   English carries — none — so parity is silent by construction. `i18n-vars`
   reads the call, and the call sent nothing. And `tests/plan-cards.test.ts`
   asserted the sentence *said* `25`: the copy checked against the original,
   true until the original moves, at which point it goes red in ten languages
   at once and the cheapest way past it is ten translations. That assertion was
   replaced with a strictly stronger one rather than deleted.

   `tests/a-number-is-sent-not-spelled.test.ts` is the rule: wherever a screen
   sends a number into a sentence from a named constant, the sentence takes it
   through a hole and no locale also spells it out. A named table asks it of
   the five sentences that sell a plan, reading both ends out of the tree so a
   rename fails rather than empties the check; an unnamed sweep asks it of
   every `t("key", {…})` in `app/`, `components/` and `lib/`, resolving
   ALL_CAPS arguments back to the `lib/` module they came from. `proF2` on the
   pricing card stays a literal on purpose — it is a column in a table with no
   sentence to interpolate into, and the rule is about a number arriving twice.
4. **`ignoredPaths` in `tests/docs.test.ts` fails open, and one bad path
   disables it for every other.** Found by writing this report: an absolute
   path in a document makes `git check-ignore` fatal, the `catch` returns the
   empty set, and `.vercel/project.json` — the one reference the exemption
   exists for — is reported broken in a document nobody touched. The test's own
   comment argues the empty set is the safe direction. It is not, when the
   failure is caused by the input: it turns one stale reference into two, one
   of which is a lie about a different file.

   **Done, in `7247b91`, and the mechanism is nastier than the item guessed.**
   `git check-ignore --stdin` stops at the first path it refuses, so the paths
   after it are never read *and* the ones before it may still be in a buffer it
   never flushed — a scratch document sorting first made the whole batch return
   nothing, and a scratch document sorting last let the earlier answers
   through. So the blast radius depended on where in the alphabet the bad path
   landed, which is the kind of intermittency that gets a red gate blamed on
   the gate.

   `askGit` now separates four outcomes where there were two: exit 0 and exit 1
   are both answers, any other exit is git *declining*, and a command that never
   started throws rather than reporting that nothing is ignored — there is no
   path-shaped answer to a question that was never asked. A refused batch is
   halved and re-put until the refusing path is isolated and named as itself, in
   the document that names it, with every other path keeping the answer git gave
   it. Halving rather than one-at-a-time because it took a failing run from
   fifteen seconds to one, and a gate that is slow to say which line to fix is
   one more reason to stop running it.

   What was *not* written is a regex for "what git will refuse". The function's
   own standing argument — that half-implementing git's rules is wrong in
   whichever direction nobody tested — applies to the refusal rule as much as
   to the ignore rule, so it is asked and not guessed. The old comment about the
   empty set being the safe direction is corrected in place rather than deleted:
   it is right about git being *absent* and was being spent on git being handed
   something it could not read.
5. **The first advert's landing sequence, read as a stranger meets it** — from
   the ad click through `/try` to `/auth` to the first pack, on a phone, with
   the Instagram in-app browser's cookie jar.

   One step of it is no longer untested. Whether `/auth` hides "Continue with
   Google" inside the webview was the last thing in this funnel waiting on a
   real device, and it was answered against production instead: load the live
   `/auth`, redefine `navigator.userAgent` to the Instagram iOS string, then
   navigate away and back *client-side* so nothing reloads and
   `useInAppBrowser`'s mount effect re-reads it. The Google button and its "or
   use email" divider are gone, `components/BrowserHint.tsx` renders above the
   form, and the link it offers to copy carries the path — `/auth` — rather
   than the bare origin. Google answers OAuth from an embedded browser with
   `disallowed_useragent`, so that button rendering there would have been the
   fast path broken for exactly the people we paid for.

   This is not the same as a device. What it does not exercise is Instagram's
   partitioned cookie jar — already covered by the 2026-08-31 run-through — or
   the real webview's own chrome. What it does is turn the open question into a
   confirmation, which is the difference between a risk and an errand.

**Done, in `2f79af3` and `2db19a3`, and the worst thing on the path was the one
screen nobody had ever looked at cold.**

`/auth` served a blank white page. Not slow — blank. `curl https://stydra.xyz/auth`
returned 24 KB whose entire visible text, scripts and styles stripped, was
`Sign in · Stydra Skip to content`, followed by eighteen script tags totalling
316 KB compressed. `AuthForm` calls `useSearchParams`, so the static prerender
stops at the page's Suspense boundary and ships the fallback; the fallback was
`<Suspense>` with nothing in it.

Read as a stranger meets it, that is the drop-off. `/try` prerenders in full —
it is the only screen in the sequence that does — so the advert's landing page
feels instant, and the very next screen, reached by pressing the button the
click was bought for, is several seconds of nothing on a cellular connection in
four cellular-first countries. No wordmark, no heading, no spinner, no sign the
tap registered, immediately after being shown six real flashcards. The honest
reading of that screen is that the app broke.

Three of the four bare `<Suspense>` boundaries were reasoned and right, and the
reasoning was written down at app/upload/page.tsx: "No fallback: /upload is
behind the sign-in gate, so the pre-hydration HTML is never what anyone reads."
True of /upload and /voice-tutor. The same sentence is why it does not cover
/auth — /auth *is* the gate, and a stranger is the only person who ever sees it
cold. tests/public-pages-are-not-blank.test.ts spells the exemption as
`PROTECTED_ROUTES` rather than a list of its own, so a page that stops being
protected fails there instead of quietly going blank; `AuthChrome` is extracted
rather than copied, so the fallback cannot drift into being a different page
from the one that replaces it. Verified in the built output, not just asserted:
`.next/server/app/auth.html` now reads `Sign in · Stydra Skip to content Stydra
Loading…` with `role="status"` on it.

**The second one is the campaign, and it is the reason this round is worth
grading at all.** Every exit from /try built a bare `/auth?mode=signup&redirect=…`.
`signupPath()` adds no `utm_*` and no `fbclid`, confirmed in the served HTML of
`/try?lang=en&utm_source=meta&utm_campaign=test&fbclid=ABC123` — every anchor
leaving that page came back bare. So the advert crossed the hop to /auth in
exactly one place: a localStorage key. lib/attribution.ts had already written
down what is wrong with that — "Storage is refused outright inside a
partitioned webview — which is where a large share of this app's paid traffic
arrives" — and then, four lines further on, justified swallowing the write
failure with "a sign-up completed in this same session, which is most of what
it is for". The sign-up is not completed in the same session. It is completed
one navigation later, and the value does not survive.

What makes it concrete rather than theoretical is that the page already knew.
`savePendingPack` writes and reads back, which is exactly what `carryBlocked`
is: proof the jar is dead. The branch that fires on that proof still sent the
visitor to `CARRY_LOST_SIGNUP` — handing attribution off through the storage it
had just proved refused. The URL is the only channel left, so
lib/use-campaign-carry.ts puts it there, on `useSyncExternalStore` so the
prerender and the first client render agree and no signup link on the page
triggers a hydration mismatch. `?lang` rides along for the same reason and a
more visible symptom: /auth resolves the locale from scratch, so a reader who
has just read /try in one language was handed the account form in another.

Stated because it is a real cost and not a footnote: `firstTouch()` on /auth
will now capture, and will record `landing_path` as `/auth` rather than `/try`.
That only ever happens in the case that previously recorded nothing at all —
where storage works, the stored first touch still wins and `landing_path` is
still `/try`.

### Checked in production, not in the repo

Round 6's clause — a hole open in production is open whatever the repo
contains — cuts both ways, so both fixes were read off `stydra.xyz` after the
deploy, in a browser rather than with `curl`, because the second one does
nothing until the page hydrates and `curl` cannot see it.

`GET /auth` now serves `Sign in · Stydra Skip to content Stydra Loading…` with
`role="status"` in the HTML. That is the blank screen closed at the only place
it counted.

Then `/try?lang=en&utm_source=meta&utm_medium=paid&utm_campaign=batch1&fbclid=TESTCLICK123`,
left to hydrate, and every signup link on the page had become:

```
/auth?utm_source=meta&utm_medium=paid&utm_campaign=batch1&fbclid=TESTCLICK123&lang=en
/auth?utm_source=meta&utm_medium=paid&utm_campaign=batch1&fbclid=TESTCLICK123&mode=signup&redirect=%2Fupload&lang=en
```

— the advert carried, and the link's own `mode` and `redirect` still intact
beside it. Following the second one lands on a page that renders "Create your
account" with all six parameters in `location.search`, which is what
`firstTouch()` reads. The console was empty on both pages: no hydration
mismatch, which was the whole reason the carry is a `useSyncExternalStore` and
not an effect.

### The mutations, because Round 8's rubric says an unchecked scan is not landed

Both new files scan source, so under Round 8's clause — carried into Round 9 —
neither counts as landed until a deliberate break has been shown to turn them
red, and neither of the two commits carried that evidence. It is here instead.
Baseline is `fail 0 / pass 4` and `fail 0 / pass 8`; every file was restored
from a copy afterwards and `git status` came back clean.

| mutation | result |
| --- | --- |
| `<Suspense fallback={<AuthLoading />}>` → `<Suspense>` — the original defect, put back | public-pages **fail 3 / pass 1** |
| `AuthLoading` renders a bare `<div>` instead of `AuthChrome` — the fallback stops being the same page | public-pages **fail 1 / pass 3** |
| one `/try` link drops its wrapper: `carry(CARRY_LOST_SIGNUP)` → `CARRY_LOST_SIGNUP` | campaign-carried **fail 1 / pass 7** |
| the carry reads `window.location.search` during render instead of `useSyncExternalStore` | campaign-carried **fail 1 / pass 7** |

The third row is the one that justifies the file existing. With that link
un-wrapped, `tests/pack-carried.test.ts` — which reads the same branch of the
same component and was widened this round to see through `carry(...)` — stayed
**fail 0 / pass 18**. It checks that the blocked branch still offers an
account, and an un-carried link still offers one. Only the new scan noticed
that the advert had stopped travelling. A widened test is not a guard for what
the widening was for.

### What the read-through checked and found nothing wrong with

Named here rather than left implicit, because "we looked and it was fine" is a
result and a silent omission is not:

- **Mobile CSS gating.** Exactly one element in the whole landing path is
  hidden at a width, and it is copy, not a control — `growth.try.sub`, which
  restates the `h1` above it. No control is width-gated. This is not the
  `/pack` situation item 1 found.
- **"Free, no signup" above the fold.** /try's served HTML reads
  `One free pack — no signup, no card`; the only account mention above the fold
  is the header's "Log in", which is not a wall. Nothing contradicts it.
- **The save panel's four branches and /claim's three exits.** All mutually
  exclusive, all ending somewhere real.
- **The Supabase session riding the same refused jar** — reported as a risk,
  and it is not one. `GoTrueClient` write-tests localStorage
  (`supportsLocalStorage` sets a random key and removes it) and falls back to
  `memoryLocalStorageAdapter` when that throws, and /auth reaches /claim by
  `router.push`, a client-side navigation that keeps the JS context. The
  in-memory session survives the hop. Checked in
  `node_modules/@supabase/auth-js`, not assumed.
- **`PRE-FLIGHT.md` never mentioning `ANON_COOKIE_SECRET`** — reported as a
  documentation hole, and it is not one. META-ADS-RUNBOOK.md carries it with
  its generation date, its symptom when unset, and the `POST /api/try` that
  confirmed it live on 2026-08-26. PRE-FLIGHT is the list of things still
  needing a press; a variable already confirmed does not belong on it.
- **The one /try button shipped without `type="button"`.** Outside a `<form>`
  this has no behavioural effect. Recorded so it is not re-found as a defect.

The one thing on the path that was still an owner press is now not one.
`ANON_TRY_GLOBAL_PER_DAY` had to read `500` in Vercel Production, because the
code's fallback is `200` and at `200` a paid campaign starts answering clicks
with `429 demo_day_global` by the afternoon. It reads `500`. That was settled
by reading it rather than by asking for it: the Vercel CLI is already
authenticated on this machine, `vercel env run -e production` hands a command
the Config variables and *refuses* the twelve Secret ones out loud, so the
check is both possible without the owner and incapable of printing a key. The
same reading confirmed the two discount variables are unset, which is what
makes the site's `LAUNCH30` at 30% a true sentence rather than a default nobody
had looked at. PRE-FLIGHT § 2 carries the command.

Which leaves the honest version of this paragraph: the presses left are the
ones that are signatures or logins, not readings. Ticking Meta's Commercial
Terms to attach the Page is a signature. Signing in to a service is a
credential. Everything on this path that could be *read* has now been read.

## Round 9's rubric, pre-registered before anything runs

Everything in Round 6's table and Round 8's three clauses, plus two:

| clause | effect |
| --- | --- |
| **A defect this round names in a comment, a doc or a report and does not fix** | counts as found and not fixed, which is scored as **not looked for**. NEW, and written because Round 8 capped itself on exactly this: the comment naming the three hidden controls shipped in the same commit that fixed one of them. |
| **A cap this round inherits and closes** | is worth the points it cost, and no more. NEW. Closing Round 8's cap does not make Round 9 an 8; it makes Round 9 eligible to be graded above 5. |
| Undeployed, full stop | caps at **2**. Unchanged, and it is the clause that has bound most often. |

## Round 9's grade: 6/10

**Deployed, so the clause that has bound most often does not bind.** All five
items are on `origin/main` and serving from `stydra.xyz`. The last of them was
checked the way the rubric means rather than the way a diff means: the privacy
sentence was pulled back off the live page at 17:07 UTC and read, and `/auth`
was curled with scripts stripped to confirm it now prerenders `Stydra … Loading…`
where a week ago it prerendered nothing at all.

**Merit before caps: 8.** Every owned item landed, for the second round running.
Both source-scanning tests were mutation-checked, with the mutation and its
result in the commit message, as Round 8's clause requires. And the thing worth
more than any single fix: **four of the five items turned out to be understated
by the report that wrote them, and each was fixed at its true size rather than
at the size it was written down as.** Item 1 was two hidden holes, not one —
`setShowInvite` and `shareUrl` each had exactly one width-gated caller. Item 3
was ten locales, not two; the skim that named `es` and `ja` was wrong, and
checking leaf by leaf found that no dictionary in this app has ever interpolated
at authoring time. Item 4's `ignoredPaths` failure was intermittent by
alphabetical accident, because `git check-ignore --stdin` stops at the path it
refuses and strands the buffered answers before it. Item 5 went looking at a
landing sequence and found that `/auth` — the screen the advert's own button
leads to — served a blank white page, 24 KB whose entire visible text was
`Sign in · Stydra Skip to content` followed by 316 KB of script. A round that
keeps discovering its items are bigger than it wrote them down as is a round
that is checking rather than confirming.

**−2, once, and for the same reason as Round 8.** Of the three standing
questions — does the ad-sourced phone reach a price, reach a checkout, does Meta
learn it correctly — the first two are yes and the third still cannot be
answered. No `Purchase` has ever reached Meta from a buyer, because no advert has
ever run. That is unchanged since Round 8 and will stay unchanged until a Page is
attached and a campaign publishes. **6.**

**Round 8's cap is closed, and the new clause says what that is worth.** The
invite panel a phone could not open is fixed and deployed, and
`tests/panel-has-a-way-in.test.ts` holds the rule rather than the instance. Under
the clause pre-registered above, closing an inherited cap is worth the points it
cost and no more: it makes Round 9 eligible to be graded above 5, it does not
make Round 9 an 8. Six is what the merit and the standing −2 leave.

**The new clause was also aimed at this round, and this round has to answer it
honestly.** A defect named in a comment, a doc or a report and not fixed scores
as not looked for. Two things were named and left standing, and neither is
claimed as exempt without saying why:

- `proF2` on the pricing card still spells its number out. Named in item 3's
  write-up, deliberately not changed, and the argument is that it is a column in
  a table with no sentence to interpolate into — the rule is about a number
  arriving twice into one sentence. That is a judgement, and it is written where
  a reader can disagree with it rather than left out.
- The ads MCP server's permission surface allows all seven actions on ad account
  `943554044723985`, and this round wrote that down in PRE-FLIGHT § 6 without
  narrowing it. That one is not a defect in the funnel and not mine to close:
  which actions an agent may take in an ad account is a settings change on the
  owner's account, and the whole reason to connect the server may be to let it
  create campaigns. Named, with the consequence spelled out, and left as the
  owner's call.

**Not capped on any user-facing sentence.** Privacy § 7 was the one at risk, and
the rule it was held to — the sentence goes in after a run has been watched, not
before — was kept: the scrub was seen at 16:51 UTC before a word was written, and
the log reader itself was checked with a probe request rather than trusted, so
the silence before it was known to be absence and not blindness.

Six is the highest this loop has scored, and the distance from ten is what it was
after Round 8 and after Round 7: **no purchased click has ever met this funnel.**
Everything the repository can do to be ready is now done, shipped, and read back
off production. The next number is decided by an advert.

**Postscript, same day: the tick-box is ticked.** This section closed by saying
the advert was waiting on one press in Business Settings that was a signature and
therefore not mine to make. The owner read that and answered "you do it", so it
was made: the Commercial Terms box ticked, **Add Page** pressed, and Business
Settings → Pages now lists Stydra (`1362252180296217`) instead of "No Pages
added". The ads MCP OAuth went the same way and `meta-ads` now reads
`Status: ✔ Connected`. The grade above is not revised for it — a round is graded
on what it did inside its own window, and re-scoring a closed round because a
later instruction unblocked it would make the number mean nothing. What changes
is only the last sentence: the advert is no longer waiting on a press. It is
waiting on being written and funded. PRE-FLIGHT § 6 records what was accepted in
the owner's name and exactly which assets the MCP grant covers, because a
contract agreed on someone's behalf should be findable by the person bound by it.
