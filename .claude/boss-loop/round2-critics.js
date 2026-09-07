export const meta = {
  name: 'boss-loop-round-2-critics',
  description: 'Round 2: 12 harsher read-only critics over the fixed funnel, then adversarial refutation of every finding',
  phases: [
    { title: 'Critique', detail: '12 read-only critics, graded against "would a stranger pay today"' },
    { title: 'Refute', detail: 'two skeptics try to kill every sev>=3 finding' },
  ],
}

const FINDINGS_SCHEMA = {
  type: 'object',
  required: ['dimension', 'score', 'summary', 'round1_fixes_verified', 'findings'],
  properties: {
    dimension: { type: 'string' },
    score: { type: 'integer', minimum: 0, maximum: 10, description: '10 = you genuinely could not find anything a paying stranger would trip on' },
    summary: { type: 'string', description: '3-5 sentences: the single biggest remaining problem, then the state of the rest' },
    round1_fixes_verified: { type: 'array', items: { type: 'object', required: ['fix', 'status', 'evidence'], properties: {
      fix: { type: 'string' }, status: { type: 'string', enum: ['landed', 'partial', 'missing', 'regressed'] }, evidence: { type: 'string' } } } },
    findings: { type: 'array', items: { type: 'object', required: ['severity', 'title', 'evidence', 'cost', 'fix'], properties: {
      severity: { type: 'integer', minimum: 1, maximum: 5 },
      title: { type: 'string' },
      evidence: { type: 'string', description: 'file:line or measured number; no evidence = not a finding' },
      cost: { type: 'string', description: 'which funnel step bleeds and why' },
      fix: { type: 'string', description: 'concrete, minimal, honest' },
    } } },
  },
}

const VERDICT_SCHEMA = {
  type: 'object',
  required: ['refuted', 'confidence', 'reason'],
  properties: {
    refuted: { type: 'boolean' },
    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
    reason: { type: 'string', description: 'cite the file:line or measurement that decides it' },
  },
}

const CONTEXT = `
You are a ROUND-2 CRITIC on Stydra (repo /Users/brandon/memora/.claude/worktrees/funnel-boss-loop, live at stydra.xyz), an AI
study app. The owner is about to spend $100 on Meta/Instagram ads and demanded a boss loop
that only ends when the funnel is 10/10 - "until not even the best criticizers can find
anything". Round 1 scored 4/10 and a fixer fleet just applied changes (UNCOMMITTED - run
"git diff HEAD --stat" and "git diff HEAD -- <file>" to see exactly what changed; the
committed tree is the pre-fix state).

FUNNEL: IG ad (vertical video, ~100% mobile, opens in the Instagram in-app webview,
usable viewport ~375x600-700) -> stydra.xyz/try?lang=en&utm_source=meta&utm_campaign=...
&utm_content=... -> anonymous demo (paste notes -> exactly 6 flashcards, streamed, Haiku)
-> signup panel -> /auth (email form; Google hidden in webviews) -> /claim (saves the
stashed pack) -> /onboarding (username) -> /dashboard -> /upgrade (Lemon Squeezy; Pro
$7.99/mo, Max $24.99/mo; LAUNCH30 = 30% off first payment). Campaign optimizes on the
"lead" event = completed anonymous demo. There is NO free trial. ~100 users, ZERO paying.
Anonymous demo cap: 1 pack per visitor lifetime (signed cookie), 25/IP/hour, global/day.

ROUND-1 FIXES THAT WERE SUPPOSED TO LAND (verify each in your area; a fix that is missing,
half-done, or introduced a bug is a finding):
- /try: BrowserHint moved below the fold / into the signup area; copies FULL URL incl. query
- /try: heading/CTA/eyebrow say "6 real flashcards" / "Get my 6 flashcards" / "One free pack - no signup, no card"; sub cut to one sentence; rows=6 on mobile; tighter nav
- /try: "Use sample notes" is a real button; sample serves a canned pack from lib/demo-packs at zero cap spend; no pixel lead for sample; post-sample copy pivots to "your notes"
- /try: "Try other notes" for a spent stranger -> signup(/claim), never clears the stash
- /try: returning visitor with a stashed pack sees cards + signup panel on mount; refusal CTA -> signup(/claim)
- /try: lead gated on !accountId; lead also fires on dropped-stream-with-cards (ref-guarded)
- /try: supabase loaded lazily; logo prefetch off; pre-hydration paste survives; trust line under textarea; Privacy/Terms micro-footer; PDF/photo line
- BrowserHint copy reworded (no longer claims signup breaks); mentions the webview's own open-in-browser menu
- CAPI event_source_url = full origin URL; Purchase has a sourceUrl; client-side crawler guard on pixel PageView/track; purchase value honest vs LAUNCH30 (or runbook caveat)
- /api/try: same-language-as-source line in DEMO_SYSTEM; oversized bodies rejected before parse
- /auth: instant form for strangers (no token -> no network gate); intent-aware subtitle + "your 6 cards are ready" line on /claim redirect; BrowserHint hidden mid-claim
- /claim: attribution persisted at claim. The no-session fallback DELIBERATELY stays sign-in flavoured (signInHref): three source-scanning tests forbid the signup form there, and that 4-second fallback mostly catches visitors who already hold an account - judge whether that reasoning holds for a cold ad visitor whose signup just completed, but do not mark it "missing"
- /try: a stranger's localStorage stash deliberately survives a refused/failed second attempt; a sample run logs a first-party demo_sample event that is never relayed to Meta
- lib/webview.ts: Threads (Barcelona) and TikTok (musical_ly, BytedanceWebview) webviews are now detected alongside Instagram/Facebook
- /onboarding: pack-aware heading when next=/pack; username prefilled from email local part
- install banner suppressed in in-app webviews
- /upgrade: Pro first on mobile; riskBody now includes 7-day refund promise and drops "start on Free"; "Most popular" -> "Recommended"; Lemon Squeezy trust line + Terms/Privacy; value anchor line; Max card copy deduped
- lib/checkout.ts: checkout[discount_code]=LAUNCH30 by default (env override)
- voice-tutor free wall -> real UpgradeWall (fires upgrade_shown); UpgradeNudge mounted on /dashboard; Pro pill on pack-page tutor button; demo-pack bridge banner on owned 6-card packs
- AI tutor chrome code-split out of app/loading-wrapper.tsx
- privacy CCPA row F fixed; FAQ a5 no longer claims "never shared"
- All new/changed keys translated into all 10 locales

YOUR MANDATE - HARSHER THAN ROUND 1:
- The bar is "would a cold stranger from an Instagram ad pay today". Anything that makes
  one such person hesitate, bounce, get confused, distrust, or fail to be counted is a
  finding. Round 1 scored 4/10 for problems of the "first screen is a warning banner"
  size; Round 2 must find the next layer: copy that is merely fine instead of compelling,
  states that are unhandled, translations that drifted, events that misfire, layouts that
  break at 320-375px, promises that are 95% true, anything a top direct-response CRO
  consultant or a hostile QA engineer would flag.
- Evidence or it did not happen: every finding cites file:line, a measured number, or a
  reproducible state. Speculation without a citation is not a finding.
- READ-ONLY. Do not edit any file. Do not run "npm run build" (a shared .next is in use).
  You MAY run: git diff, grep, cat, npx tsc --noEmit, npx tsx --test tests/<one>.test.ts,
  node/tsx one-off scripts that only read, and curl against https://stydra.xyz (that is
  the PRE-fix production, useful only for what did not change).
- Scoring: 10 means you genuinely searched and could not find anything a paying stranger
  would trip on. Be honest in both directions: do not invent findings to avoid a 10, and
  do not award a 10 you cannot defend to the harshest colleague you know.
- No dark patterns in your fixes: no fake urgency/scarcity/testimonials/social proof.
SCORING RUBRIC (binding, so dimensions are comparable): any sev-5 finding caps your score at 3; any sev-4 at 5; any sev-3 at 7; only sev-1 findings -> 9; zero findings after a real search -> 10. Severity: 5 = most paid visitors lost or mis-counted at this step; 4 = a large minority lost or a promise broken; 3 = measurable hesitation, or a state that strands some visitors; 2 = polish a top consultant would still insist on; 1 = nit.

TOKEN ECONOMY: read long files in chunks of at most 250 lines (Read with offset/limit, or sed -n A,Bp); grep for the symbol before reading around it; never dump a whole dictionary file - grep the namespace; keep every tool output short. A critic that runs out of context returns nothing, which helps nobody.

Return ONLY the structured output.
`

const CRITICS = [
  { key: 'message-match', prompt: `DIMENSION: Message match + the first paid screen on /try (app/try/page.tsx, components/BrowserHint.tsx, growth.try.* keys in lib/i18n/dictionaries/en.ts, META-ADS-BATCH-1.md for the ad promises). Reconstruct the first 375x600 screen for an Instagram-UA visitor from the JSX + Tailwind classes (estimate heights honestly: nav, eyebrow, h1 line count at text-3xl/4xl on 343px content width, sub, label row, textarea rows, CTA). Is the promise "paste notes -> 6 real flashcards -> seconds -> no signup, no card" confirmed within 3 seconds with zero scrolling? Is every above-fold word earning its place? Does anything still leak fear, chores, or account talk before value?` },
  { key: 'demo-experience', prompt: `DIMENSION: The demo itself, first keystroke to finished pack, every branch: real paste, sample button, canned sample pack rendering (lib/demo-packs), non-English paste, huge paste, empty/short paste, dropped stream, refusal codes (demo_ip_used, hourly, global), returning visitor with a stash, "Try other notes" in all three states (signed-in / spent stranger / after sample), pending-pack read on mount, hydration-safe paste. Read app/try/page.tsx and app/api/try/route.ts completely, in 250-line ranges, plus lib/anon-quota.ts, lib/pending-pack.ts, lib/demo-limits.ts. Trace state transitions like a QA engineer: find the state where the UI lies, double-fires, or strands the visitor.` },
  { key: 'signup-claim-onboarding', prompt: `DIMENSION: The moment a visitor becomes a user: the signup panel on /try -> app/auth/page.tsx -> app/claim/page.tsx -> app/onboarding/page.tsx -> first pack view. Read all four completely (250-line ranges) plus lib/auth-intent.ts, lib/safe-path.ts, lib/attribution.ts, lib/profile.ts. Verify the instant-form change did not reintroduce the redirect loop the gate existed for. Check every branch: signup with existing email, wrong password, network failure mid-claim, claim with an expired stash, username taken, prefilled username invalid, back-button, reload at each step. Where does the pack promise break or the visitor get greeted wrong?` },
  { key: 'activation-upgrade', prompt: `DIMENSION: Session-one activation and the path to the first payment: app/pack/[id]/page.tsx (demo-pack bridge banner, Pro pill), app/dashboard/page.tsx (UpgradeNudge), app/voice-tutor/page.tsx (UpgradeWall), components/UpgradeWall.tsx, components/UpgradeNudge*, components/CheckoutLink.tsx, app/upload/page.tsx (the second-pack moment, PLAN_CARDS 10 vs 25), lib/plan.ts. Walk the mobile path a claimer actually takes (pack -> bottom nav -> dashboard -> upload -> quiz) and list every screen where a price is seen, and every screen where the honest reason to pay is NOT stated at the moment it would land.` },
  { key: 'pricing-checkout', prompt: `DIMENSION: /upgrade and checkout as a direct-response sales page: app/upgrade/page.tsx, lib/checkout.ts, components/CheckoutLink.tsx, landing.pricing.* and upgrade.* keys in en.ts, app/terms/page.tsx (refund terms), META-ADS-BATCH-1.md and META-ADS-RUNBOOK.md. Verify checkout[discount_code] is the correct Lemon Squeezy hosted-checkout parameter name and that the URL builder still carries user_id/email/fbp/fbc. Reconstruct the mobile first screen (Pro first?). Is every objection a $7.99 buyer has (what do I get, what if I hate it, who bills me, can I cancel, why now) answered on this one screen, honestly? Is the refund promise consistent with the terms page word for word in spirit?` },
  { key: 'trust-legal', prompt: `DIMENSION: Trust and legal consistency across /try, /auth, /upgrade, /privacy, /terms, the landing FAQ, and every new trust line the fixers added. Read app/privacy/page.tsx and app/terms/page.tsx in 250-line ranges. Cross-check every claim the UI now makes ("never stored", "we never see your card", "7-day refund", "never used to train AI models", "only sent to the AI provider") against the code that makes it true (app/api/try/route.ts storage, lib/purchase.ts, the Anthropic data-use posture stated in the policy) and against the policy text. A UI claim the policy does not back, or a policy sentence the UI contradicts, is a finding.` },
  { key: 'mobile-webview', prompt: `DIMENSION: The Instagram in-app webview on a 375px (and 320px) phone across /try, /auth, /claim, /onboarding, /pack, /upgrade. Read lib/webview.ts, lib/use-in-app-browser.ts, lib/install-boot.ts, components/BrowserHint.tsx, and each page's JSX. Hunt: tap targets under 44px, text under 16px in inputs (zoom-on-focus), horizontal overflow from long translated strings or fixed widths, sticky/fixed elements colliding with IG chrome, localStorage partition assumptions, reload-loses-state, same-tab checkout return, anything that only works with a second browser tab. Also verify the webview escape hint now renders somewhere AFTER signup (post-claim) so an account created in the webview is not stranded.` },
  { key: 'performance', prompt: `DIMENSION: Speed of /try for a mid-range Android in the IG webview. DO NOT run the build - a fresh build already exists in .next (run "ls -la .next/server/app/try.html" to confirm; if it is older than the newest file in app/ say so and grade from source instead). Measure: list the module scripts referenced by .next/server/app/try.html, sum raw and gzip sizes (gzip -c | wc -c), identify the biggest chunks by grepping for markers (GoTrueClient, SpeechRecognition, "askMeAnything", full en dictionary). Compare against Round 1 (271KB gz JS; 57KB supabase; 25KB en dictionary; 21KB tutor). Also check: is the lazy supabase load actually lazy (no static import reachable from /try), does the canned sample pack add weight, is the pending-pack read blocking paint, any new client-side work on mount.` },
  { key: 'tracking', prompt: `DIMENSION: Tracking and attribution end to end: lib/pixel-boot.ts, lib/crawler.ts, app/api/events/route.ts, lib/capi.ts, lib/purchase.ts, app/api/webhooks/lemonsqueezy/route.ts, lib/attribution.ts, app/try/page.tsx (lead), app/onboarding/page.tsx + app/claim/page.tsx (complete_registration, attribution), components/CheckoutLink.tsx (initiate_checkout), tests/ for the events contract. Verify: event_source_url is a full URL everywhere; the crawler guard is ES5-safe in the pre-hydration string and cannot throw for real users; lead fires exactly once per real anonymous demo (not for sample, not for signed-in, once on dropped stream); event_id dedup between pixel and CAPI still holds; LAUNCH30 value handling; the copied BrowserHint URL preserves utm_* and lang; nothing PII lands in URLs or events.` },
  { key: 'regression-hunter', prompt: `DIMENSION: Regressions introduced by the fixers. Run "git diff HEAD --stat", then read the diff ONE FILE AT A TIME (git diff HEAD -- <file>), largest first; skip the ten dictionary files and *.md (other critics own those). You are a hostile code reviewer: find state bugs, stale closures, effects that run twice, refs not reset, hydration mismatches (server HTML vs first client render), keys referenced in code that do not exist in en.ts (npx tsc --noEmit must be clean - run it), translations that contain the word "trial" in any language (grep -ri "trial" lib/i18n/dictionaries/), placeholders that differ across locales, comments that now lie about the code below them, tests weakened to pass, guard-shape violations (a ternary on a plan name), bare profile writes (must use saveProfile), removed behavior that a critic did not ask to remove. Run npx tsx --test on tests/i18n.test.ts, tests/price-truth.test.ts and any test touching a changed file.` },
  { key: 'copy-and-translation', prompt: `DIMENSION: Copy quality and translation fidelity of every key the fixers added or changed. Run "git diff HEAD -- lib/i18n/dictionaries/en.ts" first, then each other locale's diff one file at a time. For English: is each line the strongest honest version (specific, concrete, no filler, no hedging, no marketing cliches, no claim that is not literally true today), does the voice match the rest of the product, is anything now redundant with a neighbor? For each other locale: is it a real, natural translation a native speaker would write (not English left in place, not machine-stiff), same meaning, same placeholders byte-identical, locale-appropriate punctuation, and free of "trial"/"free trial" equivalents. Cite locale + key for every problem.` },
  { key: 'cro-veteran', prompt: `DIMENSION: The whole funnel through the eyes of a top direct-response CRO consultant who has audited hundreds of paid-social funnels and is paid to find what everyone else missed. Read META-ADS-BATCH-1.md (the ads), then app/try/page.tsx, the /try keys in en.ts, app/auth/page.tsx, app/onboarding/page.tsx, app/upgrade/page.tsx and their keys. Judge: scent from ad to page to signup to price; one-idea-per-screen; whether the visitor is ever asked for something before being given something; the offer's clarity ("one free pack" vs "free plan" vs "Pro") and whether the visitor can state in one sentence what they get for $7.99 that they do not get for free; the post-demo signup panel as a piece of persuasion; whether any step could be removed entirely; where the honest, proven levers of this genre (specificity, demonstration, risk reversal, continuity, reason-why) are still unused. You may not invent proof, urgency, or scarcity.` },
]

phase('Critique')
const reports = []
for (const batch of [CRITICS.slice(0, 6), CRITICS.slice(6)]) {
  const rs = (await parallel(batch.map((c) => () =>
    agent(CONTEXT + '\n' + c.prompt, { label: 'critic:' + c.key, phase: 'Critique', schema: FINDINGS_SCHEMA, model: 'opus' })
      .then((r) => (r ? { key: c.key, ...r } : null))
  ))).filter(Boolean)
  reports.push(...rs)
  log('critic batch done: ' + rs.map((r) => r.key + '=' + r.score).join(', '))
}

log('Round 2 critique done: ' + reports.length + '/' + CRITICS.length + ' critics; scores ' + reports.map((r) => r.key + '=' + r.score).join(', '))

phase('Refute')
const toVerify = reports.flatMap((r) => r.findings.filter((f) => f.severity >= 3).map((f) => ({ ...f, dimension: r.key })))
log('Refuting ' + toVerify.length + ' findings of severity >= 3 (lower severities pass through unverified)')

const verified = await parallel(toVerify.map((f, i) => () =>
  parallel(['code-reader', 'funnel-realist'].map((lens) => () =>
    agent(`You are a skeptic on Stydra (repo /Users/brandon/memora/.claude/worktrees/funnel-boss-loop, uncommitted fixes on disk - use git diff HEAD to see them). READ-ONLY, no builds. Read only the cited file around the cited lines (at most ~150 lines per file, three files max); grep before reading; keep outputs short.
A round-2 critic claims the following. Your job is to REFUTE it if it is wrong, exaggerated, already handled, or unsupported by the actual code/measurement. Default to refuted=true if you cannot find supporting evidence yourself.
Lens: ${lens === 'code-reader' ? 'read the cited code and neighbors; does the code actually do what the critic says, in the state the critic describes?' : 'is this a real cost for a cold Instagram visitor on a phone, at the severity claimed, or is it theoretical / already covered by another surface?'}

DIMENSION: ${f.dimension}
TITLE: ${f.title}
SEVERITY CLAIMED: ${f.severity}
EVIDENCE: ${f.evidence}
COST: ${f.cost}
PROPOSED FIX: ${f.fix}

Return the structured verdict with the file:line or measurement that decides it.`, { label: 'refute:' + f.dimension + '#' + i + ':' + lens, phase: 'Refute', schema: VERDICT_SCHEMA, model: 'opus', effort: 'medium' })
  )).then((votes) => {
    const vs = votes.filter(Boolean)
    const refuted = vs.filter((v) => v.refuted).length
    return { ...f, survives: vs.length === 0 ? true : refuted < vs.length, votes: vs }
  })
))

const survivors = verified.filter((v) => v.survives)
const killed = verified.filter((v) => !v.survives)
log('Refutation: ' + survivors.length + ' survive, ' + killed.length + ' killed')

return {
  scores: reports.map((r) => ({ dimension: r.key, score: r.score, summary: r.summary })),
  round1_verification: reports.flatMap((r) => (r.round1_fixes_verified || []).filter((x) => x.status !== 'landed').map((x) => ({ dimension: r.key, ...x }))),
  survivors: survivors.map(({ votes, ...f }) => f),
  killed: killed.map((f) => ({ dimension: f.dimension, title: f.title, reasons: f.votes.map((v) => v.reason) })),
  minor: reports.flatMap((r) => r.findings.filter((f) => f.severity < 3).map((f) => ({ dimension: r.key, ...f }))),
}
