export const meta = {
  name: 'boss-loop-round-3-fixes',
  description: 'Round-3 funnel fixes in the worktree from the 36 verified Round-2 findings: 7 lean fixers with disjoint file ownership (two run as sequential stages), then i18n across 10 locales in two passes, then the 4 repo gates',
  phases: [
    { title: 'Fix', detail: '7 fixers, disjoint files; /try and consent run as two sequential stages each' },
    { title: 'Translate', detail: 'apply fixer key changes across 10 locales, then a copy-polish pass' },
    { title: 'Verify', detail: 'tsc, build, eslint, tests; fix fallout; update PRE-FLIGHT.md' },
  ],
}

const FIXER_SCHEMA = {
  type: 'object',
  required: ['done', 'skipped', 'i18n_changes', 'new_error_codes', 'notes'],
  properties: {
    done: { type: 'array', items: { type: 'string' } },
    skipped: { type: 'array', items: { type: 'string' }, description: 'task + reason' },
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
    new_error_codes: { type: 'array', items: { type: 'string' }, description: 'server error codes added that need CODE_KEYS + SENT_VARS + i18n keys' },
    notes: { type: 'string', description: 'risks, owner-action items (env vars, dashboard settings), anything the boss must know' },
  },
}

const GATE_SCHEMA = {
  type: 'object',
  required: ['tsc', 'build', 'eslint', 'tests', 'fixes_applied', 'diffstat', 'preflight_written', 'notes'],
  properties: {
    tsc: { type: 'string' }, build: { type: 'string' }, eslint: { type: 'string' }, tests: { type: 'string' },
    fixes_applied: { type: 'array', items: { type: 'string' } },
    diffstat: { type: 'string' },
    preflight_written: { type: 'boolean' },
    notes: { type: 'string' },
  },
}

const W = '/Users/brandon/memora/.claude/worktrees/funnel-boss-loop'
const SCRATCH = '/private/tmp/claude-501/-Users-brandon-memora/896f44a4-8801-4c0f-b72b-817cbd1dea86/scratchpad'

const CONTEXT = `
You are a FIXER on Stydra, an AI study app at stydra.xyz. This is ROUND 3 of a boss loop:
two rounds of fixes have landed (uncommitted) and a panel of twelve adversarial critics
verified 36 remaining defects. Your brief below is your share of them. The critics get
harsher every round, so do each item completely and honestly - a half fix comes back.

The owner is about to spend $100 on Meta/Instagram ads. Funnel: IG ad (vertical video,
~100% mobile, opens in the Instagram in-app webview, usable viewport ~375x600-700)
-> stydra.xyz/try?lang=en&utm_source=meta... -> anonymous demo (paste notes -> 6
flashcards streamed, no signup) -> signup panel -> /auth -> /claim (saves the stashed pack)
-> /onboarding (username) -> /dashboard -> /upgrade (Lemon Squeezy; Pro $7.99/mo, Max
$24.99/mo; LAUNCH30 = 30% off the first payment, applied automatically by lib/checkout.ts,
which now exports DISCOUNT_CODE and DISCOUNT_PERCENT). The campaign optimizes on the "lead"
event (= completed anonymous demo). There is NO free trial - never write the word "trial".
~100 users, zero paying. Goal of the whole exercise: a paying user for every visit.

WORKING TREE: the repo is checked out as a git worktree at ${W} and that is the ONLY
directory you may read, edit, or run commands in. The original checkout at
/Users/brandon/memora belongs to another live session - never touch it, never cd into it.
Your scratch directory for notes is ${SCRATCH}.

TOKEN ECONOMY (previous waves died from context bloat - this is not optional): read files
in ranges (Read with offset/limit, or sed -n A,Bp), never more than 250 lines in one go;
grep for the symbol first and read around it; never re-read a file you already have; keep
every tool output short (head/tail/wc); do not explore beyond your own files plus the files
named in your brief. Finish the brief, then stop.

PROGRESS TRAIL: after completing each numbered item append one line to
${SCRATCH}/progress-r3-<YOUR KEY>.md ("item N done: <what>"). Before starting, if that
file already exists, or if git diff HEAD -- <your files> shows edits you do not recognise
from the brief's description of the current state, a previous attempt of YOU was killed
mid-task: read the trail, keep what is good, and continue - do not redo finished items.
(The tree already carries two rounds of uncommitted funnel work in many files; that is
expected and is not a sign of a killed attempt.)

HARD RULES:
1. FILE OWNERSHIP IS ABSOLUTE. You may only EDIT the files listed as yours. Other fixers
   are editing other files in the SAME working tree right now. You may READ anything.
   If an item needs an edit in a file you do not own, do your side, and put the exact
   needed edit in "skipped" (file, line, what) - the gatekeeper applies it.
2. NEVER edit anything under lib/i18n/dictionaries/. When your change needs a new or
   reworded UI string, write the code as t("your.new.key") (or keep the existing key) and
   report the key in i18n_changes with the exact final English text. A later agent applies
   all dictionary changes across the 10 locales. NOTE: t() accepts any string, so a missing
   key is NOT a type error - tests/i18n.test.ts catches it later. That is why your
   i18n_changes list must be COMPLETE: every t("...") key your diff introduces must appear
   in it, with its exact English, and every key your diff stops using must appear with
   action "delete". Before returning, grep your diff for t(" keys and check each against
   lib/i18n/dictionaries/en.ts.
3. Do NOT run "npm run build" or "npm test" - other agents share the tree; the boss runs
   gates after the dictionaries land. You MAY run npx tsc --noEmit (it must stay clean of
   errors in YOUR files; an error in another fixer's file mid-edit is not yours to fix) and
   single test files via npx tsx --test tests/<f>.
4. Do NOT git commit, push, stage, or stash anything.
5. NO dark patterns. No fake urgency, fake scarcity, fake testimonials, invented social
   proof, no countdowns. Every claim you write must be literally true of this product today.
   Numbers (card counts, prices, quotas) come from lib/plan.ts / lib/checkout.ts, never typed
   from memory. tests/pricing-truth.test.ts and tests/price-truth.test.ts scan copy for
   numbers - read their rules before writing a number into a string.
6. Match the repo's style: comments in this codebase are narrative and explain constraints,
   not restate code. Read neighboring code before writing. Read AGENTS.md first (short).
7. Server error contract: routes answer { error, code, vars }; a NEW code must be added to
   CODE_KEYS in lib/api-response.ts and reported in new_error_codes.
8. If a sub-task turns out to be riskier or bigger than described, do the safe subset and
   put the rest in "skipped" with the reason. A working funnel beats a clever diff.
Return ONLY the structured output. Your final text is data for the boss, not prose.
`

// ── A: the ad landing page, two sequential stages on the same file ──────────

const A1 = `
YOUR KEY: A-try. STAGE 1 of 2.
YOUR FILES (exclusive): app/try/page.tsx, components/BrowserHint.tsx. (lib/auth-hint.ts,
lib/supabase-lazy.ts, lib/pending-pack.ts are read-only for you.) Stage 2, later, will do
the sample flow / duplicate CTA / card-count items on this same file - do not start those.

/try at 375px, measured by the critics with the current classes: nav 62px, eyebrow to
y=106, h1 (3 lines of text-3xl) to 214, sub to 249, textarea (rows=6) 309-491, trust line
505-544, primary CTA 560-604, "Use sample notes" 644-690, result block ~720+. In an
Instagram webview (usable 600-700px) that puts the one button the ad paid for at or below
the fold and the give-first button off screen; and after a press, NOTHING changes above the
fold for the whole 6-15s generation because the real run only scrolls after the stream
ends (line ~614, after reportLead()) while runSample scrolls at ~741 as soon as the title
lands. Items, in priority order:

1. Scroll on the real run (sev 4). Right after setStreaming(true) in the real generate
   path, scroll resultRef into view (requestAnimationFrame + the same scrollBehavior()
   helper runSample uses, block "start"), guarded by a ref so it runs once per run. The
   result block already renders a skeleton on \`streaming\` alone, so the visitor sees the
   skeleton fill with cards instead of a dead screen. Also scroll from the catch path when
   acc.cards.length > 0 (the dropped-stream pack + its signup panel must be on screen) and
   from any refusal/outage branch that sets an error, so a spent stranger who presses the
   button sees the refusal instead of nothing. Keep the existing end-of-stream scroll only
   if it is harmless; remove it if it double-scrolls.

2. Fold at 375px (sev 3, three critics). Target: the primary CTA's bottom edge at or above
   y≈470 and the sample button fully visible above y≈530. Do it by: h1 text-2xl on mobile
   (sm:text-3xl), the sub paragraph hidden on mobile (hidden sm:block - it restates the h1;
   keep the key), wrapper mt-8 -> mt-5, textarea stays rows=6, move the trust line (the
   {privacy} sentence) BELOW the button row as one line at text-xs, delete the small line
   that renders under the CTA (the one containing the word "demo" - report its key as
   "delete" in i18n_changes if nothing else uses it), and turn "Use sample notes" into a
   compact text button directly under the primary CTA (same width, btn-ghost, py-2, short
   label - modify its key to "No notes on you? See it work on sample notes"). Compute the
   resulting stack in a comment in your progress note, not in the code. The eyebrow stays
   as one clause.

3. BrowserHint placement (sev 3, two critics agreed the current placement is a trap): the
   hint now renders inside the result block once a pack exists, right above "Save my
   cards" - and obeying it (open in Safari) loses the localStorage stash. Invert it: render
   <BrowserHint /> only while \`!hasPack && !accountId\` (nothing to lose yet), at the very
   BOTTOM of the page below the micro-footer (it must not compete with the fold), and never
   once a pack exists. Keep the component's copy.

4. BrowserHint URL display (sev 3): components/BrowserHint.tsx renders the full
   window.location.href (250-350 chars of utm/fbclid) as raw text above the copy button.
   Keep COPYING the full href (decided in Round 1: the tags are the site's own strings) but
   DISPLAY the short form: origin + pathname, plus "…" when a query string was dropped.
   Modify growth.webview.how (find its current English) so one clause says the copied link
   keeps the language and page. tests/webview.test.ts pins setHref(window.location.href) -
   keep that line intact; run that test file after.

5. view_content gate: the useFunnelOnce("view_content") on /try fires for signed-in
   visitors and for the owner; gate it on the same !accountId condition the lead event
   uses (page_view stays ungated - it is the denominator). Check tests/funnel-wiring.test.ts
   for how view_content is pinned and keep it green.

6. Auth SDK on an anonymous visit (sev 4, performance): the mount effect calls
   loadSupabase().then(getSession) unconditionally, which downloads the 58 KB gz auth chunk
   for every ad visitor. Read lib/auth-hint.ts: authHint() answers "in"/"out" from
   localStorage keys with zero network. When it says "out" AND the URL carries no code=
   param and no recovery hash, skip loadSupabase() and treat the visitor as signed out
   (accountId null) - then run the same restore()/stash logic that the signed-out branch
   runs today. Keep the lazy load for "in" and for the signup/save handlers.

7. Privacy link under the textarea returns to an empty textarea (mobile): give the trust
   line's privacy link target="_blank" rel="noopener" so the paste survives. Also add a
   "Your privacy choices" link to the micro-footer next to Privacy · Terms, pointing at
   /privacy#choices (another fixer is building that anchor) - new key common.privacyChoices
   = "Your privacy choices".

Checks: npx tsc --noEmit clean for your files; npx tsx --test tests/webview.test.ts,
tests/funnel-wiring.test.ts, tests/try-message-match.test.ts (if present) green;
npx eslint app/try/page.tsx components/BrowserHint.tsx prints nothing.`

const A2 = `
YOUR KEY: A-try. STAGE 2 of 2 (stage 1 already moved the scroll, the fold, the hint and
the auth gate - read git diff HEAD -- app/try/page.tsx in ranges before you start).
YOUR FILES (exclusive): app/try/page.tsx, lib/demo-pack.ts, lib/demo-packs/*.ts,
tests/funnel-demo-language.test.ts (if it pins the demo packs).

1. Sample panel dead end (sev 4): the visitor who pressed "sample notes" has no notes on
   them, and the panel that follows renders one control, "Paste my own notes", which
   empties the box. Give that panel a primary account CTA that finishes the thought
   honestly: heading "Now do it with yours" (modify the panel's heading key), body as is,
   primary button "Create a free account" linking to signupPath("/upload") (NOT /claim -
   nothing is stashed), one line under it "Paste your notes whenever you have them — free
   plan, no card." and keep "Paste my own notes" as the secondary ghost button. No lead
   event, no pixel; demo_sample stays as is.

2. Two adjacent CTAs with byte-identical hrefs (sev 3): for a stranger holding a real pack
   the panel shows "Save my pack & keep studying" AND "Build another pack — free account"
   both -> signupPath("/claim"). Delete the second button in that branch and replace it with
   plain text under the primary: "Free account. No card. About 20 seconds." (new key). Report
   growth.try.againSignup as "delete" if nothing else uses it.

3. Card count is asserted, never checked (sev 3, three critics): "Save my 6 cards" etc. is
   hard-coded while a dropped stream can deliver fewer. Keep the pre-demo offer strings
   ("6 real flashcards", "Get my 6 flashcards") as they are - that is the offer - but make
   the post-demo save panel's heading use {count} = cards.length (modify the key to "Save my
   {count} cards" and any sibling that repeats the number). /auth's "Your 6 cards are ready"
   is another fixer's file.

4. Returning ad-clicker (sev 3, two critics): restore() puts the stashed cards back below
   the fold with no notice and no scroll, so the visitor's first screen is an empty box and
   a disabled button. In restore(), when cards were restored and no run is in flight, set a
   status strip above the textarea using the existing growth.pending.heading / growth.pending.cta
   keys (read their English first; adapt the copy via "modify" if it does not fit: it must
   say the cards from last time are still here and point at the panel below) and scroll the
   result into view on the next frame, as runSample does. Also after a refusal that reveals
   the older stashed pack, set a one-line notice above the cards ("Here's the pack you built
   earlier — it's still yours to save." - new key) so the heading is not silent about where
   the cards came from.

5. Sample button overwrites pasted notes silently: hide the sample button once
   notes.trim().length > 0 (it exists for people with nothing to paste) so it can never wipe
   a paste.

6. Sample cards must be supported by the sample notes (sev 3): with the English sample,
   cards 3 and 6 of lib/demo-packs/en.ts state facts the SAMPLE text on screen does not
   contain (leaves appear green; another). For EACH locale pack in lib/demo-packs/, check
   its first six flashcards against the sample notes that locale actually shows (find where
   SAMPLE comes from - if the sample notes are English-only while the pack is localized,
   say so in notes and fix the mismatch the cheapest honest way, e.g. localized sample
   notes in lib/demo-packs/<locale>.ts next to the pack). Reorder/replace so the six shown
   are all answerable from the notes shown. Do not change the count.

7. lib/demo-pack.ts statically imports the English pack (6.7 KB eager) while the nine
   others are dynamic: make English dynamic too, keeping the same loader shape and any
   test that pins it green.

8. Oversized paste: the 413 branch shows file-upload copy and never clears when the visitor
   trims. Show a paste-specific message (new key, mention the limit via the existing
   TRY_MAX_CHARS import if the client has it) and clear it once the text is under the cap.

Checks: npx tsc --noEmit clean for your files; the try/funnel/demo test files you touched
green one at a time; eslint on your files prints nothing.`

// ── B: tracking + performance in the shell ─────────────────────────────────

const B = `
YOUR KEY: B-shell-tracking.
YOUR FILES (exclusive): app/loading-wrapper.tsx, app/signed-in-home.tsx,
tests/funnel-wiring.test.ts, lib/attribution.ts + its test file, tests/checkout.test.ts.

1. Auth SDK on every page (sev 4, performance): app/loading-wrapper.tsx (~line 324) calls
   loadSupabase().then(getSession) in the root shell on every page, so every anonymous ad
   visitor downloads the 58 KB gz auth chunk to be told they have no session. Read
   lib/auth-hint.ts: authHint() answers "in"/"out" from localStorage keys with zero
   network and is already interpolated into the head script by app/layout.tsx. When the
   hint says "out" AND the URL carries no code= param and no recovery/access_token hash,
   skip loadSupabase() and settle the shell as signed-out (loggedIn=false, plan as the
   signed-out branch sets it today). Keep the SDK load for "in". Keep subscribeAuthHint
   (or whatever re-checks after a sign-in in another tab) working: a later sign-in must
   still flip the shell. 15+ tests pin this file by path - run tests/*wrapper*,
   tests/*shell*, tests/public-exits.test.ts, tests/funnel-wiring.test.ts after.

2. app/signed-in-home.tsx offers a price five times (three locked toolkit cards + two
   free-plan banner CTAs via CheckoutLink) and fires upgrade_shown zero times. Add
   useFunnelOnce("upgrade_shown", <the exact condition under which those CTAs render:
   plan === "free" && loggedIn === true, or whatever the file uses>, { userId, email:
   userEmail }) - gated on the RENDER condition, not mount (see the UpgradeNudge precedent
   pinned at tests/funnel-wiring.test.ts ~188-196). Read how useFunnelOnce is imported in
   components/UpgradeNudge.tsx and mirror it.

3. Those same buttons are the only price-less upgrade CTAs in the app (home.upgradeTo
   "Upgrade to {badge}", home.upgradePro, home.upgradeMax) while en.ts:42-46 states the
   principle that every upgrade button carries its price (common.upgradePro "Upgrade to
   Pro — $7.99/mo", common.upgradeMax). Switch the call sites to common.upgradePro /
   common.upgradeMax by plan (guard shapes, never a ternary on the plan name string in a
   way the repo's lint/tests forbid - read a neighbouring usage), and report
   home.upgradeTo / home.upgradePro / home.upgradeMax as "delete" if nothing else uses them.

4. tests/funnel-wiring.test.ts ~line 182: "every surface that offers a price reports having
   offered it" iterates a HARDCODED list of three components. Replace it with a scan: every
   file under app/ and components/ whose source renders <CheckoutLink (excluding
   app/upgrade/page.tsx if it counts its offer another way - check) must fire
   upgrade_shown. Keep the helper style of the file. It must pass against the tree after
   item 2 (and after another fixer adds upgrade_shown to app/upload/page.tsx and userId to
   components/UpgradeWall.tsx - if the scan finds a file you do not own that lacks the
   event when you run it, list it in skipped with the exact line for the gatekeeper).

5. lib/attribution.ts synthesizes _fbc as fb.1.<Date.now()>.<fbclid> from a first-touch
   fbclid although the click time is stored: use the stored click timestamp (ms) for the
   second field so Meta sees the true click time, keep Date.now() only when no timestamp
   was stored. Update the attribution test to pin that.

6. The one revenue-bearing param added last round is untested: in tests/checkout.test.ts
   pin that checkoutUrl(...) carries checkout[discount_code]=<DISCOUNT_CODE> when the code
   is non-empty, that DISCOUNT_PERCENT is 0 whenever DISCOUNT_CODE is "", and that both are
   exported from lib/checkout.ts (read lib/checkout.ts lines 100-150 first).

Checks: npx tsc --noEmit clean for your files; every test file you touched or that pins
your files green one at a time; eslint on your files prints nothing.`

// ── C: signup → claim → onboarding → first pack ────────────────────────────

const C = `
YOUR KEY: C-signup-flow.
YOUR FILES (exclusive): app/auth/page.tsx, app/claim/page.tsx, app/onboarding/page.tsx,
app/upload/page.tsx, lib/pending-pack.ts, lib/first-pack.ts, and the test files that pin
those (tests/pending-pack.test.ts, tests/claim*.test.ts, tests/auth*.test.ts,
tests/onboarding*.test.ts, tests/upload*.test.ts - grep to find them).
Read lib/funnel.ts lines 30-75 first: the taxonomy now includes "signup_submitted"
(first-party only, never relayed to Meta) - added for you.

1. The signup hop is uninstrumented (sev 4): /auth fires no funnel event. Add
   useFunnelOnce("page_view", true, { locale }) to app/auth/page.tsx (mirror the import
   and call shape in app/try/page.tsx), and track("signup_submitted", { locale }) in the
   signUp SUCCESS branch (where signUpData.user exists), before the email-confirmation
   message. Then fire complete_registration at app/claim/page.tsx once the claim succeeds
   for an account whose profile did not exist before this session, guarded by a lifetime
   per-account latch (the scopedKey pattern lib/first-pack.ts already uses) so the existing
   onboarding call cannot double it - and make the onboarding call check the same latch.
   Keep tests/funnel-wiring.test.ts's pins on complete_registration true (read it; B owns
   that file - if it needs a change, list the exact edit in skipped).

2. Back from the just-claimed pack (sev 3): /claim and /onboarding both router.replace,
   so Back from /pack/<id> lands on /auth -> for a signed-in reader ends up at
   /upload?carry=lost, whose banner says the pack didn't survive signup. Have /claim
   remember what it saved: on the successful insert write a per-account mark (scopedKey,
   like FIRST_PACK_KEY in lib/first-pack.ts) holding the new pack id; in the
   \`if (!pending)\` branch check it first and land(userId, "/pack/<id>") on a hit. carry=lost
   then only reaches someone whose carry genuinely vanished.

3. Existing account signs in to claim (sev 3): lib/pending-pack.ts readPendingPack refuses
   a stash older than the account (CLOCK_GRACE_MS) - correct on a shared machine - but the
   visitor is then told the browser lost it. Make the refusal reason available (e.g. a
   sibling function or a discriminated return) and have /claim send ?carry=notyours for
   the age case; in app/upload/page.tsx render honest copy for it (new keys: heading "That
   pack was built before you signed in", body "It was made in this browser before this
   account existed, so it wasn't attached. You can copy its cards below and paste them
   here.") with a "Copy the cards" button that copies the still-stashed flashcards as
   plain text (question / answer per line) via navigator.clipboard - read lib/pending-pack.ts
   for the raw stash reader. Keep the carry=lost copy for the genuine-loss case.

4. /auth BrowserHint (sev 3): it is hidden only when redirect === "/claim", but /try also
   links to signupPath("/upload") with a live stash (the PDF nudge). Hide the hint whenever
   this browser holds a stash: read the raw stash in an effect (readStashedPack() !== null)
   and render <BrowserHint /> only when !midClaim && !holdsStash. Separately, in
   app/try/page.tsx the PDF nudge should carry redirect=/claim - that file is A's; list the
   exact edit in skipped.

5. auth.claimSubtitle hard-codes "Your 6 cards are ready" and is the only signup variant
   without "no card needed" (sev 3 + sev 2, four critics). Modify the key to "Your {count}
   cards are ready — create a free account to keep them. No card needed." and pass count =
   the stashed pack's flashcards.length (fallback 6 when unreadable). Check
   tests/i18n.test.ts SENT_VARS/placeholder rules are about server codes only; if a client
   placeholder needs registering anywhere, do it.

6. /auth for intent=signup shows a full-width "Login" button directly under "Sign up" for
   a visitor who has never had an account: demote it to a text link ("Already have an
   account? Log in" - reuse an existing key if one says this; else add auth.haveAccount)
   below the form, and keep the full button for intent=login. Do not touch the Google
   button logic.

7. /upload success screen never sells the one true upgrade (sev 3): on the success branch
   (readyTitle "Your study pack is ready" + counts + two CTAs), when plan === "free", add
   one line under the counts: "Pro would have made {proCards} cards from these notes." with
   proCards from lib/plan.ts (find the per-plan cards-per-pack constant; never a literal),
   plus <CheckoutLink plan="pro" userId email> using common.upgradePro, and
   useFunnelOnce("upgrade_shown", <that same condition>, { userId, email }). Read
   tests/pricing-truth.test.ts rules on numbers in copy first.

8. Username prefill: app/onboarding/page.tsx freeNameFor runs up to three sequential
   isUsernameTaken round trips after two other awaits and gives up on any checkError. If it
   is cheap, check the three candidates in ONE query (an \`in\` filter) and prefill even
   when the check errors (a taken name is caught on save anyway). If not cheap, skip.

Checks: npx tsc --noEmit clean for your files; every test file you touched or that pins
your files green one at a time; eslint on your files prints nothing.`

// ── D1: the money page ─────────────────────────────────────────────────────

const D1 = `
YOUR KEY: D1-upgrade-page.
YOUR FILES (exclusive): app/upgrade/page.tsx, lib/checkout.ts (it now exports
DISCOUNT_CODE and DISCOUNT_PERCENT - keep them), tests/pricing-truth.test.ts,
tests/price-truth.test.ts, tests/upgrade*.test.ts (grep for tests that pin app/upgrade).
Read lib/plan.ts for every number you write; read both pricing tests' rules before
writing any number or price into copy or code.

Measured at 375x600 (Instagram webview): "Get Pro" y=741, "Get Max" 1263, Free card 1356,
refund box 1852, Lemon Squeezy trust line 2039 - every objection-handler sits below every
buy button, and the page first shows a bare "Loading…" through two Supabase round trips.

1. Geometry (sev 3): move the risk line (refund + cancel) and the payment-trust line
   (upgrade.paymentTrust with its {terms}/{privacy} links) INTO the Pro card directly under
   its CTA as two small lines (and the same under Max's CTA); drop the big footer box on
   mobile (keep it sm+ if you like). Collapse the Free card on mobile to a single strip
   "You're on Free: {packs} packs a month, {cards} cards each" (numbers from lib/plan.ts via
   placeholders; a new key) with the full card sm+. Target: Get Pro fully visible above
   y≈600 at 375px; write your computed stack in the progress note.

2. Why now, honestly (sev 3, two critics): the 30% first-payment discount is applied at
   checkout and disclosed nowhere. Under the Pro and Max prices render, only when
   DISCOUNT_PERCENT > 0, one line: "First month {percent}% off — applied automatically at
   checkout." (new key; {percent} from DISCOUNT_PERCENT). No deadline, no countdown, no
   "limited". Make the pricing-truth test aware that the sentence and the discount switch
   off together (assert the key is only rendered behind DISCOUNT_PERCENT > 0).

3. Tax (sev 3): the price is silent on tax. Add to the payment-trust line a clause that is
   true whether the store is tax-inclusive or not: "Taxes are calculated at checkout." (modify
   upgrade.paymentTrust or add a sibling key). Put in notes: OWNER must confirm the Lemon
   Squeezy store's tax setting (inclusive vs exclusive) and the Terms wording.

4. Loading state: render the price cards immediately (they depend on nothing), with the
   CTAs as disabled skeleton buttons showing the price until userId/email/plan are known,
   then swap in CheckoutLink. Never a bare "Loading…" on the money page. Keep the current
   behaviour for a paying user (their own plan shows as current).

5. Two identical primary CTAs: Pro is the recommended plan for someone with one pack -
   make Max's CTA the secondary style (btn-ghost or the repo's equivalent) and Pro's the
   primary; keep Pro first in mobile order (done last round).

6. The refund promise has no way to act on it: render the support email next to the
   refund line using components/CopyEmail.tsx (read its exports: CopyEmail / CopyEmailDelegate)
   so "email us within 7 days" is one tap.

7. Copy (i18n_changes only, D1 reports, the i18n agent applies): (a) upgrade.anchor is the
   coffee cliché - replace with a factual anchor built from lib/plan.ts numbers, e.g.
   "Unlimited packs, {proCards} cards each, the AI tutor and Voice Tutor — for $7.99 a
   month, less than one hour of tutoring." (verify every number; use placeholders for
   plan numbers if the page can pass them, else exact literals that the pricing tests
   accept); (b) landing.pricing.riskBody currently opens by repeating upgrade.subtitle
   and buries the 7-day refund in a tail clause - restructure so the refund leads:
   "Not for you? Email us within 7 days of your first payment for a full refund. Cancel
   any time in one click." (c) landing.pricing.proF1 becomes "Everything in Free, plus:"
   with "Unlimited study packs" moving to proF2 and the rest shifting down, dropping the
   weakest bullet (the Max column already says "Everything in Pro"); check what
   tests/pricing-truth.test.ts pins about proF* before deciding which bullet goes.

Checks: npx tsc --noEmit clean for your files; tests/pricing-truth.test.ts,
tests/price-truth.test.ts, tests/checkout.test.ts (B may be editing it - if it fails on
B's edit, note and move on) green; eslint on your files prints nothing.`

// ── D2: every other surface that sells ─────────────────────────────────────

const D2 = `
YOUR KEY: D2-upgrade-surfaces.
YOUR FILES (exclusive): components/UpgradeWall.tsx, components/UpgradeNudge.tsx,
components/UpgradePrompt.tsx, components/LastFreePack.tsx, a NEW components/CheckoutTrust.tsx,
app/voice-tutor/page.tsx, app/pack/[id]/page.tsx, and tests that pin those
(tests/upgrade-wall*.test.ts, tests/nudge*.test.ts, tests/failed-read-study.test.ts,
tests/voice*.test.ts - grep). Read lib/checkout.ts lines 100-150 (DISCOUNT_PERCENT) and
lib/plan.ts before writing numbers.

1. Voice Tutor sold before checking the browser can run it (sev 4): the Instagram webview
   is a non-Safari iOS browser, so lib/speech-recognition.ts createRecognition() returns
   null there, yet app/voice-tutor/page.tsx gates only on plan (plan === "free" ->
   UpgradeWall) and the only support check lives inside startListening, after payment.
   Before the plan gate, use the already-exported useSpeechRecognitionSupported (see
   app/ai-tutor-chrome.tsx:~73 for usage) and useInAppBrowser (lib/use-in-app-browser.ts):
   when unsupported, render the not-supported panel pattern from app/notes/page.tsx
   ~808-812 (heading/sub keys of your own: "Voice Tutor needs Safari or Chrome" / "This
   browser can't do live speech recognition. Open Stydra in Safari or Chrome to talk to
   your tutor — the text AI tutor works here." with a link to the text tutor) plus
   <BrowserHint /> when in an in-app browser, INSTEAD of the UpgradeWall, and do NOT fire
   upgrade_shown there. Lecture mode must not auto-start on that screen.

2. The wall's body restates its heading (sev 3): app/voice-tutor passes
   description={t("voiceTutor.proFeature")} ("Voice Tutor is a Pro & Max feature.") under a
   heading that already says it is a Pro feature. Add voiceTutor.wallDesc in the shape of
   podcast.wallDesc (read it): what the live voice tutor does with the pack they just built
   - talks through the cards out loud, answers follow-ups, quizzes them hands-free - and
   pass it. Fix the "Pro & Max" vs "Pro" mismatch honestly (Voice Tutor is on both;
   requiredPlan is pro).

3. No risk reversal where the card is entered (sev 3): the refund promise and the Lemon
   Squeezy processor line exist only on /upgrade. Create components/CheckoutTrust.tsx: a
   small client component rendering (a) "7-day refund on your first payment. Cancel in one
   click." (reuse/shorten landing.pricing.riskBody via a new key upgrade.trustShort), (b)
   the processor line with {terms}/{privacy} links split exactly as app/upgrade/page.tsx
   does for upgrade.paymentTrust, and (c) when DISCOUNT_PERCENT > 0, "First month {percent}%
   off — applied automatically at checkout." (key upgrade.discountLine - D1 is adding the
   SAME key for /upgrade; use exactly that key name and English so the i18n agent merges
   them). Render <CheckoutTrust /> under the CTAs in UpgradeWall, UpgradeNudge,
   UpgradePrompt and LastFreePack. No new promises - only relocating true ones.

4. components/UpgradeWall.tsx fires upgrade_shown with no userId, so wall impressions cannot
   be joined to checkouts: add optional userId/email props, pass them from
   app/voice-tutor/page.tsx (it has the session), and forward them into the event. The two
   other callers (app/deepdive/page.tsx, app/podcast/page.tsx) are not your files - list the
   one-line prop additions in skipped for the gatekeeper. tests/funnel-wiring.test.ts pins
   the wall's event shape - keep it green (B owns that file; note any needed edit).

5. Pack page (app/pack/[id]/page.tsx): (a) the Pro pill links to /voice-tutor - when
   useSpeechRecognitionSupported is false, point the pill at the text AI tutor instead (or
   render it as a non-linking badge) so a webview visitor's first Pro touch is not the one
   feature their browser cannot run; (b) pack.demoBridgeBody currently tells a brand-new
   account "This one has just the cards" while the quiz works on them - i18n_changes
   modify to: "A pack built from your own notes also gets a study guide and key concepts.
   This one has the flashcards — and the quiz runs on them right now. Paste or upload your
   notes and Stydra builds the rest." Keep tests/failed-read-study.test.ts green.

Checks: npx tsc --noEmit clean for your files; every test file that pins your files green
one at a time; eslint on your files prints nothing.`

// ── E-legal: the two documents ─────────────────────────────────────────────

const EL = `
YOUR KEY: E-legal.
YOUR FILES (exclusive): app/terms/page.tsx, app/privacy/page.tsx, and any test that pins
them (grep tests/ for "privacy/page" and "terms/page"). Another fixer (E-consent) is
concurrently building: a proxy.ts that marks EEA/UK visitors with a cookie, a consent strip
shown only to them, a Global Privacy Control check, and components/PrivacyChoices.tsx - a
"use client" component, no props, named export PrivacyChoices, that shows the visitor's
current ad-measurement choice and lets them opt out / allow. You render it; you do not
build it. The Meta pixel + first-party events are OFF for EEA/UK visitors until they accept,
and OFF for anyone who opts out or sends GPC. Write the documents to describe THAT.
These pages are hand-written prose (not dictionary keys) - keep their voice and structure;
keep the table of contents in sync.

1. Age (sev 4): Terms §(eligibility) says 14+, with parent/guardian permission under 18;
   Privacy §9 says 18+ and promises to deactivate and delete. Make Privacy match the Terms:
   "We do not knowingly collect personal information from children under 14. Users aged
   14-17 must have a parent or guardian's permission, as stated in our Terms of Service.
   If you believe a child under 14 has given us personal information, contact us and we
   will delete it." Remove the "you represent that you are at least 18" sentence.

2. Privacy §4 lists the pages the pixel loads on: sync it exactly with PIXEL_PAGE_VIEW_PATHS
   in lib/pixel-boot.ts (read lines 85-115), which includes /onboarding.

3. CCPA table: "commercial information" is marked NO while the app stores subscription
   status and reports purchases to Meta - mark YES with a short "subscription plan and
   purchase events" note; check the rest of the table against reality (identifiers YES,
   internet activity YES, etc.).

4. §11 (Do Not Track): replace the "we do not currently respond to … any other mechanism"
   sentence with "We honour Global Privacy Control (GPC) signals: when your browser sends
   one, we do not load the Meta pixel or send events to Meta." Add a new short section "Your
   privacy choices" with id="choices" (so /privacy#choices lands on it) that explains the
   three states (EEA/UK visitors are asked before any measurement runs; anyone can opt out
   here; GPC is honoured) and renders <PrivacyChoices /> imported from
   "@/components/PrivacyChoices". Add it to the table of contents. Write it so that tsc is
   the only thing that can fail if E-consent is late - no other coupling.

5. Add a short "Cookies and similar technologies" section (and TOC entry) listing what is
   actually set: Meta's _fbp/_fbc (only when measurement is allowed), the signed
   stydra_try cookie (one anonymous demo per browser - read lib/anon-quota.ts), the theme
   preference, the consent choice, and Supabase's auth token in local storage.

6. Terms §5 (Billing): add one sentence "Applicable taxes are calculated and shown at
   checkout by our payment provider, Lemon Squeezy." and one on introductory pricing:
   "Introductory discounts apply to the first payment only; renewals are charged at the
   listed price." Keep the 7-day refund paragraph as is (it is quoted by copy elsewhere).

7. notes for the OWNER (do not invent): the seller identity on both documents is a
   personal Gmail address and the word "Seoul"; a buyer is asked to trust that with
   $24.99/month. Say in notes what a legal name + contact address would fix and that it is
   owner data you cannot supply.

Checks: npx tsc --noEmit (the PrivacyChoices import may fail until E-consent lands - say
so in notes if it does); tests that pin these pages green; eslint on your files silent.`

// ── E-consent: two sequential stages ───────────────────────────────────────

const EC1 = `
YOUR KEY: E-consent. STAGE 1 of 2 (plumbing).
YOUR FILES (exclusive): a NEW proxy.ts at the repo root, lib/pixel-boot.ts, lib/funnel.ts
(track/logEvent side only - the FunnelEvent union is done), app/api/events/route.ts,
lib/capi.ts, and the tests that pin them (tests/pixel*.test.ts, tests/funnel-log.test.ts,
tests/events*.test.ts, tests/pixel-crawler.test.ts, tests/capi*.test.ts - grep).
Stage 2 (you, later) builds the UI (consent strip, PrivacyChoices, layout, footer link,
docs of the tests). Read app/layout.tsx lines 180-240 and lib/pixel-boot.ts fully (in
ranges) before designing.

THE DEFECT (sev 4, trust-legal): the Meta pixel and _fbp/_fbc fire on every page with no
consent, region or preference check, while the privacy policy grants EU consent as the
only basis and a US opt-out right, and claims not to honour any signal. Design: ONE
consent state, read pre-hydration and client-side alike:
  - "granted" (default outside EEA/UK), "denied" (stored opt-out, or Global Privacy Control
    with no explicit stored grant), "pending" (EEA/UK visitor with no stored choice; treated
    as denied until answered).
  - Stored choice: cookie stydra_consent=granted|denied (365 days, SameSite=Lax, path=/,
    NOT httpOnly - the pre-hydration script must read it) mirrored in localStorage.
  - Region: proxy.ts sets stydra_region=eu (session/1 day, SameSite=Lax, not httpOnly)
    when the request's x-vercel-ip-country header is in the EEA (27 EU states + IS, LI, NO)
    or GB. Support a dev override: a ?region=eu query param sets the same cookie so the
    strip can be tested locally. Matcher: page routes only - exclude /_next/*, /api/*,
    files with an extension, favicon, robots, sitemap. READ
    node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md FIRST:
    this Next.js (16.x) names the file proxy.ts and exports a function called proxy; the old
    middleware convention is deprecated. The proxy must not make any static page dynamic.
  - Behaviour when not "granted": the pre-hydration script in preHydrationPixelScript()
    does not load fbevents.js or init the pixel; track() in lib/pixel-boot.ts returns
    early; the first-party logger in lib/funnel.ts does not POST (an EEA visitor without
    consent gets no analytics either - simplest defensible rule; GPC/opt-out likewise);
    app/api/events/route.ts trusts nothing from the client about consent - it relays to
    CAPI only rows that arrived, which under this rule are only consented ones.
  - Export from lib/pixel-boot.ts: readConsent(): "granted"|"denied"|"pending",
    setConsent(choice), and bootPixel() that loads + inits the pixel and fires the PageView
    that was skipped, for the strip's Accept button (stage 2). Keep the inline head script
    self-contained (it runs before any bundle).
  - Crawler gating (lib/pixel-boot.ts, from an earlier round) stays as is.

Tests: extend the pixel tests to pin (a) the head script contains the cookie/GPC check and
does not init when denied/pending, (b) proxy.ts's matcher excludes /_next and /api and its
country list includes DE/FR/GB and excludes US/IN/KR, (c) track() short-circuits on denied,
(d) the funnel logger does not POST on denied. Keep every existing pixel/funnel test green.

Checks: npx tsc --noEmit clean for your files; every test file you touched green; eslint on
your files prints nothing. i18n_changes: [] in this stage.`

const EC2 = `
YOUR KEY: E-consent. STAGE 2 of 2 (UI). Stage 1 built readConsent/setConsent/bootPixel in
lib/pixel-boot.ts and proxy.ts - read git diff HEAD -- lib/pixel-boot.ts proxy.ts (ranges)
and your progress note before starting.
YOUR FILES (exclusive): NEW components/ConsentStrip.tsx, NEW components/PrivacyChoices.tsx,
app/layout.tsx, app/landing-page.tsx (footer link only), tests/public-exits.test.ts and
tests/pixel*.test.ts if they need to learn the new components.

1. components/ConsentStrip.tsx ("use client"): renders nothing unless readConsent() ===
   "pending" (i.e. the EEA/UK cookie is set and no choice is stored). Then a single-line
   bottom strip, mobile-first, 375px-safe: text "We use a Meta pixel to measure our ads.
   Nothing else is tracked." + two equally prominent buttons "Accept" / "Decline" + a
   "Privacy" link to /privacy#choices. Accept -> setConsent("granted") + bootPixel();
   Decline -> setConsent("denied"). Both hide the strip. Keys under a new consent.*
   namespace (report all in i18n_changes). Must not overlap the fixed bottom nav for
   signed-in users (read app/loading-wrapper.tsx for the nav's height/class) and must not
   push content on /try (position: fixed).

2. components/PrivacyChoices.tsx ("use client", named export PrivacyChoices, no props):
   shows the current state in one sentence ("Ad measurement is on for this browser." /
   "…is off for this browser." / "…is waiting for your choice.") and one button that
   flips it (Opt out / Allow). It is rendered by app/privacy/page.tsx (E-legal's file, done
   concurrently - do not edit it). Keys under consent.*.

3. app/layout.tsx: render <ConsentStrip /> once, inside the body after the app shell (a
   client component inside a server layout is fine). Do not touch the theme/auth head
   scripts beyond what stage 1 already did.

4. app/landing-page.tsx: add a "Your privacy choices" footer link to /privacy#choices next
   to the existing Privacy/Terms links, using key common.privacyChoices ("Your privacy
   choices" - fixer A is adding the same key for /try's micro-footer; use exactly that key).
   tests/public-exits.test.ts may pin the set of outbound links on public pages - run it
   and adjust its allowlist honestly if so.

5. Extend the pixel tests: the strip renders null unless pending; Accept calls bootPixel.

Checks: npx tsc --noEmit clean for your files; every test file you touched green; eslint on
your files prints nothing. Notes must state exactly how the owner can verify the strip
(open /try?region=eu on the deployed site; Vercel supplies x-vercel-ip-country in prod).`

// ── run the wave ───────────────────────────────────────────────────────────

phase('Fix')

const fixers = [
  { key: 'A-try', stages: [A1, A2], stageLabels: ['1-fold-scroll', '2-flows'] },
  { key: 'B-shell-tracking', prompt: B },
  { key: 'C-signup-flow', prompt: C },
  { key: 'D1-upgrade-page', prompt: D1 },
  { key: 'D2-upgrade-surfaces', prompt: D2 },
  { key: 'E-legal', prompt: EL },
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
      .then((r1) => agent(CONTEXT + f.stages[1] + (r1 ? '\n\nStage-1 report for context (do not redo): ' + JSON.stringify({ done: r1.done, skipped: r1.skipped, notes: r1.notes }) : ''), { label: 'fix:' + f.key + ':' + f.stageLabels[1], phase: 'Fix', schema: FIXER_SCHEMA })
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
log('Fix wave done: ' + ok.length + '/' + fixers.length + ' fixers, ' + allI18n.length + ' i18n key changes, ' + allCodes.length + ' new error codes, ' + allSkipped.length + ' skipped items')

// ── Translate: apply, then polish ──────────────────────────────────────────

phase('Translate')

const I18N_COMMON = `
You are the i18n applier on Stydra. The repo is the git worktree at ${W} - work ONLY there
(never in /Users/brandon/memora). Read AGENTS.md first (short).
YOUR FILES: everything under lib/i18n/dictionaries/ (all ten locale files), and - only if
a new error code requires it - tests/i18n.test.ts (SENT_VARS table only).

THE CONTRACT (from AGENTS.md): lib/i18n/dictionaries/en.ts is the source of truth
(Dictionary = typeof en); every key must exist in ALL locales listed in LOCALES in
lib/i18n/config.ts (ten); placeholders must match across locales exactly; the locale-parity
test enforces all of it. t() accepts any string, so a key used in code but missing from
en.ts is NOT a type error - it is caught by npx tsx --test tests/i18n.test.ts ("every t()
key resolves"). Use that test as your checklist, plus this grep over the uncommitted diff:
git diff HEAD -- app components lib | grep -o 't("[^"]*")' | sort -u
and check each key exists in en.ts. Unused keys: if the suite has an orphan check it will
tell you; otherwise delete only the keys listed as "delete" after grepping app/ components/
lib/ to confirm nothing uses them.

Translations are real translations, natural in each language, matching each locale file's
existing tone, formality and product-term conventions (read the neighbouring keys in each
file before writing). Keep placeholder tokens ({likeThis}) byte-identical in every locale.
Read locale files in ranges (grep the namespace first); they are large. Never write the
word "trial" in any language - there is no free trial. No dark patterns.
STYLE: the English dictionary uses a spaced em dash (" — ") where fixers typed " - ":
normalize new English to the dictionary's convention. Keep each locale's own punctuation.
When finished: npx tsc --noEmit must be CLEAN (0 errors) and npx tsx --test
tests/i18n.test.ts must pass. Do not run the full build or suite. Do not commit, stage or
stash. Return a summary: keys added/modified/deleted, inferred keys, collisions merged,
locales touched, tsc/test status, anything unresolved.`

const i18nApply = await agent(I18N_COMMON + `

PASS 1 - APPLY THE FIXERS' CHANGES. New server error codes needing keys + SENT_VARS
entries: ${JSON.stringify(allCodes)}

KEY CHANGES (from all fixers; "from" says who asked):
${JSON.stringify(allI18n, null, 2)}

Two fixers were told to use the SAME key upgrade.discountLine and common.privacyChoices -
merge those. Other collisions: resolve in favour of the clearer, more specific text and say
what you merged. If code uses a key no entry describes, infer the English from the code's
context and neighbours, add it, and flag it as "inferred".`, { label: 'i18n:1-apply', phase: 'Translate' })

const i18nPolish = await agent(I18N_COMMON + `

PASS 2 - COPY POLISH. A previous pass just applied the fixers' key changes (its report:
${JSON.stringify(String(i18nApply || '(none)').slice(0, 1500))}). Now apply these
critic-verified copy defects directly. Each "en" change means re-translating the other nine
to the new meaning; each locale-only item means fixing that locale only.

1. landing.faq.a5 (en + 9): the current absolute "and nowhere else" is contradicted by the
   share feature listed in the Free column above it. New English: "Your notes and packs
   belong to you. They're never sold and never used to train AI models — they're only
   sent to the AI provider that builds your pack. Packs you choose to share are visible
   only to the people you share them with."
2. growth.try.trustLine (en + 9): "never stored" is an absolute the linked policy
   qualifies. New English (keep the {privacy} placeholder exactly as it is used today):
   "We don't keep what you paste here — it only goes to the AI that builds your cards.
   {privacy}"  (check the current key's placeholder shape first and keep it).
3. hi: the reworded growth.webview.* sentence is ungrammatical Hindi - rewrite the whole
   growth.webview namespace in hi as natural Hindi (the ad set targets Hindi speakers).
4. ko and si: growth.try.* still contains a word meaning "trial" (체험 / the Sinhala
   equivalent) one line under an eyebrow rewritten to stop saying that. Remove every
   "trial" sense in every locale's growth.try namespace; say "demo" / "free pack" in the
   locale's own terms.
5. fr and si: review the growth.try namespace for register slips (tu/vous consistency in
   fr; formal/informal consistency in si) and fix them to match each file's convention.
6. Any key whose English contains "6" as a card count in the POST-demo surfaces (save
   panel, /auth claim subtitle) should already have become {count} in pass 1 - verify all
   ten locales carry {count} for those keys and none still hard-codes 6 there. Pre-demo
   offer strings keep "6".

Then the same checks as pass 1.`, { label: 'i18n:2-polish', phase: 'Translate' })

// ── Verify ─────────────────────────────────────────────────────────────────

phase('Verify')

const fixerNotes = ok.map((r) => '## ' + r.key + '\nDONE: ' + JSON.stringify(r.done) + '\nSKIPPED: ' + JSON.stringify(r.skipped) + '\nNOTES: ' + r.notes).join('\n\n')
  + '\n\n## i18n pass 1\n' + String(i18nApply || '(no report - the agent died; expect missing keys)')
  + '\n\n## i18n pass 2\n' + String(i18nPolish || '(no report - the agent died; expect unpolished copy)')

const gate = await agent(`
You are the gatekeeper on Stydra. The repo is the git worktree at ${W} - work ONLY there
(never in /Users/brandon/memora). Read AGENTS.md first - it defines the four gates
(baseline: tsc 0 errors, build 75/75 static pages, eslint total silence, npm test fail 0).
Seven Round-3 fixers and two i18n passes have edited the tree (uncommitted) on top of two
earlier rounds of uncommitted funnel work. New files this round: proxy.ts,
components/ConsentStrip.tsx, components/PrivacyChoices.tsx, components/CheckoutTrust.tsx,
possibly lib/demo-packs changes.

DECISIONS ALREADY MADE (do not "fix" these back): (a) app/claim/page.tsx keeps
signInHref("/claim") in its no-session fallback; (b) /try keeps a stranger's stash across a
refused/failed second attempt; (c) components/BrowserHint.tsx COPIES the full URL but
DISPLAYS origin+pathname; (d) lead and view_content are gated on !accountId and never fire
for the canned sample; (e) BrowserHint renders on /try only before a pack exists, at the
page bottom; (f) the Meta pixel and first-party events are off for EEA/UK visitors until
they accept, and off under a stored opt-out or Global Privacy Control; (g) the 30%
first-payment discount is disclosed on every checkout surface behind DISCOUNT_PERCENT > 0
and never with a deadline; (h) lib/funnel.ts gained "signup_submitted" (first-party only).

CROSS-FIXER EDITS the fixers could not make themselves (apply each, then re-run gates):
${JSON.stringify(allSkipped, null, 2)}

EXPECTED FALLOUT to verify green: tests/funnel-wiring.test.ts (now scans for CheckoutLink
surfaces - app/deepdive and app/podcast may need userId props on UpgradeWall; app/upload
needs upgrade_shown), tests/webview.test.ts, tests/pixel*.test.ts, tests/public-exits.test.ts
(new footer links), tests/i18n.test.ts (every new key in all ten locales, placeholders
byte-identical, no "trial" anywhere, deleted keys gone everywhere), tests/docs.test.ts,
tests/pricing-truth.test.ts, tests/price-truth.test.ts, tests/failed-read-study.test.ts,
tests/read-profile.test.ts (any new profile read must take its error), tests that pin
app/loading-wrapper.tsx by path, and the build's static page count (proxy.ts must not
turn any page dynamic - if the count drops below 75, the proxy matcher is the first
suspect).

1. Run the four gates exactly as AGENTS.md specifies (pipe the build through tail -80 and
   grep the routes you need; record First Load JS for /try, / and /upgrade - last round
   /try was 248.6 KB).
2. Fix any fallout yourself - you may edit ANY file. Never fix a test by deleting its
   assertion; never weaken a gate. Re-run until all four pass or a failure truly needs a
   human decision (report it precisely).
3. Update ${W}/PRE-FLIGHT.md (it exists - read it first, keep its structure, dedupe):
   add these owner items if missing: (a) re-run the constraint block at the bottom of
   db/funnel-events.sql on the live Supabase DB (it now includes demo_sample AND
   signup_submitted); (b) confirm the Lemon Squeezy store tax setting (inclusive vs
   exclusive) - the site says "Taxes are calculated at checkout" which is true either way,
   and check the LAUNCH30 code exists, is first-payment-only, and is 30% (else set
   NEXT_PUBLIC_LS_DISCOUNT_PERCENT on Vercel; setting NEXT_PUBLIC_LS_DISCOUNT_CODE to an
   empty string removes both the code and every sentence about it); (c) legal name and
   contact address for the Terms and Privacy pages (currently a personal Gmail and "Seoul");
   set up support@stydra.xyz forwarding before swapping the address in components/CopyEmail.tsx
   and the policy; (d) the EEA/UK consent strip depends on Vercel's x-vercel-ip-country
   header - verify on the deployed site with /try?region=eu; (e) subtract the owner's own
   demo/lead test runs from the Meta baseline, and note that InitiateCheckout and Purchase
   report the list price (about 1.4x what LAUNCH30 charges); (f) whatever the fixer notes
   below add. Keep the existing blockers (no Facebook Page / no verified phone on ad
   account 943554044723985; merge+push+deploy before ads run; EMQ fbc check).

${fixerNotes}

4. Report: the final one-line status of each gate (honest - paste failing lines if any
   remain), every fix you applied, git diff --stat HEAD summarized, whether PRE-FLIGHT.md
   was updated, and anything that still needs the boss.

Do NOT commit, stage, stash, or push anything.`, { label: 'gates:all-four', phase: 'Verify', schema: GATE_SCHEMA })

return {
  fixers: ok.map((r) => ({ key: r.key, done: r.done, skipped: r.skipped, notes: r.notes, stages_completed: r.stages_completed })),
  failed_fixers: fixers.filter((f) => !ok.find((r) => r.key === f.key)).map((f) => f.key),
  i18n_changes: allI18n,
  i18n_apply: i18nApply,
  i18n_polish: i18nPolish,
  gates: gate,
}
