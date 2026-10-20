export const meta = {
  name: 'w65-day-two',
  description: 'w65 (Mac, small, Pro plan): why students who sign up never come back on a second day, and the first study session that should give them a reason to: two read-only lenses, a planner picks up to 3 fixes, lean implementers and reviewers, one integrator gates, pushes, checks the deploy and writes Session 75',
  phases: [
    { title: 'Audit', detail: '2 read-only auditors' },
    { title: 'Plan', detail: 'pick up to 5 disjoint, shippable fixes and write briefs' },
    { title: 'Implement', detail: 'one opus implementer per item, own worktree' },
    { title: 'Review', detail: 'skeptical reviewer per item' },
    { title: 'Fix', detail: 'only where a reviewer found a blocking defect' },
    { title: 'Integrate', detail: 'cherry-pick, gate, merged-tree checks, push, verify deploy, session record' },
  ],
}

// Outside any session scratchpad: w62's briefs and evidence were lost when its session's scratchpad was cleared.
const W = '/Users/brandon/.stydra-waves/w65'
const BASELINE = 10139

// FILL BEFORE LAUNCH from the orchestrating session's read-only SQL read of production (aggregates only: no emails, names or ids).
// If the read could not be made, leave this sentence; the lenses then work from code and the harness alone.
const FUNNEL = `Production funnel, read-only SQL 2026-10-20 before w64 (aggregates): 9 distinct visitors in 7 days, 131 in 30; accounts created 1 in 7 days, 5 in 14, 12 in 30; of that 30-day cohort 7 made a pack, 7 studied and only 1 studied on a second day; packs per account per month all time 1 pack 33, 2 packs 12, 3 packs 4, 4+ packs 2; 0 purchases ever. w64 (deployed 11:07 UTC 10-20) added a once-only full-screen plans step after onboarding and an Open in Safari/Chrome button for signed-out in-app-browser readers, so the price is now seen on day one; what is left is that students use Stydra once and do not return, so the plans step and every later wall meet almost no second visit. first_study and checkout_intent are refused by the production constraint and re-filed as page_view with refusal_code ev_first_study / ev_checkout_intent:* (app/api/events/route.ts:417-466); re-running db/funnel-events.sql is an owner step. If the orchestrator pasted a fresher read below, it wins. FRESHER READ (wins), read-only SQL 2026-10-20 11:55 UTC, 48 minutes after w64 deployed: since the deploy 0 accounts, 1 visitor (a free account made at 11:04, three minutes BEFORE the deploy, so it never met the plans step; upgrade_shown:onboarding_plans is 0 ever), who saw pack_offer and the home offer, started 1 yearly initiate_checkout from a pack (pack_offer_yearly) and did a first study, 0 purchases, so nothing about w64 can be measured yet. Last 7 days: 2 accounts (both normal browsers), 9 visitors (1 webview, which reached /auth and did not register), both made a pack and studied, 0 studied on a second day, 2 upgrade_shown from 1 person, 1 initiate_checkout. Last 30 days: 13 accounts, 131 visitors (34 webview; 28 webview reached /auth and 4 registered, against 7 of 33 in normal browsers), 8 of the 13 made a pack, 8 studied, only 2 studied on a later calendar day than signup; 65 upgrade_shown from 14 people, 3 initiate_checkout, 0 purchases; return visits arrive only as page_view refusal_code ev_return_visit (5 users in 30 days, 2 in 7), first studies as ev_first_study (4 users in 30 days). Page views with app_* refusal codes are normal views; only ev_* rows are re-filed events.`

const W33_FILES = `No other wave runs in parallel now (ignore any mention of w33 running). Waves w34-w64 shipped 313 fixes (Sessions 44-74; main 8e51e9e3); read .claude/million/SESSIONS.md Session 74 (0), (a), (b), (c), (d) FIRST, then Session 73's and the Session 54 addendum (grep -n '^## Session [457]' for line numbers) and do not re-propose what landed. Production's /api/health/ai answers ok again since 2026-10-20; that changes nothing about the rules below.`

const HARD_RULES = `Hard rules (binding): never print secrets or env values. .env.local Supabase is PRODUCTION — in any harness every Supabase request is answered by your fake and a kill switch fails every non-local request before Chrome starts; never write production data; never call /api/generate or /api/try through a server or on production (intercept them); never load a production page in a browser (curl GET only); never trigger the reminder cron or send a push or an email; never touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no live Anthropic calls. Any local server you start gets the URL of your fake, never the real one; the suite itself pins its own stub env since w39. Never push (only the integrator pushes). Mutation-test with a shasum backup of each file you mutate and restore byte-for-byte.`

const MACHINE = `Machine: the owner's Mac (macOS, 32 GB, Node 24); up to five sibling agents build at once, so iterate with tsc and single test files, run npm run build with NODE_OPTIONS=--max-old-space-size=3072, and if a build dies of memory wait two minutes and retry. Harness browser: the installed Google Chrome, headless, with its own --user-data-dir (never the owner's profile) and a remote-debugging port from your port range.`

const LENSES = [
  { key: "day-two-return", lens: `Why a student who signs up and studies once never comes back on a second day. ${FUNNEL} Walk, on the local production build (fake Supabase, kill switch before Chrome, /api/generate and /api/try intercepted with canned replies), a new account from the end of onboarding (past w64's plans step) through its first pack and first recall session to the moment it leaves, at 360x740 and 390x844 with a normal phone browser and with the TikTok/Instagram in-app browsers, in en and the top non-en locales. Find every reason to return the app gives, or fails to give, before the student leaves: when the first cards come due and whether the student is told, the reminder opt-in (lib/retention.ts, the push/reminder ask, the /continue handoff) and whether a webview reader can even receive one, the add-to-home-screen path, streaks and the second-day screen itself (what /dashboard shows a student whose cards are due, and whether a returning student signed in inside a webview finds their account in Safari or Chrome). Code only: never send a push or an email, never trigger the reminder cron; a candidate may change when and how the app asks, not add new sending. Each candidate: who hits it, the evidence, the smallest fix, EXACTLY which files it touches.` },
  { key: "first-session-value", lens: `Whether the first study session earns the second one, and the offer. ${FUNNEL} Measure, with the same harness, what a new free student gets in their first sitting: time from naming the account to the first card on screen, how the first pack reads (card quality is the model's and out of scope; the screens, ordering, empty and error states and the session's end are in scope), what the end of the first recall session says (does it name what is due tomorrow, show progress, offer the next action), and whether Pro is offered at the one moment a free student has just felt its value (after a good session, at the card cap, at a locked tutor/solve/podcast button) with one tap to the w64 plans screen or /upgrade. Also check the reviewers' w64 notes in Session 74 (d) 4 (the plans panel's blank frame after Saving..., Continue's sticky bottom with no test, the 'subscribe now' note while buttons are hidden) and include any that cost a student a visible moment. Price, free allowance and the trial are OWNER decisions: report evidence, never change them. Each candidate: EXACTLY which files it touches.` },
]

const AUDIT = {
  type: 'object',
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          funnel_stage: { type: 'string' },
          evidence: { type: 'string', description: 'file:line references and/or a reproduction you actually ran' },
          impact: { type: 'string', description: 'who hits it, how often, what it costs the business' },
          fix: { type: 'string' },
          files: { type: 'array', items: { type: 'string' } },
          size: { type: 'string', enum: ['S', 'M', 'L'] },
          verify: { type: 'string', description: 'how an implementer proves before/after' },
          confidence: { type: 'number', description: '0-1 that this is real and the fix helps' },
        },
        required: ['title', 'funnel_stage', 'evidence', 'impact', 'fix', 'files', 'size', 'verify', 'confidence'],
      },
    },
  },
  required: ['candidates'],
}

function auditPrompt(l) {
  return `You are auditing Stydra (stydra.xyz, an AI study app: notes/topic → flashcards + spaced repetition; Next.js 16 + Supabase + Lemon Squeezy; repo /Users/brandon/memora, read-only for you) through ONE lens, to find what stops it earning money. Lens: ${l.lens}

Context worth 5 minutes: MILLION-PLAN.md (skim the headings) and the last two "## Session" sections of .claude/million/SESSIONS.md, so you do not re-report what already shipped or was already decided. Then read the code for your lens.

${W33_FILES}

${MACHINE}

Return up to 6 candidates, best first. Each must be: real (evidence you can point to — file:line, or a reproduction you ran on a local build with a faked Supabase), shippable in code alone by one engineer in one sitting (no owner logins, no Lemon Squeezy/Meta/Vercel env/DB DDL changes, no new email or push sending, no live model calls), and worth money (say who hits it and what it costs). Prefer fewer, surer candidates over many speculative ones; confidence must be honest. Name every file the fix would touch. No style nits, no refactors for their own sake, no copy rewrites of /try.

${HARD_RULES} You edit nothing. Keep your context lean: grep and read by line range.`
}

const PLAN = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'short kebab-case, unique' },
          title: { type: 'string' },
          brief: { type: 'string', description: 'absolute path of the brief you wrote' },
          owned_files: { type: 'array', items: { type: 'string' } },
          why: { type: 'string' },
        },
        required: ['key', 'title', 'brief', 'owned_files', 'why'],
      },
    },
    dropped: { type: 'string', description: 'what you left out and why, one line each' },
  },
  required: ['items', 'dropped'],
}

const IMPL = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' }, branch: { type: 'string' }, worktree_path: { type: 'string' },
    commits: { type: 'array', items: { type: 'string' } },
    gate: { type: 'string' }, reproduced_before: { type: 'string' }, mutants: { type: 'string' }, measured_after: { type: 'string' },
    findings: { type: 'string' },
  },
  required: ['ok', 'branch', 'worktree_path', 'commits', 'gate', 'reproduced_before', 'mutants', 'measured_after', 'findings'],
}
const REVIEW = {
  type: 'object',
  properties: {
    blocking: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, line: { type: 'number' }, issue: { type: 'string' }, evidence: { type: 'string' } }, required: ['file', 'issue', 'evidence'] } },
    nonblocking: { type: 'array', items: { type: 'string' } },
    verdict: { type: 'string' },
  },
  required: ['blocking', 'nonblocking', 'verdict'],
}

const GATE = `LEAN gate for you (the owner asked for faster waves; the integrator alone runs the full build and suite): npx tsc --noEmit (0); npx eslint app components lib scripts tests (must print nothing); and every test file you touch or that pins a file you changed (grep -l the file's basename in tests/), one at a time with npx tsx --test tests/<name>.test.ts, plus tests/i18n.test.ts and tests/docs.test.ts if you touched a dictionary, and ALWAYS the three whole-tree guards by name (do NOT grep for them: nearly every test imports strip-comments, so a content grep matches ~600 files): tests/ime-enter.test.ts, tests/strip-comments.test.ts, tests/decorative-emoji.test.ts. ALWAYS also run tests/user-scope.test.ts, tests/i18n.test.ts and tests/docs.test.ts (whole-tree guards that a basename grep misses; w48 lost a review round to user-scope). Do NOT run npm run build or the whole npm test UNLESS your item needs a browser measurement — then one build, on your ports, and still not the whole suite. Say in your report exactly which checks you ran. Full-suite baseline on main 32a0700c for reference: ${BASELINE} pass / 0 fail.`

function ports(i) { return { app: 3800 + i * 3, fb: 3860 + i * 3, dbg: 9800 + i * 3 } }

function implPrompt(it, i) {
  const p = ports(i)
  return `You are implementing one item of Stydra's w65 wave. Item "${it.key}": ${it.title}. Read your brief first, in full: ${it.brief}

Setup in the worktree you were started in (a fresh git worktree of /Users/brandon/memora at main):
  [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules   # never run ln when node_modules already exists: it plants a self-link inside the shared directory and breaks npm for everyone
  cp /Users/brandon/memora/.env.local .env.local
  git switch -c million/w65-${it.key}
Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md). Ports: app ${p.app} (next start for measurement; next dev --webpack for quick checks), fake/fb server ${p.fb}, Chrome DBG ${p.dbg}; any Chrome profile under ${W}/${it.key}/. Stop every server and Chrome you start before returning. Reproduce the problem on main FIRST (before editing), then fix, then show it gone.

Up to four sibling items run concurrently in other worktrees. You own ONLY these files: ${JSON.stringify(it.owned_files)} — plus new files you create, the ten i18n dictionaries (append new keys in a block named for your item so merges stay clean), and tests. If the fix truly needs another file, touch it minimally and say so in findings. ${W33_FILES}

${MACHINE}

${HARD_RULES}

${GATE}

Commit on million/w65-${it.key} in this repo's style (read git log -15: full-sentence subjects saying what the student gets), ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

Every behaviour change needs a test that fails on main and passes on your branch; kill at least one mutant of your fix. Keep your context lean (read files by range). Return ok=false with the reason if the brief turned out wrong or you could not finish; never claim a check or number you did not run.`
}

function reviewPrompt(it, i, r) {
  const p = ports(i)
  return `Adversarially review branch ${r.branch} (worktree ${r.worktree_path}) of Stydra against its brief ${it.brief}. Diff: git -C ${r.worktree_path} diff main...${r.branch}.

Your job is to REFUTE that it is correct and shippable. LEAN review (the owner asked for faster waves): work from the diff and the code; run tsc, the item's own test files and at least two mutants (shasum backup/restore/verify); do NOT run npm run build or the whole suite, and start a browser only if the item's claim is a layout or interaction measurement you cannot settle by reading. Aim to finish in about 20 minutes. Reproduce the original problem on main yourself; confirm the branch fixes it; hunt regressions on untouched paths, other locales (si, ko at least), signed-out vs signed-in, free vs paid, IG webview UA at 390 and 320 px; tests that pass vacuously (run at least two mutants yourself, shasum backup/restore/verify); files touched outside the brief's ownership. Run the four-check gate in the worktree. ${MACHINE} ${GATE} Ports if you need a server: app ${p.app + 1}, fb ${p.fb + 1}, DBG ${p.dbg + 1}; stop everything after.

${HARD_RULES}

Implementer's report (verify, do not trust): ${JSON.stringify({ gate: r.gate, before: r.reproduced_before, mutants: r.mutants, after: r.measured_after, findings: r.findings }).slice(0, 6000)}

"blocking" = a defect a student or the owner would hit (lost data, a signed-in reader shown a form, a paid feature leaked or a paid user blocked, another user's data exposed, a lost conversion/pixel event, a hydration error, a visible layout jump, a CTA dead before hydration, SEO text or JSON-LD lost, an open redirect, untranslated UI in a non-en locale), a broken gate, the brief's problem not actually fixed, a regression, a vacuous test, or a claimed number that does not reproduce. Style nits are nonblocking. Do not edit files except a temporary mutant you restore.`
}

function fixPrompt(it, i, r, rv) {
  const p = ports(i)
  return `In the git worktree ${r.worktree_path} on branch ${r.branch} (Stydra w65 item ${it.key}, brief ${it.brief}), a reviewer found these blocking defects:
${JSON.stringify(rv.blocking, null, 2)}

For each: confirm it (reproduce where possible), fix the real ones, and refute the wrong ones with evidence. Add or tighten a test per fix and show a mutant it kills. If a part cannot be fixed cleanly, revert that part rather than land it. Re-run the lean gate below. ${MACHINE} ${GATE} Commit on the same branch in the repo's style ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
${HARD_RULES} Ports: app ${p.app + 2}, fb ${p.fb + 2}, DBG ${p.dbg + 2}. Return a short plain-text report: each defect → fixed/refuted/reverted with evidence, new commit shas, gate numbers.`
}

// ---------- Audit ----------
phase('Audit')
const audits = await parallel(LENSES.map(l => () =>
  agent(auditPrompt(l), { label: `audit:${l.key}`, phase: 'Audit', model: 'opus', schema: AUDIT })
    .then(a => ({ lens: l.key, candidates: a ? a.candidates : [] }))))
const pool = audits.filter(Boolean)
log(`audit: ${pool.reduce((n, a) => n + a.candidates.length, 0)} candidates from ${pool.length}/${LENSES.length} lenses`)

// ---------- Plan ----------
phase('Plan')
const plan = await agent(`You are the planner for Stydra's w65 wave. Two auditors returned candidates (below). Pick UP TO 3 items to build now, in parallel, each by one engineer in its own git worktree. Up to 3, not at least 3: a weak item wastes a worktree, and the owner is on the Pro plan, so fewer is better.

Selection rules:
- This wave exists to bring a student back on a second day, because w64 put the price in front of every new account and almost nobody returns to meet it again. Favour whatever makes a student who studied once come back (they are told when cards are due, they can get a reminder they can actually receive, the second visit lands on the due cards), then whatever puts the offer in front of a student at the moment they have just felt the value. Price, free-allowance and trial changes are owner calls: put them in "dropped" with their evidence, never in a brief. No new email or push sending. Traffic is tiny, so prefer fixes that are plainly right over ones that need measurement to justify.
- Real: verify each pick's evidence yourself in /Users/brandon/memora (read-only) before choosing it — drop anything whose evidence does not hold. Merge duplicates.
- Disjoint: no two items may own the same source file (the ten i18n dictionaries and tests excepted, but a test file one item rewrites belongs to it alone). If two good fixes need one file, merge them or pick one.
- Shippable in code alone. Sizes S or M.
- ${W33_FILES}

For each pick write a brief to ${W}/briefs/<key>.md (mkdir -p first): the problem with its evidence (file:line), who hits it and what it costs, the fix, the owned files, what to reproduce before and measure after, the tests that must fail on main, and anything the implementer must not change. Keep each brief under ~60 lines.

Candidates:
${JSON.stringify(pool, null, 1).slice(0, 300000)}

${MACHINE}
${HARD_RULES} You write only the briefs.`, { label: 'plan', phase: 'Plan', model: 'opus', schema: PLAN })

const ITEMS = (plan && plan.items ? plan.items : []).slice(0, 3)
log(`plan: ${ITEMS.length} items — ${ITEMS.map(x => x.key).join(', ')}`)
if (!ITEMS.length) return { plan, results: [], integration: 'no items planned' }

// ---------- Implement → Review → Fix ----------
const results = await pipeline(
  ITEMS,
  (it, _o, i) => agent(implPrompt(it, i), { label: `impl:${it.key}`, phase: 'Implement', isolation: 'worktree', model: 'opus', schema: IMPL }),
  (r, it, i) => {
    if (!r || !r.ok) return { key: it.key, impl: r, review: null, fix: null }
    return agent(reviewPrompt(it, i, r), { label: `review:${it.key}`, phase: 'Review', model: 'opus', schema: REVIEW })
      .then(rv => ({ key: it.key, impl: r, review: rv, fix: null }))
  },
  (x, it, i) => {
    if (!x.impl || !x.impl.ok || !x.review || !x.review.blocking.length) return x
    return agent(fixPrompt(it, i, x.impl, x.review), { label: `fix:${it.key}`, phase: 'Fix', model: 'opus' })
      .then(f => ({ ...x, fix: f }))
  },
)

// ---------- Integrate ----------
phase('Integrate')
const land = results.filter(Boolean).map(x => x.impl && x.impl.ok ? {
  key: x.key, branch: x.impl.branch, worktree: x.impl.worktree_path, commits: x.impl.commits,
  before: String(x.impl.reproduced_before).slice(0, 700), after: String(x.impl.measured_after).slice(0, 1500), findings: String(x.impl.findings).slice(0, 900),
  review_verdict: x.review ? String(x.review.verdict).slice(0, 900) : null,
  review_blocking: x.review ? x.review.blocking : [],
  review_nonblocking: x.review ? JSON.stringify(x.review.nonblocking).slice(0, 1500) : '[]',
  fix_report: x.fix ? String(x.fix).slice(0, 1200) : null,
} : { key: x.key, NOT_FINISHED: JSON.stringify(x.impl).slice(0, 1500) })

const integration = await agent(`You are the integrator for Stydra's w65 wave (${ITEMS.length} fixes from two audits: the second-day return and the first session's value; this wave is LEAN: implementers and reviewers did NOT run the build or the full suite, so YOUR gate on the merged tree is the first full one — expect to find and repair cross-item breakage, and drop (git revert) an item you cannot make green in ~20 minutes rather than hold the wave). Work in /Users/brandon/memora on main. Local main is origin/main 8e51e9e3 plus one commit adding this wave's script; git fetch origin main first and, if origin/main has moved past 8e51e9e3, rebase local main onto it. No other wave runs in parallel. Never force-push; if a push is rejected as non-fast-forward, fetch, rebase, re-run the gate, push again.

Land (cherry-pick every commit on each branch since its merge-base, oldest first, including fix commits). If a reviewer's blocking finding was neither fixed nor convincingly refuted in fix_report, do NOT land that item. NOT_FINISHED lands nothing. Resolve conflicts in the i18n dictionaries by keeping both blocks; any other conflict: resolve only if obviously mechanical, else skip the later item and record why. After each item, run tsc and the item's own test files; skip (git reset to before it) an item that breaks them.
${JSON.stringify(land, null, 2).slice(0, 90000)}
Each field above is cut short so that EVERY item fits; the full implementer, reviewer and fixer reports are the "result" lines of the journal.jsonl in the newest directory under /Users/brandon/.claude/projects/-Users-brandon-memora/*/subagents/workflows/ (match agentId to its "started" line\'s label). Keep ${W}/integrate/PROGRESS.md current (what is landed, gated, pushed, deployed, curled, written) after every numbered step below, so that if you die mid-run the next session finishes from it. Check that the list above holds ${ITEMS.length} items before you start; if one is missing, read it from the journal.

${MACHINE}

Then:
1. Gate the merged tree: npx tsc --noEmit (0); npm run build (87/87, or update AGENTS.md's Checks in the same commit and keep tests/docs.test.ts green if the count changed); npx eslint app components lib scripts tests (prints nothing); after the build, STYDRA_GATE=1 npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u (fail 0). If i18n keys changed, any doc stating the en.ts key count must match (tests/docs.test.ts).
2. Check the merged tree on a local production build (next start on port 3797, fake Supabase on 3798 with the build made against it, DBG 9797, headless Chrome profiles under ${W}/integrate/, kill switch before the browser, every Supabase request faked, /api/generate and /api/try intercepted, never the live routes): for each landed item, the one check that proves it on the merged tree; plus / and /try render with no hydration warnings (en, si); a hard /dashboard and /upload load each read auth/v1/user once; /upgrade shows 19.99, 39.99 and 149.99. Stop all servers, then rebuild .next with the normal .env.local.
3. Copy each brief from ${W}/briefs into .claude/million/waves/w65-briefs/ and commit that on main.
4. If code landed and the gate is green: git push origin main (it auto-deploys). Wait for the production deployment to be Ready (npx --yes vercel@latest ls stydra; fallback binary /Users/brandon/.npm/_npx/69f9afb961c37556/node_modules/.bin/vercel). On a next/font build failure redeploy the identical source once before diagnosing. Then curl only (never a browser on production): curl -s https://stydra.xyz/api/health/ai ({"ok":true}); curl -sI for / /try /auth /si /upload /upgrade /dashboard (200 or the expected redirect); curl -s https://stydra.xyz/upgrade | grep -c 149.99 (>=1); one curl-able marker per landed item that has a signed-out one. Then run IndexNow exactly once, as its own foreground command with the output kept: npm run indexnow > ${W}/integrate/indexnow.log 2>&1; read that log for the status line, and NEVER re-run it (not on a timeout, not to see the output again, not after a second push of Session notes) — the last two waves pinged twice. Never call /api/generate or /api/try on production.
5. Write "## Session 75" at the end of .claude/million/SESSIONS.md (read Session 74 first and match its shape; keep it tight): where it ran (the owner's Mac again) and the gate numbers; the deploy and the time every before/after read starts from; (a) what shipped per item, one short paragraph each with before → after evidence; (0) "Why students do not come back", FIRST and in plain words for a non-engineer owner: the funnel numbers this wave started from (${FUNNEL.replace(/`/g, "")}), what a student sees at the end of their first day and why they do not return, which causes this wave fixed and which remain, a straight answer to "if I keep posting organically, will someone pay now?", and the owner decisions (price, free allowance, trial, re-running db/funnel-events.sql) the evidence points to, each with its evidence; (b) unverified; (c) still open: carry Session 53's owner items and owner calls unchanged, plus any new owner calls; (d) next candidates: Session 74's list minus what landed, plus items not landed, the reviewers' non-blocking notes, and what the planner dropped (from ${W}/briefs and the plan's "dropped" line: ${JSON.stringify(plan ? plan.dropped : '').slice(0, 4000)}). There is no paying customer yet: claim no funnel effect beyond what the funnel numbers and the harness show. Commit and push (same rebase rule).
Commit messages in the repo's style (git log -15), ending with exactly:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

${HARD_RULES.replace('Never push (only the integrator pushes). ', 'You are the only agent that pushes, and only to origin main. ')} If the merged gate fails and you cannot fix it cleanly, do NOT push code — still write and push the session record with what failed.

Return plain text: landed items with original and new shas, anything not landed and why, gate numbers, merged-tree checks, deploy id/state, curl outputs, indexnow status, the session record sha and the final origin/main sha.`, { label: 'integrate', phase: 'Integrate', model: 'opus' })

return { plan: { items: ITEMS.map(x => ({ key: x.key, title: x.title })), dropped: plan ? plan.dropped : null }, results: results.map(x => x && { key: x.key, ok: !!(x.impl && x.impl.ok), blocking: x.review ? x.review.blocking.length : null, fixed: !!x.fix }), integration }
