export const meta = {
  name: 'boss-loop-round-3b-launch-2',
  description: 'Round-3 second attempt, launch 2 of 2: four concurrent fixers (upgrade surfaces, legal documents, money-page copy, demo-pack truth), then i18n apply + polish, then the four gates',
  phases: [
    { title: 'Fix', detail: '4 concurrent fixers, disjoint file ownership' },
    { title: 'Translate', detail: 'apply launch-2 keys across ten locales, then the critic-verified copy polish' },
    { title: 'Verify', detail: 'tsc, build 75/75, eslint silence, npm test; apply cross-file edits; update PRE-FLIGHT.md' },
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
          key: { type: 'string' },
          en: { type: 'string' },
          placeholders: { type: 'array', items: { type: 'string' } },
          context: { type: 'string' },
        },
      },
    },
    new_error_codes: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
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
const SCRATCH = '/private/tmp/claude-501/-Users-brandon-memora/494a909b-e8a0-4c1d-b33e-053046f6394a/scratchpad'

// `args` carries the launch-1 report: { cross_file_edits: [], notes: '', prior_file: '' }.
// `prior_file` is a path to a JSON file of launch-1 cross-file edits — passed as a path
// rather than inline because it is ~20 KB, and the gatekeeper can read a file.
const PRIOR = (typeof args === 'object' && args) || {}
const PRIOR_FILE = String(PRIOR.prior_file || '')

const CONTEXT = `
You are a FIXER on Stydra, an AI study app at stydra.xyz. This is ROUND 3 (second attempt),
LAUNCH 2 of 2, of a boss loop. Launch 1 has already landed and its four gates are green:
the ad landing page's fold and BrowserHint, the app shell's auth-SDK gate and upgrade_shown
instrumentation, the signup/claim/carry flow, and the EEA/UK consent plumbing + strip.
Round 4's critics are harsher than Round 3's, so do each item completely and honestly - a
half fix comes back with a name on it.

The owner is about to spend $100 on Meta/Instagram ads. Funnel: IG ad (vertical video,
~100% mobile, opens in the Instagram in-app webview, usable viewport ~375x600-700)
-> stydra.xyz/try?lang=en&utm_source=meta... -> anonymous demo (paste notes -> 6 flashcards
streamed, no signup) -> signup panel -> /auth -> /claim -> /onboarding -> /dashboard
-> /upgrade (Lemon Squeezy; Pro $7.99/mo, Max $24.99/mo; LAUNCH30 = 30% off the FIRST
payment, applied automatically by lib/checkout.ts, which exports DISCOUNT_CODE and
DISCOUNT_PERCENT). The campaign optimizes on the "lead" event (= a completed anonymous
demo). There is NO free trial - never write the word "trial" in any language. ~100 users,
zero paying.

WORKING TREE: the repo is a git worktree at ${W} and that is the ONLY directory you may
read, edit, or run commands in. The checkout at /Users/brandon/memora belongs to another
live session - never touch it, never cd into it. Scratch notes go in ${SCRATCH}.

TOKEN ECONOMY - the first attempt at this wave died of context bloat and a usage limit.
Hard rules, not advice:
  - NEVER read a whole file over 200 lines. grep -n for the symbol first, then
    sed -n 'A,Bp' or Read with offset/limit. Max 200 lines per read.
  - Never re-read a file you already have. Keep tool output short (head, tail, wc -l, grep -c).
  - Do not explore outside the files named in your brief.
  - Finish the brief, then stop.

PROGRESS TRAIL - MANDATORY, AFTER EVERY SINGLE ITEM. Your note file is
${SCRATCH}/progress-<YOUR KEY>.md. The moment an item's edits are on disk:
  echo "item N done: <one clause on what changed, in which file>" >> <note file>
and "item N skipped: <reason>" when you give up on one. Before starting, cat that file if it
exists: a previous copy of you was killed mid-brief - read the trail, verify each claimed
item against the code, and continue from the first unfinished one. (The tree carries three
rounds of uncommitted funnel work in many files; that is expected and is NOT a killed
attempt.)

HARD RULES:
1. FILE OWNERSHIP IS ABSOLUTE. You may only EDIT the files listed as yours. Three other
   fixers are editing other files in the SAME tree right now. You may READ anything. If an
   item needs an edit in a file you do not own, do your side and put the exact edit
   (file, line, before/after) in "skipped" - the gatekeeper applies it.
2. NEVER edit anything under lib/i18n/dictionaries/. Write t("your.new.key") and report it
   in i18n_changes with the exact final English. t() accepts any string, so a missing key is
   NOT a type error. Before returning run
     git diff -- <your files> | grep -o 't("[^"]*")' | sort -u
   and check every key against lib/i18n/dictionaries/en.ts (grep it; do not read it).
3. Do NOT run "npm run build" or "npm test". You MAY run npx tsc --noEmit and single test
   files: npx tsx --test tests/<f>.
4. Do NOT git commit, push, stage, or stash anything.
5. NO DARK PATTERNS. No fake urgency, fake scarcity, invented testimonials or social proof,
   no countdowns. Every claim must be literally true of this product today. Numbers come
   from lib/plan.ts / lib/checkout.ts, never from memory. Read tests/pricing-truth.test.ts
   and tests/price-truth.test.ts rules before putting a number in a string.
6. Match the repo's style: comments are narrative and explain constraints, they do not
   restate code. Read neighbouring code first. Read AGENTS.md first (86 lines).
7. A NEW server error code must be added to CODE_KEYS in lib/api-response.ts and reported.
8. If a sub-task is riskier than described, do the safe subset and put the rest in "skipped".
Return ONLY the structured output.
`

// ── D2: every surface that sells, other than /upgrade ──────────────────────

const D2 = `
YOUR KEY: D2-upgrade-surfaces. Note file: ${SCRATCH}/progress-D2.md
YOUR FILES (exclusive): components/UpgradeWall.tsx, components/UpgradeNudge.tsx,
components/UpgradePrompt.tsx, components/LastFreePack.tsx, a NEW components/CheckoutTrust.tsx,
app/voice-tutor/page.tsx, app/pack/[id]/page.tsx, and the tests that pin those (find them
with: grep -ln "UpgradeWall\\|voice-tutor\\|pack/\\[id\\]" tests/*.ts).
tests/funnel-wiring.test.ts is NOT yours - it now SCANS every file rendering <CheckoutLink
for an upgrade_shown call, so anything you add must fire the event.
Read lib/checkout.ts lines 100-150 (DISCOUNT_PERCENT) and grep lib/plan.ts before writing
any number.

1. The Voice Tutor is sold, and paid for, before anything checks the buyer's browser can run
   it (sev 4) - and the ad audience is 100% the exact browser it cannot run in. The
   Instagram webview is a non-Safari iOS browser, so lib/speech-recognition.ts
   createRecognition() returns null there, yet app/voice-tutor/page.tsx line ~1164 gates
   only on plan (plan === "free" -> UpgradeWall), and the only support check lives inside
   startListening, after the money has moved. BEFORE the plan gate, use the already-exported
   useSpeechRecognitionSupported (see app/ai-tutor-chrome.tsx ~line 73 for the usage) and
   useInAppBrowser (lib/use-in-app-browser.ts). When speech is unsupported, render the
   not-supported panel pattern from app/notes/page.tsx ~808-812 with headings of your own -
   "Voice Tutor needs Safari or Chrome" / "This browser can't do live speech recognition.
   Open Stydra in Safari or Chrome to talk to your tutor — the text AI tutor works here." -
   with a link to the text tutor, plus <BrowserHint /> when useInAppBrowser is true, INSTEAD
   of the UpgradeWall, and do NOT fire upgrade_shown on that screen. Lecture mode must not
   auto-start there either.

2. The wall's body is a restatement of its own heading (sev 3), so the one Pro feature the
   pack page advertises is sold with no benefit copy at all: app/voice-tutor passes
   description={t("voiceTutor.proFeature")} ("Voice Tutor is a Pro & Max feature.") under a
   heading that already says it is a Pro feature. Add voiceTutor.wallDesc in the shape of
   podcast.wallDesc (grep its English first) saying what the live voice tutor actually does
   with the pack they just built - talks through the cards out loud, answers follow-up
   questions, quizzes them hands-free - and pass it as description. Resolve the "Pro & Max"
   vs requiredPlan="pro" mismatch honestly (the feature is on both plans; the wall requires
   Pro).

3. No risk reversal anywhere the card is actually entered (sev 3). The 7-day refund promise
   and the Lemon Squeezy processor line exist only on /upgrade, which most buyers never see:
   four surfaces go straight to checkout with neither. Create components/CheckoutTrust.tsx,
   a small client component rendering (a) "7-day refund on your first payment. Cancel in one
   click." (new key upgrade.trustShort - a shortened, still-true form of
   landing.pricing.riskBody; grep that key's current English so you do not contradict it),
   (b) the processor line with its {terms}/{privacy} links split exactly the way
   app/upgrade/page.tsx line ~167 splits upgrade.paymentTrust, and (c) when
   DISCOUNT_PERCENT > 0, t("upgrade.discountLine", { percent: DISCOUNT_PERCENT }) - that key
   already exists with the English "First month {percent}% off — applied automatically at
   checkout."; reuse it, do not add a sibling. Render <CheckoutTrust /> under the CTAs in
   UpgradeWall, UpgradeNudge, UpgradePrompt and LastFreePack. No new promises - you are only
   relocating true ones. No deadline, no countdown, no "limited".

4. components/UpgradeWall.tsx fires upgrade_shown with no userId, so wall impressions cannot
   be joined to the checkouts they caused - the campaign optimizes on events it cannot
   attribute. Add optional userId/email props, pass them from app/voice-tutor/page.tsx
   (it has the session), and forward them into the event. The two other callers
   (app/deepdive/page.tsx, app/podcast/page.tsx) are NOT your files: put the exact one-line
   prop additions in "skipped" for the gatekeeper. tests/funnel-wiring.test.ts pins the
   wall's event shape - read the pin, keep it satisfiable, and report any edit it needs.

5. app/pack/[id]/page.tsx: (a) the Pro pill links to /voice-tutor, so a webview visitor's
   very first Pro touch is the one feature their browser cannot run - when
   useSpeechRecognitionSupported is false, point the pill at the text AI tutor instead, or
   render it as a non-linking badge; (b) pack.demoBridgeBody tells a brand-new paid account
   "This one has just the cards" while the quiz works on those cards right now - it talks a
   buyer out of the thing that would prove the product. Report an i18n "modify":
   "A pack built from your own notes also gets a study guide and key concepts. This one has
   the flashcards — and the quiz runs on them right now. Paste or upload your notes and
   Stydra builds the rest." Keep tests/failed-read-study.test.ts green.

Checks: npx tsc --noEmit clean for your files; every test that pins your files green, one at
a time; eslint on your files prints nothing.`

// ── E-legal: the two documents ─────────────────────────────────────────────

const EL = `
YOUR KEY: E-legal. Note file: ${SCRATCH}/progress-E-legal.md
YOUR FILES (exclusive): app/terms/page.tsx, app/privacy/page.tsx, and any test that pins
them (grep -ln "privacy/page\\|terms/page" tests/*.ts). These pages are hand-written HTML
prose, NOT dictionary keys - keep their voice and structure and keep the table of contents
in sync with the sections. They are long: grep -n for the section id or heading, then read a
window around it. Never cat either page.

Launch 1 already shipped the consent machinery you must describe accurately: a root
proxy.ts marks EEA/UK visitors with a stydra_region cookie; a consent strip asks them before
any measurement runs; a stydra_consent cookie stores the answer; Global Privacy Control is
honoured; components/PrivacyChoices.tsx (named export PrivacyChoices, "use client", no
props) shows the current choice and flips it. The Meta pixel and the first-party event
logger are OFF for EEA/UK visitors until they accept, and OFF for anyone who opts out or
sends GPC. Read lib/pixel-boot.ts in ranges (grep readConsent) to confirm the behaviour
before you write a sentence claiming it.

1. The two documents contradict each other on age (sev 4), and both are linked from the same
   signup button. Terms (eligibility section) says 14+, with parent or guardian permission
   under 18; Privacy section 9 says 18+ and promises to deactivate and delete the account.
   Make Privacy match Terms: "We do not knowingly collect personal information from children
   under 14. Users aged 14-17 must have a parent or guardian's permission, as stated in our
   Terms of Service. If you believe a child under 14 has given us personal information,
   contact us and we will delete it." Remove the "you represent that you are at least 18"
   sentence. Check the Terms side actually says 14 before you mirror it.

2. Privacy section 4 lists the pages the pixel loads on: sync it exactly with
   PIXEL_PAGE_VIEW_PATHS in lib/pixel-boot.ts (grep the constant and read its lines) - the
   list now includes /onboarding.

3. The CCPA table marks "commercial information" NO while the app stores subscription status
   and reports Purchase events to Meta. Mark it YES with a short note ("subscription plan and
   purchase events"), and check every other row against reality (identifiers, internet
   activity, and so on) rather than only that one.

4. Section 11 (Do Not Track) says we do not respond to DNT "or any other mechanism", which is
   now false. Replace it with: "We honour Global Privacy Control (GPC) signals: when your
   browser sends one, we do not load the Meta pixel or send events to Meta." Then add a new
   short section "Your privacy choices" with id="choices" (so /privacy#choices lands on it -
   two pages already link there) explaining the three states: EEA/UK visitors are asked
   before any measurement runs; anyone can opt out here; GPC is honoured. Render
   <PrivacyChoices /> imported from "@/components/PrivacyChoices" inside it. Add it to the
   table of contents.

5. Add a short "Cookies and similar technologies" section, with a TOC entry, listing what is
   actually set - verify each against the code, do not list from memory: Meta's _fbp/_fbc
   (only when measurement is allowed), the signed stydra_try cookie (one anonymous demo per
   browser - grep lib/anon-quota.ts), stydra_region and stydra_consent (grep proxy.ts and
   lib/pixel-boot.ts), the theme preference, and Supabase's auth token in local storage.

6. Terms section 5 (Billing): add one sentence, "Applicable taxes are calculated and shown at
   checkout by our payment provider, Lemon Squeezy.", and one on introductory pricing,
   "Introductory discounts apply to the first payment only; renewals are charged at the
   listed price." Leave the 7-day refund paragraph exactly as it is - other copy quotes it
   and tests/refund.test.ts may pin it.

In "notes", tell the owner what you could not supply: the seller identity on both documents
is a personal Gmail address and the word "Seoul", and a buyer is being asked to trust that
with $24.99 a month. Say what a legal name and a contact address would fix. Do not invent
either.

Checks: npx tsc --noEmit clean for your files; every test that pins these pages green, one at
a time; eslint on your files prints nothing.`

// ── D1b: what is left on the money page ────────────────────────────────────

const D1B = `
YOUR KEY: D1b-money-copy. Note file: ${SCRATCH}/progress-D1b.md
YOUR FILES (exclusive): app/upgrade/page.tsx, app/landing-page.tsx (the pricing section
only - another fixer added its footer link in launch 1, do not disturb it),
tests/pricing-truth.test.ts, tests/price-truth.test.ts, lib/demo-pack.ts.
Read lib/plan.ts for every number you write, and read BOTH pricing tests' rules before
writing any number or price into copy or code. This is a SMALL brief - four items - because
most of the money page landed in a previous attempt. Do not redo any of this, which is
already done: the risk line and payment-trust line inside the Pro and Max cards; the Free
card as a one-line mobile strip (upgrade.freeStrip); price-showing skeleton buttons instead
of a bare "Loading…"; the discount line behind DISCOUNT_PERCENT > 0; Max's CTA demoted to
ghost; the support email as one tap via CopyEmail; upgrade.anchor rebuilt from
PLAN_CARDS.pro and the price string.

1. Tax is never mentioned (sev 3): the price on the page is pre-tax and nothing anywhere
   says so, so the number at checkout can differ from the number that sold it. Add to
   upgrade.paymentTrust (grep its English: it currently ends "…we never see your card
   number. {terms} · {privacy}") a clause that is true whether the Lemon Squeezy store is
   tax-inclusive or exclusive: "Taxes are calculated at checkout." Keep the {terms} and
   {privacy} placeholders byte-identical. In "notes": the OWNER must confirm the store's tax
   setting and that the Terms wording matches.

2. landing.pricing.riskBody buries the refund (sev 3). Grep its current English: it opens on
   cancellation and puts the refund in a tail clause, so the objection that actually blocks a
   $7.99 decision is the last thing read. Restructure so the refund leads: "Not for you?
   Email us within 7 days of your first payment for a full refund. Cancel any time in one
   click." Report it as a "modify". Check what tests/pricing-truth.test.ts and
   tests/refund.test.ts assert about this string before rewording it, and check nothing else
   renders it in a context the new order breaks (grep app/ components/ for riskBody).

3. The Pro column never says it includes the Free plan, while the Max column does say
   "Everything in Pro" (sev 3) - so Pro reads as a lateral move for anyone comparing the two
   lists. Report i18n "modify"s: landing.pricing.proF1 becomes "Everything in Free, plus:",
   "Unlimited study packs" moves to proF2, and the rest shift down by one, dropping the
   weakest current bullet so the count is unchanged. Read what tests/pricing-truth.test.ts
   pins about proF* (it may assert a specific number or a specific claim per bullet) BEFORE
   choosing which bullet goes, and update that test's premise honestly if the premise is what
   went stale - with a comment saying why it changed. Never delete an assertion to pass.

4. lib/demo-pack.ts statically imports the English demo pack (6.7 KB eager on the ad landing
   page) while the other nine are dynamic - line 25, "import en from
   @/lib/demo-packs/en". Make English dynamic too, keeping the loader's existing shape, and
   keep tests/demo-pack.test.ts and tests/funnel-demo-language.test.ts green. If the loader
   depends on English being synchronous anywhere (grep its callers in app/try/page.tsx),
   skip the item rather than making the demo async in a way that can flash an empty pack.

Checks: npx tsc --noEmit clean for your files; npx tsx --test tests/pricing-truth.test.ts,
tests/price-truth.test.ts, tests/demo-pack.test.ts, tests/refund.test.ts green, one at a
time; eslint on your files prints nothing.`

// ── F: the canned sample must be true ──────────────────────────────────────

const F = `
YOUR KEY: F-demo-truth. Note file: ${SCRATCH}/progress-F.md
YOUR FILES (exclusive): lib/demo-packs/*.ts (all ten), and app/try/page.tsx ONLY for the
SAMPLE string constant at line ~80 and anything that reads it. Another fixer owns
lib/demo-pack.ts (the loader) - do not touch it. TWO items; be surgical, and do not
restructure /try.

CONTEXT: pressing "Use sample notes" fills the textarea with the SAMPLE constant (English
photosynthesis notes, app/try/page.tsx ~80) and then runSample() renders a CANNED pack from
lib/demo-packs/<locale>.ts with a fake stream. The visitor believes they are watching the
product read the text in front of them.

1. The canned cards state facts the notes on screen do not contain (sev 3). Two critics
   independently found that in the English pack, cards 3 and 6 assert things absent from
   SAMPLE (e.g. that leaves appear green) - so the demo that is supposed to prove the
   product reads YOUR notes visibly does not. Read SAMPLE (sed -n '78,95p' app/try/page.tsx)
   and then lib/demo-packs/en.ts's first six flashcards, and make every one of the six
   answerable from the text on screen: reorder, reword, or replace the offending cards using
   only facts SAMPLE actually states. DO NOT change the number of cards - "6" is the offer,
   pinned in copy and tests.

2. SAMPLE is English-only while the packs are localized, so a Hindi or Sinhala visitor sees
   English notes produce a Hindi pack - every card is unsupported by the notes on screen.
   Fix it the cheapest honest way: export a localized sample-notes string from each
   lib/demo-packs/<locale>.ts next to that locale's pack (a translation of SAMPLE, same
   facts, natural in the language), and have /try use the sample notes for the CURRENT
   locale instead of the English constant, keeping the English text as the fallback when a
   locale has none. Then repeat item 1's check for each locale: the six cards that locale
   shows must be answerable from the notes that locale shows. isSampleNotes(text) at
   app/try/page.tsx ~93 compares against SAMPLE - it must keep working for whichever sample
   was actually inserted, or the sample run will be misrouted as a real one. Check every
   caller of isSampleNotes before you change it. tests/funnel-demo-language.test.ts and
   tests/demo-reachable.test.ts and tests/demo-limits.test.ts pin this area - run all three.
   If the locale plumbing turns out to reach further than /try and the pack files, do the
   English half (item 1) properly, ship localized sample notes only where they are a pure
   data addition, and put the rest in "skipped" with the exact reason. A working demo beats
   a clever one.

Checks: npx tsc --noEmit clean for your files; npx tsx --test tests/funnel-demo-language.test.ts,
tests/demo-reachable.test.ts, tests/demo-limits.test.ts, tests/demo-pack.test.ts green, one
at a time; eslint on your files prints nothing.`

// ── run launch 2 ───────────────────────────────────────────────────────────

phase('Fix')

const fixers = [
  { key: 'D2-upgrade-surfaces', prompt: D2 },
  { key: 'E-legal', prompt: EL },
  { key: 'D1b-money-copy', prompt: D1B },
  { key: 'F-demo-truth', prompt: F },
]

const results = await parallel(fixers.map((f) => () =>
  agent(CONTEXT + f.prompt, { label: 'fix:' + f.key, phase: 'Fix', schema: FIXER_SCHEMA })
    .then((r) => (r ? { key: f.key, ...r } : null))))

const ok = results.filter(Boolean)
const allI18n = ok.flatMap((r) => (r.i18n_changes || []).map((c) => ({ ...c, from: r.key })))
const allCodes = ok.flatMap((r) => r.new_error_codes || [])
const allSkipped = ok.flatMap((r) => (r.skipped || []).map((s) => r.key + ': ' + s))
  .concat(PRIOR.cross_file_edits || []) // normally empty: launch 1's list is passed by path
log('Launch-2 fix wave done: ' + ok.length + '/' + fixers.length + ' fixers, ' + allI18n.length + ' i18n key changes, ' + allSkipped.length + ' cross-file/skipped items')

// ── Translate ──────────────────────────────────────────────────────────────

phase('Translate')

const I18N_COMMON = `
You are the i18n applier on Stydra. The repo is the git worktree at ${W} - work ONLY there,
never in /Users/brandon/memora. Read AGENTS.md first (86 lines).
YOUR FILES: everything under lib/i18n/dictionaries/ (all ten locale files), and - only if a
new server error code requires it - the SENT_VARS table in tests/i18n.test.ts.

THE CONTRACT (AGENTS.md): lib/i18n/dictionaries/en.ts is the source of truth
(Dictionary = typeof en); every key must exist in all ten locales in LOCALES
(lib/i18n/config.ts); placeholders must match across locales byte-identically. t() accepts
any string, so a key used in code but missing from en.ts is NOT a type error - it is caught
by npx tsx --test tests/i18n.test.ts ("every t() key resolves"). Use that test as your
checklist, plus this grep over the uncommitted diff:
  git diff -- app components lib | grep -o 't("[^"]*")' | sort -u
and check each key against en.ts. Delete only keys listed as "delete", and only after
grepping app/ components/ lib/ to confirm nothing uses them.

TOKEN ECONOMY: the locale files are large. grep -n the namespace, then sed -n 'A,Bp' a
window of at most 200 lines. Never cat a dictionary. Append a line to your note file after
each key you finish in all ten locales, so a killed copy of you resumes instead of restarting.

Translations must be real translations, natural in each language, matching each file's tone,
formality and product-term conventions (read the neighbouring keys in that file first). Keep
placeholder tokens ({likeThis}) byte-identical in every locale. NEVER write the word "trial"
or its equivalent in any language - there is no free trial. No dark patterns; no promise that
is not literally true of the product today. STYLE: English uses a spaced em dash (" — ")
where fixers typed " - "; normalize. Keep each locale's own punctuation conventions.

When finished: npx tsc --noEmit must be 0 errors, and these must pass: tests/i18n.test.ts,
tests/untranslated.test.ts, tests/dictionary-keys.test.ts, tests/i18n-vars.test.ts,
tests/i18n-format.test.ts. Do not run the full build or suite. Do not commit, stage or stash.
Return a compact report: keys added / modified / deleted, inferred keys, collisions merged,
locales touched, test status, anything unresolved.`

const i18nApply = await agent(I18N_COMMON + `

Note file: ${SCRATCH}/progress-i18n-2a.md

PASS 1 - APPLY THE LAUNCH-2 FIXERS' CHANGES. New server error codes needing keys and
SENT_VARS entries: ${JSON.stringify(allCodes)}

KEY CHANGES ("from" says which fixer asked):
${JSON.stringify(allI18n, null, 2)}

If two entries name the same key, take the clearer, more specific text and say which you
merged. If the code uses a key no entry describes, infer the English from the surrounding
code and neighbouring keys, add it in all ten locales, and flag it "inferred".`,
  { label: 'i18n:apply-launch-2', phase: 'Translate' })

const i18nPolish = await agent(I18N_COMMON + `

Note file: ${SCRATCH}/progress-i18n-2b.md

PASS 2 - CRITIC-VERIFIED COPY DEFECTS. A previous pass just applied the fixers' key changes
(its report: ${JSON.stringify(String(i18nApply || '(none - it died; check tests/i18n.test.ts first and repair before polishing)').slice(0, 1200))}).
Apply these directly. An "en" change means re-translating the other nine to the NEW meaning,
not patching the old translation.

1. landing.faq.a5 (en + 9): its absolute "and nowhere else" is contradicted by the share
   feature listed in the Free column directly above it - a promise the product breaks on the
   same screen. New English: "Your notes and packs belong to you. They're never sold and
   never used to train AI models — they're only sent to the AI provider that builds your
   pack. Packs you choose to share are visible only to the people you share them with."
2. growth.try.trustLine (en + 9): "never stored" is an absolute the linked policy qualifies -
   it is the sentence directly above the ad's primary CTA, so it is the one most likely to be
   quoted back. Grep the key's current English and its placeholder shape FIRST and keep the
   {privacy} placeholder exactly as it is used today. New English: "We don't keep what you
   paste here — it only goes to the AI that builds your cards. {privacy}"
3. hi: the reworded growth.webview.* sentence is ungrammatical Hindi, and one ad set targets
   Hindi speakers. Rewrite the whole growth.webview namespace in hi as natural Hindi.
4. ko and si: growth.try.* still contains a word meaning "trial" (체험 in ko, the Sinhala
   equivalent in si) one line under an eyebrow that was rewritten to stop saying that. Remove
   every "trial" sense from every locale's growth.try namespace - say "demo" or "free pack"
   in that locale's own terms. There is no trial; the word is a refund request waiting.
5. fr and si: review the growth.try namespace for register slips (tu/vous consistency in fr,
   formal/informal consistency in si) and fix them to that file's own convention.
6. Verify: every key whose English carries a card count in a POST-demo surface (the /try save
   panel, auth.claimSubtitle) now uses {count} in ALL TEN locales, and none still hard-codes
   6 there. The PRE-demo offer strings keep the literal 6 - that is the offer, not a report.

Then the same checks as pass 1.`, { label: 'i18n:polish', phase: 'Translate' })

// ── Verify ─────────────────────────────────────────────────────────────────

phase('Verify')

const fixerNotes = ok.map((r) => '## ' + r.key + '\nDONE: ' + JSON.stringify(r.done) + '\nSKIPPED: ' + JSON.stringify(r.skipped) + '\nNOTES: ' + r.notes).join('\n\n')
  + '\n\n## i18n pass 1\n' + String(i18nApply || '(no report - the agent died; expect missing keys)')
  + '\n\n## i18n pass 2\n' + String(i18nPolish || '(no report - the agent died; expect unpolished copy)')

const gate = await agent(`
You are the gatekeeper on Stydra. The repo is the git worktree at ${W} - work ONLY there,
never in /Users/brandon/memora. Read AGENTS.md first: it defines the four gates, whose
baseline is tsc 0 errors, build 75/75 static pages, eslint TOTAL silence, npm test fail 0.
The boss ran all four immediately before this launch and they were green: tsc 0 errors,
build 75/75, eslint zero bytes, npm test fail 0 / pass 4619. So every failure you see is
launch 2's, and "it was already broken" is not available as an explanation.
Note file: ${SCRATCH}/progress-gatekeeper.md - append a line after each fix you land.

Two launches of Round-3 fixers and three i18n passes have edited the tree (uncommitted) on
top of two earlier rounds of uncommitted funnel work. New files this round: proxy.ts,
components/ConsentStrip.tsx, components/PrivacyChoices.tsx, components/CheckoutTrust.tsx.

DECISIONS ALREADY MADE - do not "fix" these back: (a) app/claim/page.tsx keeps
signInHref("/claim") in its no-session fallback; (b) /try keeps a stranger's stash across a
refused or failed second attempt; (c) components/BrowserHint.tsx COPIES the full URL but
DISPLAYS origin+pathname; (d) lead and view_content are gated on !accountId and never fire
for the canned sample; (e) BrowserHint renders on /try only BEFORE a pack exists, at the page
bottom; (f) the Meta pixel and the first-party event logger are off for EEA/UK visitors until
they accept, and off under a stored opt-out or Global Privacy Control; (g) the 30%
first-payment discount is disclosed on every checkout surface behind DISCOUNT_PERCENT > 0 and
never with a deadline; (h) lib/funnel.ts carries "signup_submitted", first-party only.

CROSS-FIXER EDITS the fixers could not make themselves. Apply each one, then re-run the gates.

LAUNCH-1's list is a JSON array of strings on disk at
  ${PRIOR_FILE || '(none supplied)'}
Read it FIRST with your Read tool - its element 0 is a BOSS NOTE telling you which of the
other entries are already resolved, so reading it in order saves you from chasing work that
is done. Do not paste the file into your reply.

LAUNCH-2's list, from the four fixers that just ran:
${JSON.stringify(allSkipped, null, 2)}

EXPECTED FALLOUT to verify green: tests/funnel-wiring.test.ts (it now SCANS every file
rendering <CheckoutLink for upgrade_shown - app/deepdive and app/podcast may need userId
props on UpgradeWall), tests/webview.test.ts, tests/pixel-boot.test.ts,
tests/pixel-disclosure.test.ts, tests/public-exits.test.ts (new footer links),
tests/i18n.test.ts (every new key in all ten locales, placeholders byte-identical, no
"trial" in any language, deleted keys gone everywhere), tests/untranslated.test.ts,
tests/docs.test.ts, tests/pricing-truth.test.ts, tests/price-truth.test.ts,
tests/failed-read-study.test.ts, tests/read-profile.test.ts, tests that pin
app/loading-wrapper.tsx by path, and the build's static page count - proxy.ts must not turn
any page dynamic, so if the count drops below 75 the proxy matcher is the first suspect.

1. Run the four gates exactly as AGENTS.md specifies. Pipe the build through tail -80; the
   test summary is "npm test 2>&1 | grep -E '^(✖|ℹ (pass|fail))' | sort -u". Record First
   Load JS for /try, / and /upgrade (last round /try was 248.6 KB) by grepping the build's
   route table.
2. Fix any fallout yourself - you may edit ANY file. NEVER fix a test by deleting or
   weakening its assertion. When a test's PREMISE went stale because this round changed the
   product deliberately, update the premise and leave a comment saying why it changed. If a
   failure truly needs a human decision, stop and report it precisely rather than guessing.
3. Update ${W}/PRE-FLIGHT.md (it exists - read it first, keep its structure, dedupe). Add
   these owner items if missing: (a) re-run the constraint block at the bottom of
   db/funnel-events.sql on the live Supabase DB (it now includes demo_sample AND
   signup_submitted); (b) confirm the Lemon Squeezy store's tax setting (inclusive vs
   exclusive) - the site now says "Taxes are calculated at checkout", which is true either
   way - and check that LAUNCH30 exists, is first-payment-only, and is 30% (otherwise set
   NEXT_PUBLIC_LS_DISCOUNT_PERCENT on Vercel; setting NEXT_PUBLIC_LS_DISCOUNT_CODE to an
   empty string removes both the code and every sentence about it); (b2) NEW, and the
   highest-cost item on this list - confirm "Has a free trial" is OFF on BOTH Lemon Squeezy
   variants. HANDOFF-CONVERSION.md told the owner for months to switch it ON, and the boss
   has just inverted that section (see the #no-trial anchor); if the switch is already on,
   every buyer arrives as status "on_trial", which LIVE in lib/subscription.ts deliberately
   excludes, so the webhook grants nothing, no error is logged, and the single paying path
   fails silently on the person furthest down the funnel. Word this in PRE-FLIGHT.md as a
   check to perform in the dashboard, not an assumption; (c) a legal name and
   contact address for Terms and Privacy (currently a personal Gmail and "Seoul"), and
   support@stydra.xyz forwarding before swapping the address in components/CopyEmail.tsx and
   the policy; (d) the EEA/UK consent strip depends on Vercel's x-vercel-ip-country header -
   verify on the deployed site with /try?region=eu; (e) subtract the owner's own demo and
   lead test runs from the Meta baseline, and note that InitiateCheckout and Purchase report
   the LIST price, about 1.43x what LAUNCH30 actually charges on the first payment;
   (f) whatever the fixer notes below add. Keep the existing blockers (no Facebook Page and
   no verified phone on ad account 943554044723985; merge, push and deploy before ads run;
   the EMQ fbc check).

${fixerNotes}

4. Report the final one-line status of each gate - honest, pasting the failing lines if any
   remain - every fix you applied, a summarized git diff --stat, whether PRE-FLIGHT.md was
   updated, and anything that still needs the boss.

Do NOT commit, stage, stash, or push anything.`, { label: 'gates:all-four', phase: 'Verify', schema: GATE_SCHEMA })

return {
  fixers: ok.map((r) => ({ key: r.key, done: r.done, skipped: r.skipped, notes: r.notes })),
  failed_fixers: fixers.filter((f) => !ok.find((r) => r.key === f.key)).map((f) => f.key),
  i18n_changes: allI18n,
  cross_file_edits: allSkipped,
  i18n_apply: i18nApply,
  i18n_polish: i18nPolish,
  gates: gate,
}
