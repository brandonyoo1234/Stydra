export const meta = {
  name: 'boss-loop-round-3b-launch-1',
  description: 'Round-3 second attempt, launch 1 of 2: four concurrent fixers (ad landing page, app shell tracking, signup flow, consent plumbing+UI), then one i18n apply pass',
  phases: [
    { title: 'Fix', detail: '4 concurrent fixers; A, C and E-consent each run as two sequential stages' },
    { title: 'Translate', detail: 'apply launch-1 key changes across all ten locales' },
  ],
}

const FIXER_SCHEMA = {
  type: 'object',
  required: ['done', 'skipped', 'i18n_changes', 'new_error_codes', 'notes'],
  properties: {
    done: { type: 'array', items: { type: 'string' } },
    skipped: { type: 'array', items: { type: 'string' }, description: 'task + reason, or a cross-file edit the gatekeeper must apply (file, line, exact edit)' },
    i18n_changes: {
      type: 'array',
      items: {
        type: 'object',
        required: ['action', 'key', 'en', 'context'],
        properties: {
          action: { type: 'string', enum: ['add', 'modify', 'delete'] },
          key: { type: 'string', description: 'dot path, e.g. growth.try.trustLine' },
          en: { type: 'string', description: 'exact final English text incl {placeholders}; empty for delete' },
          placeholders: { type: 'array', items: { type: 'string' } },
          context: { type: 'string', description: 'where it renders + tone notes for translators' },
        },
      },
    },
    new_error_codes: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string', description: 'risks, owner-action items, anything the boss must know' },
  },
}

const W = '/Users/brandon/memora/.claude/worktrees/funnel-boss-loop'
const SCRATCH = '/private/tmp/claude-501/-Users-brandon-memora/494a909b-e8a0-4c1d-b33e-053046f6394a/scratchpad'

const CONTEXT = `
You are a FIXER on Stydra, an AI study app at stydra.xyz. This is ROUND 3 (second attempt)
of a boss loop: two rounds of fixes have landed (uncommitted) and twelve adversarial
critics verified 36 remaining defects. Your brief below is your share. Round 4's critics
are harsher than Round 3's, so do each item completely and honestly - a half fix comes back.

The owner is about to spend $100 on Meta/Instagram ads. Funnel: IG ad (vertical video,
~100% mobile, opens in the Instagram in-app webview, usable viewport ~375x600-700)
-> stydra.xyz/try?lang=en&utm_source=meta... -> anonymous demo (paste notes -> 6 flashcards
streamed, no signup) -> signup panel -> /auth -> /claim (saves the stashed pack)
-> /onboarding (username) -> /dashboard -> /upgrade (Lemon Squeezy; Pro $7.99/mo, Max
$24.99/mo; LAUNCH30 = 30% off the FIRST payment, applied automatically by lib/checkout.ts,
which exports DISCOUNT_CODE and DISCOUNT_PERCENT). The campaign optimizes on the "lead"
event (= a completed anonymous demo). There is NO free trial - never write the word "trial"
in any language. ~100 users, zero paying.

WORKING TREE: the repo is a git worktree at ${W} and that is the ONLY directory you may
read, edit, or run commands in. The checkout at /Users/brandon/memora belongs to another
live session - never touch it, never cd into it. Scratch notes go in ${SCRATCH}.

TOKEN ECONOMY - THE PREVIOUS ATTEMPT AT THIS WAVE DIED OF CONTEXT BLOAT AND A USAGE LIMIT.
This is a hard rule, not advice:
  - NEVER read a whole file over 200 lines. grep -n for the symbol first, then
    sed -n 'A,Bp' or Read with offset/limit around the hit. Max 200 lines per read.
  - Never re-read a file you already have in context. Keep tool output short (head, tail,
    wc -l, grep -c).
  - Do not explore outside the files named in your brief.
  - Finish the brief, then stop. Do not write a prose summary anywhere but the schema.

PROGRESS TRAIL - MANDATORY, AFTER EVERY SINGLE ITEM. Your note file is
${SCRATCH}/progress-<YOUR KEY>.md. The moment an item's edits are on disk, append one line:
  echo "item N done: <one clause on what changed, in which file>" >> <note file>
and if you gave up on an item, append "item N skipped: <reason>". Before you start,
cat that file if it exists: a previous copy of you was killed mid-brief, so read the trail,
verify each claimed item against the code, and continue from the first unfinished one -
do not redo finished items. (The tree carries two rounds of uncommitted funnel work in
many files; that is expected and is NOT a sign of a killed attempt.)

HARD RULES:
1. FILE OWNERSHIP IS ABSOLUTE. You may only EDIT the files listed as yours. Three other
   fixers are editing other files in the SAME tree right now. You may READ anything. If an
   item needs an edit in a file you do not own, do your side and put the exact edit
   (file, line, before/after) in "skipped" - the gatekeeper applies it.
2. NEVER edit anything under lib/i18n/dictionaries/. When a change needs a new or reworded
   UI string, write t("your.new.key") and report it in i18n_changes with the exact final
   English. A later agent applies all ten locales. t() accepts any string, so a missing key
   is NOT a type error - tests/i18n.test.ts catches it later. So i18n_changes must be
   COMPLETE: before returning, run
     git diff -- <your files> | grep -o 't("[^"]*")' | sort -u
   and check every key against lib/i18n/dictionaries/en.ts (grep it, do not read it - it is
   1219 keys). Every key you introduce goes in the list with its English; every key your
   diff stops using goes in with action "delete".
3. Do NOT run "npm run build" or "npm test" - other agents share the tree. You MAY run
   npx tsc --noEmit (it must be clean of errors in YOUR files; an error in another fixer's
   file mid-edit is not yours to fix) and single test files: npx tsx --test tests/<f>.
4. Do NOT git commit, push, stage, or stash anything.
5. NO DARK PATTERNS. No fake urgency, fake scarcity, invented testimonials or social proof,
   no countdowns. Every claim must be literally true of this product today. Numbers (card
   counts, prices, quotas) come from lib/plan.ts / lib/checkout.ts, never typed from memory.
   tests/pricing-truth.test.ts and tests/price-truth.test.ts scan copy for numbers - read
   their rules before putting a number in a string.
6. Match the repo's style: comments here are narrative and explain constraints, they do not
   restate code. Read neighbouring code before writing. Read AGENTS.md first (86 lines).
7. Server error contract: routes answer { error, code, vars }; a NEW code must be added to
   CODE_KEYS in lib/api-response.ts and reported in new_error_codes.
8. If a sub-task is riskier or bigger than described, do the safe subset and put the rest in
   "skipped" with the reason. A working funnel beats a clever diff.
Return ONLY the structured output. Your final text is data for the boss, not prose.
`

// ── A: the ad landing page ─────────────────────────────────────────────────
// Round-3 attempt 1 already landed on this file: revealResult() on the real run,
// the authHint() gate before loadSupabase, view_content gated on settled && !accountId,
// and the privacy link as a NewTabLink. Those are DONE - do not redo them.

const A1 = `
YOUR KEY: A-try. STAGE 1 of 2. Note file: ${SCRATCH}/progress-A-try.md
YOUR FILES (exclusive): app/try/page.tsx, components/BrowserHint.tsx.
Read-only for you: lib/auth-hint.ts, lib/webview.ts, lib/pending-pack.ts.
Stage 2 (you, next) does the sample flow, the duplicate CTA and the card counts on the same
file - do not start those.

ALREADY DONE ON THIS FILE IN A PREVIOUS ATTEMPT, DO NOT REDO: the real run now calls
revealResult() (scroll into view) at the start of a run and from the catch path;
authHint() gates loadSupabase() so an anonymous visitor never downloads the auth chunk;
useFunnelOnce("view_content", settled && !accountId, ...); the privacy link under the
textarea is a NewTabLink. Four items remain.

1. Fold at 375px (sev 3, three critics agreed). Measured with the current classes: nav 62px,
   eyebrow to y=106, h1 (3 lines of text-3xl) to 214, sub to 249, textarea (rows=6) 309-491,
   trust line 505-544, primary CTA 560-604, "Use sample notes" 644-690. The Instagram
   webview's usable height is 600-700px, so the one button the ad paid for is at or below
   the fold and the give-first button is off screen. TARGET: the primary CTA's bottom edge
   at or above y~470, the sample button fully visible above y~530. Do it by: h1 to
   text-2xl sm:text-4xl (line ~907); hide the sub paragraph on mobile with
   "hidden sm:block" (it restates the h1 - keep the key, do not delete it); the wrapper's
   mt-8 -> mt-5; textarea stays rows=6; move the trust line (the {privacy} sentence) BELOW
   the button row as one text-xs line; delete the small line rendered under the CTA that
   contains the word "demo" (report its key as action "delete" in i18n_changes after
   grepping app/ components/ lib/ to confirm nothing else uses it); turn "Use sample notes"
   into a compact button directly under the primary CTA (same width, btn-ghost, py-2), and
   modify its key's English to "No notes on you? See it work on sample notes". The eyebrow
   stays one clause. Write your recomputed y-stack into the progress note, not into code.

2. BrowserHint placement (sev 3, two critics: the current placement is a trap). Today it
   renders at app/try/page.tsx ~1119 inside the result block, gated hasPack && !accountId &&
   !sampleShown - i.e. exactly once there is a pack to lose - and obeying it (open in Safari)
   destroys the localStorage stash. Invert it: render <BrowserHint /> only while
   !hasPack && !accountId, at the very BOTTOM of the page below the micro-footer, so it can
   never compete with the fold and never appears once a pack exists. Keep the component's
   copy. Replace the existing comment block above it with one that states the new
   constraint (why it must precede the pack, not follow it).

3. BrowserHint URL display (sev 3): components/BrowserHint.tsx line ~97 renders the full
   window.location.href - 250-350 characters of utm/fbclid - as raw text above the copy
   button, directly above the /try signup panel. Keep COPYING the full href (decided in
   Round 1: the tags are the site's own strings) but DISPLAY origin + pathname, plus a
   trailing "…" when a query string was dropped. tests/webview.test.ts pins
   setHref(window.location.href) - keep that line intact and run that test file after.
   Modify growth.webview.how (grep its current English in en.ts first) so one clause says
   the copied link keeps your language and the page you are on.

4. Micro-footer: add a "Your privacy choices" link next to Privacy · Terms pointing at
   /privacy#choices (another fixer is building that anchor and the page it links to; a plain
   <a href> is correct). New key common.privacyChoices = "Your privacy choices". A second
   fixer is adding the identical key for the landing footer - use exactly that name and text
   so the i18n agent merges them.

Checks: npx tsc --noEmit clean for your files; npx tsx --test tests/webview.test.ts,
tests/funnel-wiring.test.ts, tests/try-message-match.test.ts green; npx eslint
app/try/page.tsx components/BrowserHint.tsx prints nothing.`

const A2 = `
YOUR KEY: A-try. STAGE 2 of 2. Note file: ${SCRATCH}/progress-A-try.md (append, do not
overwrite; stage 1's lines are yours too).
Stage 1 just changed the fold, the hint placement, the hint's URL display and the footer on
app/try/page.tsx - run "git diff -- app/try/page.tsx | head -200" before you start so you
are editing the current text, not the text in this brief.
YOUR FILES (exclusive): app/try/page.tsx only.

1. Sample panel dead end (sev 4, two critics). The visitor who pressed "Use sample notes"
   has no notes on them; the panel that follows renders exactly one control, "Paste my own
   notes", which empties the box - so the ad's cheapest visitor is offered nothing. Give
   that panel a primary account CTA that finishes the thought honestly: modify the panel's
   heading key to "Now do it with yours"; keep its body; add a primary button
   "Create a free account" linking to signupPath("/upload") (NOT /claim - nothing is
   stashed for a sample); one line under it, new key: "Paste your notes whenever you have
   them — free plan, no card."; keep "Paste my own notes" as a secondary ghost button.
   Fire no lead event and no pixel event here; demo_sample stays exactly as it is.

2. Two adjacent CTAs with byte-identical hrefs (sev 3). For a stranger holding a REAL pack
   the panel renders "Save my pack & keep studying" AND "Build another pack — free account",
   both -> signupPath("/claim"), and the second label describes something the flow does not
   do. Delete the second button in that branch; replace it with plain text under the
   primary: "Free account. No card. About 20 seconds." (new key). Report
   growth.try.againSignup as action "delete" if nothing else uses it (grep first).

3. Card count asserted, never checked (sev 3, three critics). "Save my 6 cards" is
   hard-coded while a dropped stream can deliver fewer. Keep the PRE-demo offer strings
   ("6 real flashcards", "Get my 6 flashcards") exactly as they are - that is the offer.
   Change the POST-demo save panel's heading and any sibling that repeats the number to use
   {count} = cards.length (modify the key's English to "Save my {count} cards"). /auth's
   "Your 6 cards are ready" is another fixer's file - do not touch it.

4. The returning ad-clicker is invisible to themselves (sev 3, two critics). restore() puts
   the stashed cards back below the fold with no notice and no scroll, so the first screen
   is an empty textarea and a disabled button while their pack sits off-screen. In
   restore(), when cards were restored and no run is in flight: (a) set a status strip above
   the textarea from the existing growth.pending.heading / growth.pending.cta keys - grep
   their English first and, if it does not fit, report a "modify"; it must say the cards
   from last time are still here and point at the panel below; (b) scroll the result into
   view on the next frame, the way runSample does (reuse revealResult()). Separately, after
   a refusal that reveals an older stashed pack, put a one-line notice above those cards -
   new key, "Here's the pack you built earlier — it's still yours to save." - so the panel
   is not silent about where the cards came from.

5. The sample button silently overwrites a paste: at line ~1040 it setNotes(SAMPLE) with no
   guard. Hide the sample button entirely once notes.trim().length > 0 - it exists for
   people with nothing to paste, and it can never be allowed to wipe a paste.

6. Oversized paste (413): the branch shows file-upload copy and never clears when the
   visitor trims the text. Show a paste-specific message (new key; state the limit using the
   character cap the client already imports - grep for TRY_MAX_CHARS or the equivalent, and
   pass it as a placeholder rather than typing a number) and clear the message as soon as
   the text is back under the cap.

Checks: npx tsc --noEmit clean for your files; npx tsx --test tests/try-message-match.test.ts
tests/funnel-wiring.test.ts tests/demo-reachable.test.ts tests/funnel-demo-language.test.ts
(one at a time) green; eslint on your file prints nothing.`

// ── B: tracking + performance in the shell ─────────────────────────────────

const B = `
YOUR KEY: B-shell-tracking. Note file: ${SCRATCH}/progress-B.md
YOUR FILES (exclusive): app/loading-wrapper.tsx, app/signed-in-home.tsx,
tests/funnel-wiring.test.ts, lib/capi.ts, lib/attribution.ts, tests/attribution.test.ts,
tests/checkout.test.ts. Nothing on this list has been touched yet this round.

1. The auth SDK loads on every page (sev 4, performance). app/loading-wrapper.tsx line ~324
   calls loadSupabase().then(...) in the root shell unconditionally, so every anonymous ad
   visitor downloads and parses the 58 KB gzipped auth chunk to be told they have no
   session. Read lib/auth-hint.ts (it is short): authHint() answers "in"/"out" from
   localStorage with zero network and is already interpolated into the head script by
   app/layout.tsx. When the hint says "out" AND the URL carries no code= param and no
   recovery/access_token hash, skip loadSupabase() entirely and settle the shell as
   signed-out (loggedIn=false and the plan value the signed-out branch sets today). Keep the
   SDK load for "in". Whatever re-checks after a sign-in in another tab (subscribeAuthHint
   or equivalent) must still flip the shell. app/try/page.tsx already has this exact gate -
   read its version (grep authHint) and mirror it. 15+ tests pin this file by path: run
   tests/public-exits.test.ts, tests/funnel-wiring.test.ts, tests/home-flash-guard.test.ts,
   tests/bottom-nav-reserve.test.ts and anything else "grep -ln loading-wrapper tests/"
   turns up, one at a time.

2. app/signed-in-home.tsx offers a price five times (three locked toolkit cards at ~727 and
   two free-plan banner CTAs at ~747 and ~752, all CheckoutLink) and fires upgrade_shown
   zero times, so every one of those impressions is invisible in the funnel. Add
   useFunnelOnce("upgrade_shown", <the exact condition under which those CTAs render - read
   the file, it is plan === "free" && a settled logged-in state, not mount>, { userId,
   email: userEmail }). components/UpgradeNudge.tsx is the precedent, and
   tests/funnel-wiring.test.ts ~188-196 pins why it must be the render condition and not the
   mount: mirror both.

3. Those same five buttons are the only price-less upgrade CTAs in the app
   (home.upgradeTo "Upgrade to {badge}", home.upgradePro, home.upgradeMax), while
   lib/i18n/dictionaries/en.ts:42-46 states the principle that every upgrade button carries
   its price (common.upgradePro "Upgrade to Pro — $7.99/mo", common.upgradeMax). Switch the
   call sites to common.upgradePro / common.upgradeMax by plan - read a neighbouring usage
   for the guard shape the repo uses; do not invent a ternary on a plan-name string that the
   lint or the pricing tests forbid. Report home.upgradeTo / home.upgradePro /
   home.upgradeMax as "delete" only after grepping app/ components/ for other users.

4. tests/funnel-wiring.test.ts, the test "every surface that offers a price reports having
   offered it", iterates a HARDCODED list of three components - which is why item 2's defect
   survived a green suite. Replace the list with a scan: every file under app/ and
   components/ whose source renders <CheckoutLink must fire upgrade_shown (check whether
   app/upgrade/page.tsx counts its offer another way and exclude it explicitly, with a
   comment saying why). Keep the file's helper style (src, withoutComments, fired). Two
   other fixers are concurrently adding upgrade_shown to app/upload/page.tsx and to
   components/UpgradeWall/Nudge/Prompt/LastFreePack call sites; if your scan fails on a file
   you do not own, put the exact one-line edit it needs in "skipped" for the gatekeeper and
   leave the scan strict. Never weaken the assertion to make it pass.

5. lib/capi.ts synthesizeFbc(fbclid, nowMs) builds _fbc as fb.1.<nowMs>.<fbclid>, and its
   callers pass Date.now() even though lib/attribution.ts stored the true click timestamp at
   first touch. Meta reads that second field as the click time, and a wrong one costs match
   quality on every attributed conversion. Read lib/attribution.ts (grep for the stored
   first-touch record), thread the stored click-time ms through to synthesizeFbc, and fall
   back to Date.now() only when no timestamp was stored. Pin the new behaviour in
   tests/attribution.test.ts (and tests/capi*.test.ts if one pins synthesizeFbc).

6. The one revenue-bearing checkout param added last round is untested. In
   tests/checkout.test.ts pin: checkoutUrl(...) carries checkout[discount_code]=<the value
   of DISCOUNT_CODE> when the code is non-empty; DISCOUNT_PERCENT is 0 whenever DISCOUNT_CODE
   is ""; both are exported from lib/checkout.ts. Read lib/checkout.ts lines 100-150 first
   and pin what the code actually does, not what you wish it did.

Checks: npx tsc --noEmit clean for your files; every test file you touched or that pins your
files green, one at a time; eslint on your files prints nothing.`

// ── C: signup → claim → onboarding → first pack ────────────────────────────

const C1 = `
YOUR KEY: C-signup-flow. STAGE 1 of 2 (instrumentation + the carry-over).
Note file: ${SCRATCH}/progress-C-signup.md
YOUR FILES (exclusive): app/auth/page.tsx, app/claim/page.tsx, app/upload/page.tsx,
lib/pending-pack.ts, lib/first-pack.ts, and the tests that pin those (grep -ln for the paths
in tests/: tests/pending-pack.test.ts, tests/claim-empty-handed.test.ts,
tests/pack-carried.test.ts, tests/first-pack.test.ts, tests/signup-last-mile.test.ts and
whatever else turns up). app/onboarding/page.tsx is yours to EDIT for item 1's latch only.
Read lib/funnel.ts lines 30-75 first: the event taxonomy already carries "signup_submitted"
(first-party only, never relayed to Meta) - it was added for you last round.

1. The whole signup hop is uninstrumented (sev 4). /auth fires no funnel event at all, and
   complete_registration only fires after the onboarding username save - so a visitor who
   signs up and stalls before naming themselves is a registration Meta never hears about,
   on a campaign that optimizes on the events it does hear. Three edits:
   (a) app/auth/page.tsx: useFunnelOnce("page_view", true, { locale }) - mirror the import
       and call shape in app/try/page.tsx.
   (b) app/auth/page.tsx: track("signup_submitted", { locale }) in the signUp SUCCESS branch
       (where signUpData.user exists), before the email-confirmation message renders.
   (c) app/claim/page.tsx: fire complete_registration once the claim succeeds for an account
       whose profile did not exist before this session, behind a lifetime per-account latch
       (the scopedKey pattern lib/first-pack.ts already uses), and make the existing
       onboarding call check the SAME latch so the event can never fire twice for one
       account. tests/funnel-wiring.test.ts pins complete_registration - read those pins;
       fixer B owns that file, so if a pin needs changing put the exact edit in "skipped".

2. Back from the just-claimed pack lands on a lie (sev 3). /claim and /onboarding both
   router.replace, so Back from /pack/<id> lands on /auth, which for a signed-in reader ends
   at /upload?carry=lost - a banner saying the pack didn't survive signup, shown to someone
   whose pack survived and is one tap away. Have /claim remember what it saved: on the
   successful insert write a per-account mark (scopedKey, like FIRST_PACK_KEY in
   lib/first-pack.ts) holding the new pack id; in the \`if (!pending)\` branch check that
   mark FIRST and land(userId, "/pack/<id>") on a hit. carry=lost then only reaches someone
   whose carry genuinely vanished.

3. An existing account that signs in to claim is told a falsehood (sev 3).
   lib/pending-pack.ts readPendingPack refuses a stash older than the account
   (CLOCK_GRACE_MS) - correct on a shared machine - but the visitor is then told the browser
   lost it, while the cards are still sitting in localStorage. Make the refusal REASON
   available (a sibling reader, or a discriminated return - keep the existing signature
   working for its other callers or update them all). Have /claim send ?carry=notyours for
   the age case. In app/upload/page.tsx render honest copy for that case - new keys, heading
   "That pack was built before you signed in" and body "It was made in this browser before
   this account existed, so it wasn't attached. You can copy its cards below and paste them
   here." - plus a "Copy the cards" button that copies the still-stashed flashcards as plain
   text (one "question / answer" per line) via the repo's existing clipboard helper (grep
   components/ for copyText). Keep the carry=lost copy for the genuine-loss case.

Checks: npx tsc --noEmit clean for your files; every test that pins your files green, one at
a time; eslint on your files prints nothing.`

const C2 = `
YOUR KEY: C-signup-flow. STAGE 2 of 2 (the copy and the upsell).
Note file: ${SCRATCH}/progress-C-signup.md (append; stage 1's lines are yours too).
Stage 1 just edited app/auth/page.tsx, app/claim/page.tsx, app/upload/page.tsx and
lib/pending-pack.ts - run "git diff -- app/auth/page.tsx app/upload/page.tsx | head -150"
before you start so you edit the current text.
YOUR FILES (exclusive): app/auth/page.tsx, app/upload/page.tsx, app/onboarding/page.tsx and
the tests that pin them.

1. /auth tells a visitor holding a stashed pack to open the page in another browser (sev 3).
   <BrowserHint /> at app/auth/page.tsx ~413 is hidden only when redirect === "/claim", but
   /try also links to signupPath("/upload") with a live stash (the PDF nudge), and obeying
   the hint in that state destroys the pack. Hide the hint whenever THIS browser holds a
   stash: read the raw stash in an effect (the reader in lib/pending-pack.ts that returns
   the stored object without the clock rule) and render <BrowserHint /> only when
   !midClaim && !holdsStash. Separately, app/try/page.tsx's PDF nudge should carry
   redirect=/claim - that file belongs to fixer A; put the exact edit in "skipped".

2. auth.claimSubtitle hard-codes "Your 6 cards are ready" and is the only signup variant
   without "no card needed" (sev 3 + sev 2, four critics). Modify it to
   "Your {count} cards are ready — create a free account to keep them. No card needed."
   and pass count = the stashed pack's flashcards.length, falling back to 6 only when the
   stash is unreadable. Check how the repo registers client-side placeholders (grep
   tests/i18n-vars.test.ts and tests/i18n-format.test.ts) and register it if it must be.

3. /auth for intent=signup renders a full-width "Login" button directly under "Sign up" for
   a visitor who has never had an account - two equal-weight buttons where one is wrong for
   ~everyone the ad sends. Demote it to a text link below the form,
   "Already have an account? Log in" (grep en.ts for an existing key that already says this;
   add auth.haveAccount only if none does), and keep the full button for intent=login. Do
   not touch the Google button logic - it is the one thing that has not been tested on a
   real phone.

4. The /upload success screen never sells the one true upgrade (sev 3). It is the
   highest-intent moment a new user has all session - their pack just appeared - and it says
   nothing about what Pro would have made from the same notes. On the success branch, when
   plan === "free", add one line under the counts: "Pro would have made {proCards} cards
   from these notes." with proCards read from lib/plan.ts (grep for the per-plan
   cards-per-pack constant; never a literal), plus <CheckoutLink plan="pro" userId email>
   using common.upgradePro, plus useFunnelOnce("upgrade_shown", <that same condition>,
   { userId, email }). Read tests/pricing-truth.test.ts's rules on numbers in copy first -
   fixer B is making tests/funnel-wiring.test.ts scan for exactly this event, so the
   upgrade_shown call is not optional.

5. app/onboarding/page.tsx freeNameFor runs up to three SEQUENTIAL isUsernameTaken round
   trips after two other awaits, and gives up on any checkError, so the last screen before
   the dashboard often stalls with an empty box. If one \`in\` query can test all three
   candidates at once, do that, and prefill even when the check errors (a taken name is
   caught on save anyway). If the query shape makes that risky, skip the item and say why -
   do not half-change it.

Checks: npx tsc --noEmit clean for your files; every test that pins your files green, one at
a time; eslint on your files prints nothing.`

// ── E-consent: two sequential stages ───────────────────────────────────────

const EC1 = `
YOUR KEY: E-consent. STAGE 1 of 2 (plumbing). Note file: ${SCRATCH}/progress-E-consent.md
YOUR FILES (exclusive): a NEW proxy.ts at the repo root, lib/pixel-boot.ts, lib/funnel.ts
(the track/logEvent side only - the FunnelEvent union is finished, do not touch it),
app/api/events/route.ts, lib/capi.ts is NOT yours (fixer B owns it - report any edit it
needs in "skipped"), and the tests that pin your files (tests/pixel-boot.test.ts,
tests/pixel-disclosure.test.ts, tests/funnel-pixel-crawler.test.ts, tests/funnel-log.test.ts
and whatever "grep -ln pixel-boot tests/" adds).
Stage 2 (you, next) builds the UI. Read app/layout.tsx lines 180-240 and lib/pixel-boot.ts
in 150-line ranges before designing.

THE DEFECT (sev 3, trust-legal, and it is also a legal exposure): the Meta pixel and
_fbp/_fbc fire on every page with no consent, region or preference check, while the privacy
policy grants EU consent as the only lawful basis, grants a US opt-out right, and claims not
to honour any signal. Design - ONE consent state, readable pre-hydration and client-side:
  - "granted" (the default outside the EEA/UK), "denied" (a stored opt-out, or Global
    Privacy Control with no explicit stored grant), "pending" (an EEA/UK visitor with no
    stored choice; treated as denied until answered).
  - Stored choice: cookie stydra_consent=granted|denied (365 days, SameSite=Lax, path=/,
    NOT httpOnly - the pre-hydration script must read it), mirrored in localStorage.
  - Region: proxy.ts sets stydra_region=eu (1 day, SameSite=Lax, not httpOnly) when the
    request's x-vercel-ip-country header is in the EEA (the 27 EU states plus IS, LI, NO) or
    GB. Support a dev override: ?region=eu sets the same cookie so the strip can be tested
    locally. Matcher: page routes only - exclude /_next/*, /api/*, anything with a file
    extension, favicon, robots, sitemap. READ
    node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md FIRST:
    this Next.js (16.x) names the file proxy.ts and exports a function called proxy; the old
    middleware convention is deprecated. THE PROXY MUST NOT MAKE ANY STATIC PAGE DYNAMIC -
    the build gate is 75/75 static pages and a wrong matcher is the first suspect if it drops.
  - When the state is not "granted": preHydrationPixelScript() does not load fbevents.js and
    does not init the pixel; track() in lib/pixel-boot.ts returns early; the first-party
    logger in lib/funnel.ts does not POST (an unconsented EEA visitor gets no analytics
    either - the simplest defensible rule, and the same for opt-out and GPC);
    app/api/events/route.ts trusts nothing the client says about consent - it relays to CAPI
    only the rows that arrived, which under this rule are only consented ones.
  - Export from lib/pixel-boot.ts: readConsent(): "granted"|"denied"|"pending",
    setConsent(choice), and bootPixel() which loads + inits the pixel and fires the PageView
    that was skipped - stage 2's Accept button calls it. The inline head script must stay
    self-contained; it runs before any bundle.
  - The crawler gating already in lib/pixel-boot.ts stays exactly as it is.

Tests to extend (never weaken an existing assertion): (a) the head script contains the
cookie and GPC checks and does not init when denied or pending; (b) proxy.ts's matcher
excludes /_next and /api, and its country list includes DE, FR and GB and excludes US, IN
and KR; (c) track() short-circuits on denied; (d) the funnel logger does not POST on denied.
Every existing pixel and funnel test stays green.

Checks: npx tsc --noEmit clean for your files; every test file you touched green, one at a
time; eslint on your files prints nothing. i18n_changes: [] in this stage.`

const EC2 = `
YOUR KEY: E-consent. STAGE 2 of 2 (UI). Note file: ${SCRATCH}/progress-E-consent.md (append).
Stage 1 built readConsent/setConsent/bootPixel in lib/pixel-boot.ts and a root proxy.ts -
run "git diff -- lib/pixel-boot.ts | head -150" and "cat proxy.ts | head -80" and read your
progress note before you start.
YOUR FILES (exclusive): NEW components/ConsentStrip.tsx, NEW components/PrivacyChoices.tsx,
app/layout.tsx, app/landing-page.tsx (the footer link only), tests/public-exits.test.ts,
tests/pixel-boot.test.ts.

1. components/ConsentStrip.tsx ("use client"): renders null unless readConsent() ===
   "pending" (the EEA/UK cookie is set and no choice is stored). Then a single-line bottom
   strip, mobile-first and safe at 375px: text "We use a Meta pixel to measure our ads.
   Nothing else is tracked." plus two EQUALLY prominent buttons, "Accept" and "Decline",
   plus a "Privacy" link to /privacy#choices. Accept -> setConsent("granted") + bootPixel();
   Decline -> setConsent("denied"); both hide the strip. Keys in a new consent.* namespace,
   all reported in i18n_changes. It must not overlap the fixed bottom nav a signed-in user
   has (grep app/loading-wrapper.tsx for the nav's height/class) and must not push content
   on /try - position: fixed. A declining visitor must never be asked again.

2. components/PrivacyChoices.tsx ("use client", named export PrivacyChoices, no props):
   one sentence for the current state ("Ad measurement is on for this browser." / "…is off
   for this browser." / "…is waiting for your choice.") and one button that flips it
   (Opt out / Allow). app/privacy/page.tsx renders it - that is another fixer's file, in a
   later launch. Do NOT edit app/privacy/page.tsx. Keys under consent.*.

3. app/layout.tsx: render <ConsentStrip /> once, inside the body after the app shell (a
   client component inside a server layout is fine). Do not touch the theme or auth head
   scripts beyond what stage 1 changed.

4. app/landing-page.tsx: add a "Your privacy choices" footer link to /privacy#choices next
   to the existing Privacy/Terms links, key common.privacyChoices ("Your privacy choices").
   Fixer A is adding the identical key for /try's micro-footer - use exactly that name and
   text. tests/public-exits.test.ts may pin the set of outbound links on public pages: run
   it and, if it fails, extend its allowlist honestly rather than loosening the rule.

5. Extend tests/pixel-boot.test.ts: the strip renders null unless the state is pending, and
   Accept calls bootPixel.

Checks: npx tsc --noEmit clean for your files; every test file you touched green, one at a
time; eslint on your files prints nothing. In notes, state exactly how the owner verifies
the strip on the deployed site (open /try?region=eu; Vercel supplies x-vercel-ip-country in
production) and confirm the static page count implication of the proxy matcher.`

// ── run launch 1: four concurrent fixers, three of them two-stage ──────────

phase('Fix')

const fixers = [
  { key: 'A-try', stages: [A1, A2], stageLabels: ['1-fold-hint', '2-flows'] },
  { key: 'B-shell-tracking', prompt: B },
  { key: 'C-signup-flow', stages: [C1, C2], stageLabels: ['1-events-carry', '2-copy-upsell'] },
  { key: 'E-consent', stages: [EC1, EC2], stageLabels: ['1-plumbing', '2-ui'] },
]

function mergeStages(key, parts) {
  const live = parts.filter(Boolean)
  if (!live.length) return null
  return {
    key,
    done: live.flatMap((p) => p.done),
    skipped: live.flatMap((p) => p.skipped),
    i18n_changes: live.flatMap((p) => p.i18n_changes || []),
    new_error_codes: live.flatMap((p) => p.new_error_codes || []),
    notes: live.map((p, i) => 'stage ' + (i + 1) + ': ' + p.notes).join('\n'),
    stages_completed: live.length,
  }
}

function runFixer(f) {
  if (f.stages) {
    return agent(CONTEXT + f.stages[0], { label: 'fix:' + f.key + ':' + f.stageLabels[0], phase: 'Fix', schema: FIXER_SCHEMA })
      .then((r1) => agent(CONTEXT + f.stages[1] + (r1 ? '\n\nStage-1 report, for context only - do not redo any of it: ' + JSON.stringify({ done: r1.done, skipped: r1.skipped }) : '\n\nStage 1 died before reporting. Read the progress note and the git diff to find out what landed.'), { label: 'fix:' + f.key + ':' + f.stageLabels[1], phase: 'Fix', schema: FIXER_SCHEMA })
        .then((r2) => mergeStages(f.key, [r1, r2])))
  }
  return agent(CONTEXT + f.prompt, { label: 'fix:' + f.key, phase: 'Fix', schema: FIXER_SCHEMA })
    .then((r) => (r ? { key: f.key, ...r } : null))
}

const results = await parallel(fixers.map((f) => () => runFixer(f)))
const ok = results.filter(Boolean)
const allI18n = ok.flatMap((r) => (r.i18n_changes || []).map((c) => ({ ...c, from: r.key })))
const allCodes = ok.flatMap((r) => r.new_error_codes || [])
const allSkipped = ok.flatMap((r) => (r.skipped || []).map((s) => r.key + ': ' + s))
log('Launch-1 fix wave done: ' + ok.length + '/' + fixers.length + ' fixers, ' + allI18n.length + ' i18n key changes, ' + allCodes.length + ' new error codes, ' + allSkipped.length + ' skipped/cross-file items')

// ── Translate: apply launch-1 keys so the gates mean something ─────────────

phase('Translate')

const i18nApply = await agent(`
You are the i18n applier on Stydra. The repo is the git worktree at ${W} - work ONLY there,
never in /Users/brandon/memora. Read AGENTS.md first (86 lines). Note file:
${SCRATCH}/progress-i18n-1.md - append "key <name>: done in all 10" after each key you
finish, so a killed copy of you can resume instead of restarting.

YOUR FILES: everything under lib/i18n/dictionaries/ (all ten locale files), and - only if a
new server error code requires it - the SENT_VARS table in tests/i18n.test.ts.

THE CONTRACT (AGENTS.md): lib/i18n/dictionaries/en.ts is the source of truth
(Dictionary = typeof en); every key must exist in all ten locales in LOCALES
(lib/i18n/config.ts); placeholders must match across locales byte-identically. t() accepts
any string, so a key used in code but missing from en.ts is NOT a type error - it is caught
by npx tsx --test tests/i18n.test.ts ("every t() key resolves"). Use that test as your
checklist, plus this grep over the uncommitted diff:
  git diff -- app components lib | grep -o 't("[^"]*")' | sort -u
and check each key against en.ts. Delete only the keys listed below as "delete", and only
after grepping app/ components/ lib/ to confirm nothing uses them.

TOKEN ECONOMY: the locale files are large. grep -n the namespace, then sed -n 'A,Bp' a
window of at most 200 lines. Never cat a dictionary.

Translations must be real translations, natural in each language, matching each file's
existing tone, formality and product-term conventions (read the neighbouring keys in that
file before writing). Keep placeholder tokens ({likeThis}) byte-identical in every locale.
NEVER write the word "trial" or its equivalent in any language - there is no free trial.
No dark patterns; no promise that is not literally true of the product today.
STYLE: the English dictionary uses a spaced em dash (" — ") where fixers typed " - " -
normalize new English to that. Keep each locale's own punctuation conventions.

New server error codes needing keys and SENT_VARS entries: ${JSON.stringify(allCodes)}

KEY CHANGES from the four launch-1 fixers ("from" says who asked):
${JSON.stringify(allI18n, null, 2)}

Two fixers were told to use the identical key common.privacyChoices - merge them into one
entry. For any other collision, take the clearer, more specific text and say which you
merged. If the code uses a key no entry describes, infer the English from the surrounding
code and neighbouring keys, add it in all ten locales, and flag it as "inferred" in your
report.

When finished: npx tsc --noEmit must be 0 errors and npx tsx --test tests/i18n.test.ts must
pass. Also run npx tsx --test tests/untranslated.test.ts and tests/dictionary-keys.test.ts
and tests/i18n-vars.test.ts. Do not run the full build or the full suite. Do not commit,
stage or stash. Return a compact report: keys added / modified / deleted, inferred keys,
collisions merged, locales touched, the status of each test you ran, anything unresolved.`,
  { label: 'i18n:apply-launch-1', phase: 'Translate' })

return {
  fixers: ok.map((r) => ({ key: r.key, done: r.done, skipped: r.skipped, notes: r.notes, stages_completed: r.stages_completed })),
  failed_fixers: fixers.filter((f) => !ok.find((r) => r.key === f.key)).map((f) => f.key),
  i18n_changes: allI18n,
  new_error_codes: allCodes,
  cross_file_edits: allSkipped,
  i18n_apply: i18nApply,
}
