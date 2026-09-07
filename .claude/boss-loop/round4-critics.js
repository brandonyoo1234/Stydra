export const meta = {
  name: 'boss-loop-round-4-critics',
  description: 'Round 4: twelve read-only adversarial critics in two sequential batches of six, each with a distinct lens, then three independent refuters per finding — a finding survives unless two of them kill it',
  phases: [
    { title: 'Critics A', detail: 'six lenses: fold rerun, regression hunt, money path, truth audit, instrumentation, abandonment' },
    { title: 'Critics B', detail: 'six lenses: cold start, non-English buyer, compliance, edge states, positioning, what-would-you-cut' },
    { title: 'Refute', detail: 'three independent refuters per finding; two kills retire it' },
  ],
}

const FINDINGS_SCHEMA = {
  type: 'object',
  required: ['findings', 'clean_checks', 'lens_notes'],
  properties: {
    findings: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        required: ['severity', 'title', 'evidence', 'cost', 'fix'],
        properties: {
          severity: { type: 'integer', minimum: 1, maximum: 4, description: '4 = costs the sale or breaks a promise for a large share of ad traffic; 3 = costs a measurable share; 2 = costs some; 1 = polish' },
          title: { type: 'string', description: 'one sentence, specific, names the surface' },
          evidence: { type: 'string', description: 'file:line and the exact code or copy. A finding with no file:line is not a finding.' },
          cost: { type: 'string', description: 'what it costs in revenue on a $100 Instagram spend, and roughly how many of the visitors it touches' },
          fix: { type: 'string', description: 'the smallest honest change that removes it' },
        },
      },
    },
    clean_checks: { type: 'array', items: { type: 'string' }, description: 'things you checked in this lens and found genuinely sound — be specific; this is how the boss knows the lens was actually run' },
    lens_notes: { type: 'string', description: 'what this lens could NOT see, and what a harsher critic in this lens would look at next' },
  },
}

const VERDICT_SCHEMA = {
  type: 'object',
  required: ['refuted', 'reason', 'confidence'],
  properties: {
    refuted: { type: 'boolean', description: 'true = this finding is wrong, already fixed, or unreachable for an ad visitor. NOT for findings that are true but small — lower those with severity_correction and leave this false.' },
    reason: { type: 'string', description: 'file:line evidence for the verdict. An assertion with no evidence is not a refutation.' },
    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
    severity_correction: { type: 'integer', minimum: 1, maximum: 4, description: 'if the finding is real but mis-severed, the severity you would give it' },
  },
}

const W = '/Users/brandon/memora/.claude/worktrees/funnel-boss-loop'
const SCRATCH = '/private/tmp/claude-501/-Users-brandon-memora/494a909b-e8a0-4c1d-b33e-053046f6394a/scratchpad'

const ROUND3_SUMMARY = String((args && args.round3_summary) || '(no Round-3 summary supplied)')

const CONTEXT = `
You are a CRITIC on Stydra, an AI study app at stydra.xyz. You are READ-ONLY: you may read,
grep, and run npx tsc/tests, but you may NOT edit, create, delete, commit or stage anything.
If you find yourself wanting to fix something, write the fix into a finding instead.

THE STAKE. The owner is about to spend $100 on Meta/Instagram ads with ~100 users and ZERO
paying customers. The bar he has set, knowing it is unreachable, is: A PAYING USER FOR EVERY
VISIT. Grade against that bar, not against "pretty good for a solo project". Three rounds of
fixes have already landed and two panels of critics have already been run, so the easy
findings are gone. Your job is the third layer: what a world-class conversion consultant, a
hostile competitor, and a refund-seeking buyer would each find after reading the diff.

THE FUNNEL. Instagram ad (vertical video, ~100% mobile) opens in the Instagram in-app
webview - usable viewport about 375x600-700, no Safari, no speech recognition, its own
cookie jar - and lands on stydra.xyz/try?lang=en&utm_source=meta...
-> paste notes -> 6 flashcards streamed with no signup -> signup panel -> /auth -> /claim
(saves the stashed pack) -> /onboarding (username) -> /dashboard -> /upgrade.
Pro is $7.99/mo and Max $24.99/mo, both through Lemon Squeezy. LAUNCH30 takes 30% off the
FIRST payment and is applied automatically (lib/checkout.ts: DISCOUNT_CODE,
DISCOUNT_PERCENT). There is NO free trial - the word "trial" must not appear anywhere, in
any language. The campaign optimizes on the "lead" event, which is a completed anonymous demo.

RULES OF THE PRODUCT, which are also rules for your proposed fixes:
  - NO dark patterns, ever: no fake urgency, no fake scarcity, no invented testimonials or
    social proof, no countdowns, no manufactured deadlines. A fix that needs one is not a fix.
  - Every claim must be literally true of the product TODAY. Every number in copy comes from
    lib/plan.ts or lib/checkout.ts.
  - Owner-only blockers you must not report as defects: the ad account has no Facebook Page
    and no verified phone, so nothing can be published yet; nothing on this branch is
    committed or deployed. See PRE-FLIGHT.md. Those are the owner's to clear.

WORKING TREE: the git worktree at ${W} is the ONLY directory you may read or run commands
in. The checkout at /Users/brandon/memora belongs to another live session - never touch it,
never cd into it. Everything is uncommitted, so "git diff -- <path>" shows the whole of the
last three rounds' work on that path. Scratch notes go in ${SCRATCH}.

TOKEN ECONOMY - previous waves died of context bloat and a usage limit. Hard rules:
  - NEVER read a whole file over 200 lines. grep -n for the symbol, then sed -n 'A,Bp' or
    Read with offset/limit. Max 200 lines per read.
  - Never re-read a file you already have. Keep tool output short.
  - Stay inside your lens. Another critic has every other angle covered.

STANDARD OF EVIDENCE. Every finding carries file:line and the exact code or copy. A finding
that says "the messaging could be stronger" with no line reference will be thrown out by the
refuters and will count against your lens. Sever honestly: 4 means it costs the sale or
breaks a promise for a large share of ad traffic; 3 means it costs a measurable share; 2
means it costs some; 1 is polish. Do not inflate to look thorough - inflated findings are
killed by refuters and make your lens look unrun. Do not deflate either: this is the last
panel before real money moves.

Report FEWER, HARDER findings. Six excellent findings beat twenty soft ones. If your lens
genuinely finds nothing at severity 3 or 4, say so in clean_checks and say what you checked -
that is a valid and valuable result, and it is what a 10/10 funnel looks like from your angle.

WHAT ROUND 3 JUST CHANGED (do not report anything here as "missing" without first checking
the code - it may have landed since this summary was written):
${ROUND3_SUMMARY}

Return ONLY the structured output.
`

const LENSES_A = [
  {
    key: 'fold-rerun',
    prompt: `YOUR LENS: THE 375x600 RERUN. Round 3 claims to have moved /try's primary CTA above the
fold and to have relocated BrowserHint. Verify it by measurement, not by reading the claim.
Walk every screen the ad's visitor sees, in order - /try (empty, mid-stream, with a pack,
sample panel, refusal), /auth, /claim, /onboarding, /dashboard, /upgrade, /pack/[id] - and
for EACH one compute the vertical stack at 375px wide in a 600px viewport from the actual
Tailwind classes in the JSX: what is above the fold, what is below it, and where the single
most important control sits. State your arithmetic (element, class, computed height,
cumulative y) for at least /try and /upgrade so a refuter can check it. Flag: any primary
control below y=600 with a 62px nav; any tap target under 44px; any text under 14px on a
control; any fixed element (the new consent strip, the bottom nav) that covers a control;
any horizontal overflow at 375px; anything that shifts after hydration and moves a button
under a thumb already on its way down.`,
  },
  {
    key: 'regression-hunt',
    prompt: `YOUR LENS: THE REGRESSION HUNTER. Three rounds of fixes landed in one uncommitted diff, and
every one of them is a chance to have broken something that used to work. Run
"git diff --stat" first, then go file by file through the ten largest changed files with
"git diff -- <file>" read in ranges. For each fix, ask: did it half-land (a guard added in
one branch and not its sibling)? did it introduce a hook-order or early-return bug? does a
state it added ever get stuck (a ref that never resets, a latch that outlives its purpose,
an effect with a stale closure)? does it change behaviour for a signed-in user or the owner
that nobody tested? did a scroll/reveal helper get called from a path that can run twice?
did a new consent gate silently kill an event that the campaign needs? Prove each finding by
naming the code path and the state that reaches it. Do NOT report style. Do NOT report
anything a test already pins - check the test first.`,
  },
  {
    key: 'money-path',
    prompt: `YOUR LENS: THE MONEY PATH. From the moment six cards are on a stranger's screen to a
completed Lemon Squeezy charge, count every tap, every page load, every decision, and every
place the thread can be lost. Read app/try/page.tsx's signup panel, app/auth, app/claim,
app/onboarding, app/dashboard, app/signed-in-home.tsx, app/upgrade/page.tsx,
components/UpgradeWall/Nudge/Prompt/LastFreePack, components/CheckoutLink.tsx and
lib/checkout.ts - in ranges. Answer concretely: how many taps from "cards on screen" to
"card entered"? What is the FIRST moment a price is shown, and is the person ready for it?
Is there any path where a person who wants to pay cannot find the way to pay? What happens
to a buyer who lands on /upgrade in the Instagram webview and Lemon Squeezy's checkout opens
where their session is not? What happens on a failed payment, a closed checkout tab, a
double tap on Buy? Is the value delivered before the ask, and is the ask made at the moment
of highest intent or the moment of lowest? Flag every step whose removal would not cost the
product anything true.`,
  },
  {
    key: 'truth-audit',
    prompt: `YOUR LENS: THE TRUTH AUDITOR. Every user-visible claim must be literally true of the
product today, and the ones that sell must be provable. Sweep: lib/i18n/dictionaries/en.ts
(grep by namespace - growth.*, landing.*, upgrade.*, auth.*, home.*, pack.*, voiceTutor.* -
never cat it), app/terms/page.tsx and app/privacy/page.tsx (grep by section), and every
number in copy against lib/plan.ts and lib/checkout.ts. Flag: any absolute ("never", "only",
"always", "all", "nowhere") the product contradicts elsewhere; any feature named in a
free-plan promise that is behind a paywall; any number that does not come from a constant;
any claim about privacy or storage the code does not implement; any promise the two legal
documents make that the app does not keep, or that they make differently from each other;
any capability sold to a browser that cannot run it. Then the second half of the lens, which
is harder: which selling claim is TRUE but UNPROVABLE to a stranger in 10 seconds, and what
true evidence exists in the product that is not being shown? Check whether any test pins each
claim you flag - an unpinned claim is one deploy from becoming a lie.`,
  },
  {
    key: 'instrumentation',
    prompt: `YOUR LENS: CAN THE $100 ACTUALLY BE MEASURED? A campaign that optimizes on "lead" learns
from the events it receives, so a missing, duplicated, mistimed or unattributed event is
money burned at the auction, not just a reporting gap. Read lib/funnel.ts, lib/pixel-boot.ts,
lib/capi.ts, lib/attribution.ts, app/api/events/route.ts, db/funnel-events.sql and every
useFunnelOnce call site (grep -rn useFunnelOnce app components) - in ranges. Answer: does
every funnel step have exactly one event, fired exactly once, at the moment it actually
happened? Is any event fired for the owner, a crawler, a signed-in user or the canned sample
- inflating a denominator or teaching the auction the wrong thing? Does every event that
Meta receives carry the identifiers that make Event Match Quality (fbp, fbc, hashed email,
external_id, click time, IP, user agent)? Does the pixel event and the CAPI event for the
same action deduplicate on event_id? Does the new consent gate silently drop events for a
region the ads target, and does the ad set's geography actually overlap the region it gates?
Does the DB constraint list accept every event name the code now sends? What is the one
event whose absence would make the campaign optimize toward the wrong person?`,
  },
  {
    key: 'abandonment',
    prompt: `YOUR LENS: TEN PEOPLE WHO LEAVE. Invent ten concrete, specific visitors the ad would
actually reach - a 16-year-old with a biology exam tomorrow on a 3-year-old Android, a
university student with a 40-page PDF, someone who taps the ad by accident, someone who has
already used the demo once, someone whose parent controls the payment card, a Hindi speaker
who taps an English ad, someone at 1am on hotel wifi, a teacher evaluating it for a class, a
sceptic who reads the privacy policy first, someone who wants to pay right now and skip the
demo. Walk each one through the ACTUAL code path they hit, and name the EXACT line - file
and line number - where they leave, and what the product could truthfully have said or done
one line earlier to keep them. Then rank the ten by how much revenue each costs on a $100
spend. Only report the ones whose loss is caused by something the code or copy does; do not
report people who simply were not interested. This lens is where the best finding of the
round usually is: the visitor who is losable and was not lost by anything necessary.`,
  },
]

const LENSES_B = [
  {
    key: 'cold-start',
    prompt: `YOUR LENS: THE COLD START ON A REAL PHONE. The ad's visitor arrives with an empty cache,
on mobile data, in a webview that may be memory-constrained and may have localStorage
disabled or partitioned. Read next.config, app/layout.tsx, app/loading-wrapper.tsx,
lib/pixel-boot.ts, app/try/page.tsx's imports, lib/demo-pack.ts, lib/i18n/* loading, and the
last build's route table (run "npm run build 2>&1 | tail -60" ONCE if nobody else is building
- otherwise reason from the imports). Answer: what is downloaded and parsed before the first
paint of /try, in bytes, and what of it is not needed to paste notes? What blocks the first
render? How long until the textarea is usable on a slow 4G first visit? Which of the eager
imports on this page are only needed after the button is pressed? What happens when
localStorage throws (private mode, blocked cookies) - does the stash, the auth hint, the
consent read, or the anon quota crash the page or silently break the funnel? What happens
when the streaming response stalls mid-pack, or the tab is backgrounded by a notification
for 30 seconds mid-stream? What happens on a 2x-tap of the primary button? Quantify
everything you can and name the file:line for each.`,
  },
  {
    key: 'non-english',
    prompt: `YOUR LENS: THE NON-ENGLISH BUYER. Nine locales exist besides English, one ad set targets
Hindi speakers, and a Sinhala influencer is part of the plan - so a broken locale is not
cosmetic, it is a market. Grep (never cat) the growth.*, landing.*, upgrade.*, auth.* and
consent.* namespaces in lib/i18n/dictionaries/{hi,si,es,pt,ko,ja,zh,fr,de}.ts and compare
them against en.ts. Flag: any string still in English inside a translated file; any
placeholder that differs from English or is missing; any register slip (tu/vous, formal vs
informal) inconsistent with the rest of that file; any word meaning "trial" in any language;
any machine-translation artefact or ungrammatical sentence a native speaker would notice in
the first screen; any price or number formatted wrongly for the locale; any claim that is
true in English and false in translation. Then the path itself: does ?lang=xx survive the
whole funnel to checkout? Does the canned demo pack match the sample notes shown in that
locale? Does Lemon Squeezy present the price in a currency the visitor can pay in, and does
any copy promise otherwise? Quote the offending line in both languages.`,
  },
  {
    key: 'compliance',
    prompt: `YOUR LENS: THE HOSTILE COMPLIANCE REVIEW. Three separate reviewers are looking at this and
each can end the campaign: (1) Meta's ad review, which rejects landing pages that mismatch
the ad, that make unsubstantiated claims, that use personal-attribute language, or whose
data practices contradict their Business Tools terms; (2) a data-protection regulator
reading app/privacy/page.tsx and app/terms/page.tsx against what proxy.ts, lib/pixel-boot.ts,
lib/capi.ts and lib/funnel.ts actually do; (3) a buyer's card issuer processing a chargeback,
reading what was promised at the moment the card was entered. Read the two documents by
section (grep, never cat) and the consent code in ranges. Flag every place the documents and
the code disagree, every place the checkout promise and the Terms disagree, every consent or
opt-out the policy grants that the code does not honour, every piece of data sent to Meta
that the policy does not disclose, and every claim in ad-facing copy that a reviewer would
call unsubstantiated. Also: is the seller identifiable enough for a $24.99/month
subscription, and does the refund promise have a mechanism a buyer can actually use? Cite
the document section AND the code line for each.`,
  },
  {
    key: 'edge-states',
    prompt: `YOUR LENS: EVERY PATH THAT IS NOT THE HAPPY ONE. The happy path has been polished three
times; the money leaks out of the others. Enumerate and walk, in code: the second visit
(anon quota spent - lib/anon-quota.ts, the stydra_try cookie); the refused demo; the AI
outage mid-stream; a dropped stream that delivers 2 cards instead of 6; the visitor who
signs in with an EXISTING account to claim; the shared phone (two accounts, one stash); the
back button from every page the funnel replaces (/claim, /onboarding both router.replace);
a signed-in user who taps the ad; the owner tapping his own ad; a deep link straight to
/upgrade or /pack/<id> with no session; an expired or reused magic link; a claim that
succeeds but whose profile write races the Lemon Squeezy webhook (see AGENTS.md on
saveProfile and PGRST116); a checkout that completes while the tab is closed; a subscription
that is already Max being offered Max. For each, name the file:line reached and what the
person is actually told. Flag every one where the product says something false, says nothing,
or offers a control that cannot work. AGENTS.md's profiles section names a failure mode that
reads as an unsubscribed account - verify that path specifically.`,
  },
  {
    key: 'positioning',
    prompt: `YOUR LENS: WHY WOULD THIS PERSON PAY $7.99? Quizlet, Anki and ChatGPT are free or already
paid for, and the visitor knows it. Read the ad-facing copy (growth.* and landing.* in en.ts,
by namespace), META-ADS-BATCH-1.md and stydra-marketing-brief.md for what the ads promise,
app/upgrade/page.tsx's plan tables, and lib/plan.ts for what each plan actually is. Answer:
what is the ONE thing this product does that the free alternative does not, is it stated
anywhere the ad's visitor will see it, and is it stated in the first screen or the fourth?
Does the ad's promise match the landing page's first sentence closely enough that a visitor
knows they arrived in the right place (message match)? What is the free plan's ceiling, does
the product ever make that ceiling felt at a moment the person cares, and does it do so
honestly? Is the Pro/Max split legible in three seconds, and is Pro's price anchored against
anything real? Is there any moment in the funnel where a person who has just felt the product
work is asked to pay, or does every ask arrive at a moment of no momentum? Name the strongest
TRUE claim available to this product that the funnel is currently not making anywhere.`,
  },
  {
    key: 'what-would-you-cut',
    prompt: `YOUR LENS: THE OWNER'S $100. You are the harshest lens and the last one. Assume everything
else in this panel gets fixed. Answer, with evidence, the only question that matters: on 500
clicks at ~$0.20, does this funnel produce a paying user, and what is the single highest-
leverage thing standing between it and the second one? Take the whole funnel as a system:
read the entry copy, the demo, the signup panel, the first pack, and the upgrade surfaces -
in ranges - and judge the SHAPE, not the details. Then produce (a) the one change with the
largest expected revenue per dollar of effort that is NOT already in the plan, (b) everything
in the funnel that could be DELETED with no loss - every screen, field, sentence and control
that exists for the builder's comfort rather than the buyer's decision, (c) the honest
counter-case: where has three rounds of "no dark patterns, every claim literally true" made
the funnel so careful that it no longer sells - a true claim stated so defensively that it
persuades nobody, a hedge that reads as weakness, a promise softened past the point of
meaning anything. That last part is a real failure mode and no other lens is looking for it.
Report (c) as findings too, with the exact strings, and with rewrites that are still 100%
true.`,
  },
]

// ── One batch per launch ───────────────────────────────────────────────────
//
// Twelve critics in one run is not a wave anybody can size in advance: the
// refute stage fans out to findings x 3, so six extra lenses is not six extra
// agents but potentially a hundred. That shape is what killed Round 3's first
// wave against the five-hour limit. So a launch is one batch of six. The boss
// reads batch A's survivors, then relaunches with batch: 'B' and A's titles, so
// B still knows what not to re-report.

const BATCH = String((args && args.batch) || 'A').toUpperCase()
const LENSES = BATCH === 'B' ? LENSES_B : LENSES_A
const PHASE = BATCH === 'B' ? 'Critics B' : 'Critics A'
const PRIOR = String((args && args.a_titles) || '')

phase(PHASE)
const batch = (await parallel(LENSES.map((l) => () => agent(
  CONTEXT + '\n' + l.prompt +
  `\n\nNote file: ${SCRATCH}/critic-${l.key}.md - append one line per surface you finish, so a killed copy of you can resume rather than restart.` +
  (PRIOR
    ? `\n\nSIX OTHER CRITICS HAVE ALREADY REPORTED. Do NOT re-report any of these; if your
lens sees one of them differently, say so in lens_notes rather than filing it again. Your
value is what they could not see from their angle:\n${PRIOR}`
    : ''),
  { label: 'critic:' + l.key, phase: PHASE, schema: FINDINGS_SCHEMA, model: 'opus' },
)))).map((r, i) => ({ lens: LENSES[i].key, r }))

// A cap that nobody is told about reads as "we looked at everything". The
// schema stops a lens at eight findings; this says out loud when one hit it, so
// the boss knows that lens has more to give and can rerun it alone.
for (const { lens, r } of batch) {
  if (r && r.findings && r.findings.length >= 8) log('lens ' + lens + ' filled its 8-finding cap — it likely has more')
}

const all = batch.flatMap(({ lens, r }) => ((r && r.findings) || []).map((f) => ({ ...f, lens })))
log('Batch ' + BATCH + ': ' + all.length + ' findings from ' + batch.filter((b) => b.r).length + '/' + LENSES.length + ' lenses')

// ── Refute: three independent lenses per finding, two kills retire it ──────

phase('Refute')

const REFUTER_LENSES = [
  {
    key: 'reproduce',
    ask: `Does this actually happen? Reach the claimed code path yourself: read the file at the
cited line and the branches that lead to it, and establish whether a real visitor on the
described device and state hits it. Refute if the cited line does not say what the finding
says, if the path is unreachable, if a guard elsewhere already prevents it, or if the finding
describes an intention rather than a behaviour.`,
  },
  {
    key: 'already-fixed',
    ask: `Is this already handled? Three rounds of uncommitted fixes are in this tree, so a critic
reading stale code or a stale summary can report work that has landed. Check the CURRENT
source at the cited path (git diff -- <file>, read in ranges), the tests that pin it
(grep -ln for the path under tests/), and any sibling guard. Refute if the current code
already does what the fix asks, or if a test already enforces it.`,
  },
  {
    key: 'revenue',
    ask: `Is the money story true, and is the proposed fix legitimate?

You may refute on exactly three grounds. (1) The revenue claim is not supported by how this
funnel actually works - the finding invents a cost, or attributes to this defect a loss that
something else on the path already causes. (2) The path is not merely rare but UNREACHABLE for
an Instagram ad visitor - not "few people take it", but "no one arriving from this ad can get
there", which you must show from the code. (3) The proposed fix requires a dark pattern, a
claim that is not literally true of the product today, or a number not sourced from
lib/plan.ts or lib/checkout.ts - a fix that would make the product lie refutes its finding.

You may NOT refute a true finding for being small. If the defect is real and reachable but you
think it costs less than claimed, that is severity_correction, and the finding survives at the
lower number. "Low impact" is a measurement, not a defence.`,
  },
]

const REFUTER_BASE = `
You are an ADVERSARIAL REFUTER on Stydra, working in the git worktree at ${W} - the ONLY
directory you may read or run commands in; /Users/brandon/memora belongs to another session.
You are READ-ONLY: no edits, no commits, no staging.

Twelve critics have filed findings against this funnel before the owner spends $100 on
Instagram ads. Your job is to KILL this one. You are not a second opinion and not a judge -
you are the defence, and the finding survives only if you cannot honestly refute it. Default
to refuted=true when the evidence is thin, when the cited line does not say what the finding
claims, or when you cannot reach the path. But refuting a real defect costs the owner money,
so refute with evidence, never with an opinion: every verdict cites file:line.

ONE THING YOU MAY NEVER DO: kill a finding for being minor. A defect that is real, reachable
and correctly cited SURVIVES, however small you judge it. If you think its severity is
overstated, lower it with severity_correction and leave refuted=false. Killing true findings
for smallness is how a funnel gets scored 10/10 while still losing the owner money, and this
round exists precisely to stop that.

TOKEN ECONOMY: grep -n first, then read at most 200 lines around the hit. Never cat a large
file. Answer the one finding you were given and stop.
`

const verdicts = await parallel(all.map((f, i) => () =>
  parallel(REFUTER_LENSES.map((rl) => () => agent(
    REFUTER_BASE + `\nYOUR REFUTATION LENS: ${rl.ask}\n\nTHE FINDING (lens: ${f.lens}, claimed severity ${f.severity}):\nTITLE: ${f.title}\nEVIDENCE: ${f.evidence}\nCLAIMED COST: ${f.cost}\nPROPOSED FIX: ${f.fix}`,
    { label: 'refute:' + rl.key + ':' + i, phase: 'Refute', schema: VERDICT_SCHEMA },
  )))
    .then((vs) => {
      const live = vs.filter(Boolean)
      const kills = live.filter((v) => v.refuted).length
      const corrections = live.map((v) => v.severity_correction).filter((s) => typeof s === 'number')
      return {
        ...f,
        survives: kills < 2 && live.length > 0,
        kills,
        refuters_answered: live.length,
        // Two refuters must agree to retire a finding; a lone kill only annotates it.
        severity_final: corrections.length >= 2 ? Math.min(f.severity, Math.max(...corrections)) : f.severity,
        verdicts: live.map((v) => ({ refuted: v.refuted, confidence: v.confidence, reason: v.reason })),
      }
    })))

const judged = verdicts.filter(Boolean)
const survivors = judged.filter((v) => v.survives)
const killed = judged.filter((v) => !v.survives)
const bySev = (n) => survivors.filter((s) => s.severity_final === n).length
log('Refuted: ' + killed.length + ' of ' + judged.length + ' findings killed. Survivors by severity — 4:' + bySev(4) + ' 3:' + bySev(3) + ' 2:' + bySev(2) + ' 1:' + bySev(1))

return {
  counts: { batch: BATCH, filed: all.length, judged: judged.length, survived: survivors.length, killed: killed.length, sev4: bySev(4), sev3: bySev(3), sev2: bySev(2), sev1: bySev(1) },
  survivors: survivors.sort((a, b) => b.severity_final - a.severity_final),
  killed: killed.map((k) => ({ lens: k.lens, severity: k.severity, title: k.title, kills: k.kills })),
  lens_reports: batch.map(({ lens, r }) => ({ lens, clean_checks: (r && r.clean_checks) || null, lens_notes: (r && r.lens_notes) || '(agent died)' })),
  dead_lenses: batch.filter(({ r }) => !r).map(({ lens }) => lens),
}
