export const meta = {
  name: 'boss-loop-round-6b-critics',
  description: 'Round 6b: six MACHINE critics attack the measurement, the webview, the concurrency, the uploads and the paywall, each finding pipelined into three adversarial refuters',
  phases: [
    { title: 'Critique', detail: 'six read-only machine critics, one lens each, at most three findings apiece' },
    { title: 'Refute', detail: 'three refuters per finding; two kills retire it, fewer than two answers leaves it unjudged' },
  ],
}

const W = '/Users/brandon/memora/.claude/worktrees/funnel-boss-loop'

const CONTEXT = `
You are working in the git worktree at ${W}. That is the ONLY directory you may read or run
commands in: /Users/brandon/memora belongs to another live session, so never read it, never
write it, never cd into it. Use absolute paths - the shell's cwd does not reliably persist.

YOU ARE READ-ONLY. No edits, no commits, no staging, no stashing. If you catch yourself about
to write a file, stop: your output is a report, not a change.

THE FUNNEL. An Instagram advert, vertical video, ~100% mobile, opening in Instagram's in-app
webview at a usable viewport near 375x600, landing on /try?lang=en&utm_source=meta. Paste
notes, six flashcards stream with no signup, then a signup panel, /auth, /claim, /onboarding,
/dashboard, /upgrade. Pro is $7.99/mo and Max $24.99/mo through Lemon Squeezy. LAUNCH30 takes
30% off the first payment and is applied automatically. The campaign optimises on the "lead"
event, a completed anonymous demo. The owner has about a hundred accounts and NOT ONE has ever
paid. He is about to spend $100.

FACTS ALREADY ESTABLISHED - rely on these, do not re-derive them, do not file findings that
contradict them without evidence:
- There is NO free trial and never has been. All trial lengths in lib/plan.ts have been zero
  since 2026-08-24. A fix that writes the word "trial" is not a fix.
- Supabase Auth "Confirm email" is OFF for paid traffic (META-ADS-RUNBOOK.md:86). A signup
  from the advert returns a live session immediately, so a finding premised on the visitor
  completing an email round trip is working from a false premise.
- No dark patterns are available to you as a fix: no fake urgency, no fake scarcity, no
  invented testimonials, no countdowns. Every claim must be literally true of the product
  today, and every number in copy must come from lib/plan.ts or lib/checkout.ts.
- The tree carries several rounds of UNCOMMITTED fixes on top of commit e274dd7, so
  "git diff" is NOT a view of recent work and HEAD is NOT what runs. Read the working tree.

ALREADY KNOWN AND OPEN - do NOT refile these, they are on the boss's list already:
  (a) ANON_IP_SALT is unset, so lib/anon-quota.ts falls back to a public string literal and
      anon_try_usage.ip_hash is walkable. Owner action, a Vercel environment variable.
  (b) Nothing purges pre-sign-in measurement rows. The privacy notice truthfully says so.
  (c) Closing an account does not cancel the Lemon Squeezy subscription. Both documents now
      warn about it; the behaviour is unchanged and the repair is a product decision.
  (d) tests/try-message-match.test.ts's "no locale offers a trial" guard reads only
      growth.try and matches only four Latin substrings, so it is blind to landing.pricing
      and to every non-Latin script.
  (e) errors.quotaSolveFree hard-codes 40 in all ten dictionaries instead of interpolating
      PLAN_SOLVE_QUOTA.
  (f) app/api/cron/reminders/route.ts falls back to DEFAULT_LOCALE for profiles whose
      language is null, which is every account created before this week. Needs a SQL backfill.
  (g) components/InstallPrompt.tsx is fixed-positioned with no layout reserve.
  (h) app/terms/page.tsx section 16's survival list does not include section 5.
And these ten, filed this morning by the buyer-lens critics and already through three
adversarial refuters each - they are on the fix list, so refiling one wastes your findings:
  (i) The daily reminder — the product's only outbound channel — cannot reach an account created by the advert, because /claim writes a pack and no card_progress row, and the cron mails nobody with zero cards due.
  (j) The sentence that buys the signup promises "a study guide" and both save paths insert study_guide: [] — the promise is never kept on the pack it was made about
  (k) "See it work on sample notes" runs no model — it replays a hand-written pack on a timer tuned to imitate a stream, and the disclosure only covers the notes, not the cards
  (l) Pro's entire pitch is an AI tutor that no free account can ever see, while the free plan's one giveaway is the call lib/plan.ts itself calls the most expensive and least retentive in the app
  (m) /try's single price sentence — the only commercial copy the advert's traffic ever reads — sells Pro as overflow capacity for a free plan a student will never overflow
  (n) revealPanel() scrolls five of the six flashcards off screen at the exact instant the signup ask appears, and no answer has ever been revealed, so the proof is gone when the ask lands.
  (o) The reveal scroll is clamped by a document that is still too short and never re-runs, so four of the six promised cards stream in entirely off screen.
  (p) REMINDER_ACTIVE_WITHIN_DAYS=14 is live in production and has no floor, so a student who studies and then goes quiet for fifteen days is permanently unreachable — the only thing that could bring them back is the mail it stops.
  (q) The post-checkout plan poll is armed by a single-use sessionStorage token that the root layout takes first, so the screen that took the money never re-reads the plan and keeps a live buy button in front of somebody who has just paid.
  (r) profiles.customer_portal_url stores Lemon Squeezy's 24-hour signed portal link and serves it forever, so the "cancel any time" control and the only Pro-to-Max path are dead a day after purchase.
A finding that is a NEW and SPECIFIC instance of one of these classes is welcome; a finding
that restates one of them is noise and will be thrown away.

TOKEN ECONOMY, and it is not optional - an earlier wave died to a usage limit and landed
nothing. grep -n first, then read at most 200 lines around the hit. NEVER cat a large file:
app/try/page.tsx and app/pack/[id]/page.tsx are both over 1500 lines and
lib/i18n/dictionaries/en.ts is over 1700.
`

const FINDING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['findings'],
  properties: {
    findings: {
      type: 'array', maxItems: 3,
      description: 'AT MOST THREE. Your three best, not everything you saw. A weak fourth dilutes the three.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'severity', 'evidence', 'cost', 'fix'],
        properties: {
          title: { type: 'string', description: 'One sentence naming the defect, specific enough that someone could find it from the title alone.' },
          severity: { type: 'number', description: '1-4. 4 = the advert cannot convert at all while this stands. 3 = it costs a large share of conversions. 2 = it costs some. 1 = real but small.' },
          evidence: { type: 'string', description: 'file:line, and what that line actually says. A finding without a line number is not a finding. Max 1200 chars.' },
          cost: { type: 'string', description: 'What it costs in money, in the terms of THIS funnel: which visitor, at which step, stops doing what.' },
          fix: { type: 'string', description: 'What you would change, specifically enough to hand to a fixer. Must not require a dark pattern or an untrue claim.' },
        },
      },
    },
  },
}

const LENSES = [
  { key: 'pixel', ask: `You are auditing the MEASUREMENT, because a campaign that cannot learn burns $100 and
teaches Meta nothing. Read lib/pixel.ts, lib/pixel-boot.ts, lib/use-funnel.ts, app/api/capi/route.ts and
lib/checkout.ts together. For each event the funnel fires - PageView, Lead, InitiateCheckout, Purchase -
establish: does it fire exactly once, does the browser event and the server event carry the SAME event_id
so Meta deduplicates them, do the match keys (_fbp, _fbc, external_id, hashed email) actually reach the
server, and is the value correct. Find the specific places where an event is lost, doubled, unmatched, or
carries a number that disagrees with what the buyer paid. Cite file:line for each.` },

  { key: 'webview', ask: `Instagram's in-app webview is where 100% of this traffic lands, and it is not Safari.
No address bar, no back to the previous webview, a session that does not follow the visitor into the system
browser, aggressive storage partitioning, and a viewport near 375x600 whose bottom is eaten by the browser
chrome. grep the tree for target="_blank", window.open, window.location assignments to external hosts,
downloads, clipboard writes, file inputs, camera or microphone use, PWA install prompts, and anything
depending on localStorage or sessionStorage surviving a navigation. Find what BREAKS specifically in that
browser and not in yours. components/CheckoutLink.tsx and components/NewTabLink.tsx already handle this
correctly - read them to learn the established pattern, then find who does NOT follow it.` },

  { key: 'races', ask: `A student on cellular double-taps, backgrounds the app mid-request, and retries when
nothing happens. Find the concurrency defects that cost money or corrupt state: buttons that can be pressed
twice and submit twice, requests with no in-flight guard, state written from a response that arrived after a
newer one, an abandoned stream that keeps consuming quota, quota decremented before the work succeeds or
never decremented when it fails, a component that unmounts while a fetch is live. Read the actual handlers -
app/try/page.tsx's generate path, the claim path, the checkout path - in ranges. Say for each what the
visitor sees and what the database ends up holding.` },

  { key: 'uploads', ask: `The demo's input box is the first thing the advert's visitor touches, and it is the
first thing that can reject them. Work out exactly what happens for: an empty paste, three words, an entire
textbook pasted at once, a PDF that is all images, a corrupt or password-protected file, a file just over the
size cap, a language the model handles badly, and emoji or right-to-left text. Read the size caps, the
extractors under lib/, the validation and every error message the visitor can be shown. Find the inputs that
produce a dead end, a confusing message, or a silent failure at the one moment the visitor has not yet
committed anything.` },

  { key: 'hundred', ask: `The owner has about a hundred accounts and not one has ever paid. Take that as a
measurement, not a mood, and find what in the CODE explains it. Read the paths those accounts actually
travelled - dashboard, pack, review, the quota walls, the upgrade prompts - and find where a real user who
liked the product would still never arrive at a checkout. Where is the upgrade ask absent at the moment of
desire? Where does a free account run happily forever without meeting a wall? Where does a wall appear as
an error rather than as an offer? Cite the code, not the theory.` },

  { key: 'adversary', ask: `Someone wants Pro without paying, and someone else wants to run the owner's AI
budget up. Read the enforcement, not the UI: lib/rate-limit.ts, lib/plan.ts, lib/anon-quota.ts, the API routes
that call an AI provider, and the auth checks on each. Find where a plan gate is enforced only in the client,
where a quota can be reset or side-stepped, where an unauthenticated or free caller reaches a paid model,
where a limit counts the wrong thing, and where an abuser can cost real money per request. Every finding
must name the route and the line that fails to check.` },
]

const CRITIC_BASE = CONTEXT + `
You are a CRITIC. Twelve of you read this funnel with a different lens each, and yours is
below. Round 4's critics asked whether the code was CORRECT. Yours asks the harder question,
and the one the owner actually asked: does this funnel EARN MONEY, and if not, where does the
money leak out?

The bar is deliberately brutal. The owner's stated goal is a paying user for every visit. He
knows it is unreachable; he set it anyway, and told me every round must be harsher than the
last. So do not hand back a tidy list of small things. Find the defects that are worth real
money, prove them from the source with file:line, and say what each one costs in the terms of
this funnel.

Three findings at most. Three real ones beat eight padded ones - a weak finding wastes three
refuters and dilutes the two good ones next to it. If you can only honestly justify one, file
one. Every finding must cite a line you have actually read.
`

const VERDICT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['refuted', 'reason', 'confidence'],
  properties: {
    refuted: { type: 'boolean', description: 'true = this finding is wrong, already fixed, or unreachable for an ad visitor. NOT for findings that are true but small - lower those with severity_correction and leave this false.' },
    reason: { type: 'string', description: 'Your verdict with file:line evidence. Max 900 chars.' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    severity_correction: { type: 'number', description: 'Optional 1-4. The severity you believe is right, if you think the claim is overstated but true.' },
  },
}

const REFUTER_LENSES = [
  { key: 'reproduce', ask: `Does this actually happen? Reach the claimed code path yourself: read the file at
the cited line and the branches that lead to it, and establish whether a real visitor on the
described device and state hits it. Refute if the cited line does not say what the finding
says, if the path is unreachable, if a guard elsewhere already prevents it, or if the finding
describes an intention rather than a behaviour.` },

  { key: 'already-fixed', ask: `Is this already handled? Several rounds of UNCOMMITTED fixes are in this
tree, so a critic reading stale code, a stale document or HEAD can report work that has landed.
Check the CURRENT working tree at the cited path (read in ranges, never cat), the tests that
pin it (grep -ln for the path under tests/), and any sibling guard. Refute if the current code
already does what the fix asks, or if a test already enforces it.` },

  { key: 'revenue', ask: `Is the money story true, and is the proposed fix legitimate?

You may refute on exactly three grounds. (1) The revenue claim is not supported by how this
funnel actually works - the finding invents a cost, or attributes to this defect a loss that
something else on the path already causes. (2) The path is not merely rare but UNREACHABLE for
an Instagram advert visitor - not "few people take it" but "no one arriving from this advert
can get there", which you must show from the code. (3) The proposed fix requires a dark
pattern, a claim that is not literally true of the product today, or a number not sourced from
lib/plan.ts or lib/checkout.ts - a fix that would make the product lie refutes its finding.

You may NOT refute a true finding for being small. If the defect is real and reachable but you
think it costs less than claimed, that is severity_correction, and the finding survives at the
lower number. "Low impact" is a measurement, not a defence.` },
]

const REFUTER_BASE = CONTEXT + `
You are an ADVERSARIAL REFUTER. A critic has just filed the finding below and your job is to
KILL it. You are not a second opinion and not a judge - you are the defence, and the finding
survives only if you cannot honestly refute it. Default to refuted=true when the evidence is
thin, when the cited line does not say what the finding claims, or when you cannot reach the
path. But refuting a real defect costs the owner money, so refute with evidence, never with an
opinion: every verdict cites file:line.

ONE THING YOU MAY NEVER DO: kill a finding for being minor. A defect that is real, reachable
and correctly cited SURVIVES, however small you judge it. If you think its severity is
overstated, lower it with severity_correction and leave refuted=false. Killing true findings
for smallness is how a funnel gets scored 10/10 while still losing the owner money.

Answer the one finding you were given and stop.
`

phase('Critique')
log('Round 6b: ' + LENSES.length + ' machine critics, at most three findings each, refuted as they arrive.')

const judged = await pipeline(
  LENSES,
  (lens) => agent(CRITIC_BASE + `\nYOUR LENS: ${lens.ask}`,
    { label: 'critic:' + lens.key, phase: 'Critique', schema: FINDING_SCHEMA }),
  (report, lens) => parallel(((report && report.findings) || []).map((f, i) => () =>
    parallel(REFUTER_LENSES.map((rl) => () => agent(
      REFUTER_BASE + `\nYOUR REFUTATION LENS: ${rl.ask}\n\nTHE FINDING (lens: ${lens.key}, claimed severity ${f.severity}):\nTITLE: ${f.title}\nEVIDENCE: ${f.evidence}\nCLAIMED COST: ${f.cost}\nPROPOSED FIX: ${f.fix}`,
      { label: 'refute:' + rl.key + ':' + lens.key + (i + 1), phase: 'Refute', schema: VERDICT_SCHEMA },
    )))
      .then((vs) => {
        const live = vs.filter(Boolean)
        const kills = live.filter((v) => v.refuted).length
        const corr = live.map((v) => v.severity_correction).filter((n) => typeof n === 'number')
        // Three-way, never two. A finding whose refuters all died is UNJUDGED,
        // not killed - counting those as killed is the scoring bug that let
        // Round 4 discard 22 findings nobody had actually looked at.
        const answered = live.length >= 2
        return {
          id: lens.key + (i + 1), lens: lens.key,
          severity: f.severity, title: f.title, evidence: f.evidence, cost: f.cost, fix: f.fix,
          verdict: !answered ? 'unjudged' : kills >= 2 ? 'killed' : 'survives',
          kills, refuters_answered: live.length,
          severity_final: corr.length >= 2 ? Math.min(f.severity, Math.max(...corr)) : f.severity,
          verdicts: live.map((v) => ({ refuted: v.refuted, confidence: v.confidence, reason: v.reason })),
        }
      })))
)

const all = judged.filter(Boolean).flat().filter(Boolean)
const survivors = all.filter((v) => v.verdict === 'survives')
const killed = all.filter((v) => v.verdict === 'killed')
const unjudged = all.filter((v) => v.verdict === 'unjudged')
const bySev = (n) => survivors.filter((s) => s.severity_final === n).length
const deadCritics = LENSES.filter((l, i) => !judged[i]).map((l) => l.key)

log('Filed ' + all.length + '. Survived ' + survivors.length + ', killed ' + killed.length + ', UNJUDGED ' + unjudged.length +
    '. Survivors by severity — 4:' + bySev(4) + ' 3:' + bySev(3) + ' 2:' + bySev(2) + ' 1:' + bySev(1))
if (unjudged.length) log('UNJUDGED (fewer than two refuters answered — these are NOT killed): ' + unjudged.map((u) => u.id).join(' '))
if (deadCritics.length) log('CRITICS THAT RETURNED NOTHING: ' + deadCritics.join(', '))

return {
  counts: { filed: all.length, survived: survivors.length, killed: killed.length, unjudged: unjudged.length,
            sev4: bySev(4), sev3: bySev(3), sev2: bySev(2), sev1: bySev(1) },
  dead_critics: deadCritics,
  survivors: survivors.sort((a, b) => b.severity_final - a.severity_final),
  unjudged,
  killed: killed.map((k) => ({ id: k.id, severity: k.severity, title: k.title, kills: k.kills, why: k.verdicts.filter((v) => v.refuted).map((v) => v.reason).join(' || ').slice(0, 600) })),
}
