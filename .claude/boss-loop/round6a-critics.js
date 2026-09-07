export const meta = {
  name: 'boss-loop-round-6a-critics',
  description: 'Round 6a: six hostile-BUYER critics read the funnel for whether it earns money, and every finding they file is pipelined straight into three adversarial refuters',
  phases: [
    { title: 'Critique', detail: 'six read-only critics, one lens each, at most three findings apiece' },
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
  { key: 'skeptic', ask: `You are a student who has already been burned by three AI study apps that produced
confident nonsense. You do not believe this one either. Walk the funnel from the advert to the
checkout and find the places where THIS product fails to earn belief: a claim with nothing
behind it, an output the student cannot check, a moment where the app asks for trust it has
not earned yet. The question is not "is it true" - the truth audit already ran. The question is
"why would anyone BELIEVE it", and what in the code or the copy could make them.` },

  { key: 'price-objector', ask: `$7.99 a month is real money to a student, and $24.99 is a lot of money.
Read every screen between the advert and the checkout as someone doing that arithmetic. Where
does the value case actually fail? Find the specific places where the app charges before it has
demonstrated worth, where the price appears without the reason for it, where the free plan is
generous enough that Pro answers no question the student is asking, or where Max cannot be told
apart from Pro. Read lib/plan.ts's tables and say what the money buys.` },

  { key: 'comparison', ask: `The student already has Anki, Quizlet and a free chatbot open in other tabs.
Read lib/comparison.ts and the pricing surfaces, then find every place Stydra loses that
comparison or fails to make it. Where does the app claim an advantage that a free tool also
has? Where does it have a genuine advantage and fail to say so at the moment of decision? Where
would this student correctly conclude the free chatbot is enough?` },

  { key: 'ninety-seconds', ask: `Simulate the first ninety seconds after the advert is tapped, second by
second, on a 375x600 webview on a slow cellular connection. Read the actual render path:
what paints first, what blocks, what shifts, what the thumb can reach without scrolling, how
long the six cards take to stream and what is on screen while they do. Find the specific
places that cost SECONDS or cost a scroll at a moment the visitor has not yet committed. Cite
the code that causes each delay, not just the screen it appears on.` },

  { key: 'day-two', ask: `A sale is worth $7.99 once and worth much more if the student is still there in
a month, so retention is what makes this advert affordable. Read what happens on day 2 and day
7 for someone who signed up from the advert and did not pay: what brings them back, what they
find, whether anything they built survives, whether the reminder mail is any good, and whether
the app ever asks for the sale a second time. Find the specific gaps that make a returning
student churn silently.` },

  { key: 'payment-failure', ask: `Follow the money through its failure modes, in code. What does the student
see and what does the database hold when: the card is declined at Lemon Squeezy; the webhook
arrives late, twice, or never; the visitor abandons the checkout tab and comes back; the
subscription renews; the payment succeeds but the browser never returns. Read lib/purchase.ts,
lib/checkout.ts, the webhook route and the plan-polling on the screens. Find the places where a
student who INTENDED to pay ends up not paying, or pays and does not get the plan.` },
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
log('Round 6a: ' + LENSES.length + ' hostile-buyer critics, at most three findings each, refuted as they arrive.')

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
