export const meta = {
  name: 'w42-cloud-wave',
  description: 'w42 (cloud): the held-back /upload box at 320 px as a phone-header item, plus 3 auditors (Session 51 leftovers, signing back in, sharing and inviting), up to 8 disjoint fixes each built in its own worktree, adversarially reviewed and fixed; the integrator lands and gates on local main and stops before the push',
  phases: [
    { title: 'Audit', detail: '3 read-only auditors' },
    { title: 'Plan', detail: 'pick up to 8 disjoint, shippable fixes and write briefs' },
    { title: 'Implement', detail: 'one opus implementer per item, own worktree' },
    { title: 'Review', detail: 'skeptical reviewer per item' },
    { title: 'Fix', detail: 'only where a reviewer found a blocking defect' },
    { title: 'Integrate', detail: 'cherry-pick, gate, merged-tree checks, push, verify deploy, session record' },
  ],
}

const SP = '/tmp/claude-0/-home-user-Stydra/24b36ffa-f628-50bc-b835-facd0977b989/scratchpad'
const W = `${SP}/w42`
const BASELINE = 7509

const W33_FILES = `No other wave runs in parallel now (ignore any mention of w33 running). Waves w34-w41 shipped 88 fixes (Sessions 44-51; main 9c0a936): read .claude/million/SESSIONS.md Session 51 (a), (b), (c), (d) FIRST, then Session 50 (d) (grep -n '^## Session [45]' for the others) and do not re-propose what landed.`

const HARD_RULES = `Hard rules (binding): never print secrets or env values. The process env's NEXT_PUBLIC_SUPABASE_URL/KEY point at PRODUCTION Supabase (there is no .env.local here) — in any harness every Supabase request is answered by your fake and a kill switch fails every non-local request before Chrome starts; never write production data; never call /api/generate or /api/try through a server or on production (intercept them); never load a production page in a browser (curl GET only); never trigger the reminder cron or send a push or an email; never touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no live Anthropic calls (there is no key). Any local server you start gets the URL of your fake, never the real one; the suite itself pins its own stub env since w39. Never push (only the integrator pushes). Mutation-test with a shasum backup of each file you mutate and restore byte-for-byte.`

const MACHINE = `Machine: a 4-CPU, 15 GB cloud container (Linux, Node 22); only about two agents run at once. Chromium for harnesses (puppeteer-core / playwright-core, both via node_modules or npx): /opt/pw-browsers/chromium-1194/chrome-linux/chrome, run headless with --no-sandbox. Serialise every heavy step behind one shared lock so two agents never build or run the full suite together: flock ${SP}/heavy.lock -c '<cmd>' for npm run build, the full npm test and any Chrome harness run.`

const LENSES = [
  { key: 'leftovers', lens: 'Re-verify on main 9c0a936 the leftovers Session 51 (d) lists: the planner drops (the review session Exit/Back guard; the /auth login-first frame; rate_month_upgradable; /try topic through signup) and the w40/w41 reviews\' nonblocking notes. For each: does the evidence hold (file:line), who hits it, EXACTLY which files the fix touches. Return the best 6, best first.' },
  { key: 'signing-back-in', lens: 'A returning student who is signed out (new phone, cleared cookies, the installed app after a session expiry, a magic link or Google sign-in opened in another browser or inside Instagram): every path from arriving signed out to studying their existing cards — /auth login, password reset, the confirmation and magic-link landings, the OAuth return, the redirect back to where they were. Find dead ends, lost next= targets, a signup form shown to someone who has an account, wrong language, a session that does not stick in the PWA. Code (file:line) and a local build with faked Supabase auth.' },
  { key: 'share-invite', lens: 'Sharing as the only free growth channel at ~33 visitors a week: the share card and link of a pack, a quiz result and a streak; the invite/join flow; what a friend who opens a shared link sees signed out on a phone (first paint, language, the path to saving the pack and signing up), and whether the sharer is ever asked to share at a moment of success. Find broken or weak links in that loop. Code and a local build with faked Supabase; no real sends.' },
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
  return `You are auditing Stydra (stydra.xyz, an AI study app: notes/topic → flashcards + spaced repetition; Next.js 16 + Supabase + Lemon Squeezy; repo /home/user/Stydra, read-only for you) through ONE lens, to find what stops it earning money. Lens: ${l.lens}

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

const GATE = `Gate (AGENTS.md): npx tsc --noEmit (0); flock ${SP}/heavy.lock -c 'npm run build' (87/87 expected — if your change adds a page, say so and update AGENTS.md's count); npx eslint app components lib scripts tests (must print nothing); flock ${SP}/heavy.lock -c 'STYDRA_GATE=1 npm test' after the build — in this container the output is TAP, so read the totals with grep -E '^# (pass|fail)' and failures with grep '^not ok'. Baseline on main 9c0a936: ${BASELINE} pass / 0 fail. Iterate with tsc and single test files (npx tsx --test tests/<name>.test.ts); the full suite takes ~3.5 minutes and a build ~1 minute.`

function ports(i) { return { app: 3800 + i * 3, fb: 3860 + i * 3, dbg: 9800 + i * 3 } }

function implPrompt(it, i) {
  const p = ports(i)
  return `You are implementing one item of Stydra's w42 wave. Item "${it.key}": ${it.title}. Read your brief first, in full: ${it.brief}

Setup in the worktree you were started in (a fresh git worktree of /home/user/Stydra at main):
  ln -s /home/user/Stydra/node_modules node_modules
  git switch -c million/w42-${it.key}
Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md). Ports: app ${p.app} (next start for measurement; next dev --webpack for quick checks), fake/fb server ${p.fb}, Chrome DBG ${p.dbg}; any Chrome profile under ${W}/${it.key}/. Stop every server and Chrome you start before returning. Reproduce the problem on main FIRST (before editing), then fix, then show it gone.

Up to seven sibling items run in other worktrees (about two at a time). You own ONLY these files: ${JSON.stringify(it.owned_files)} — plus new files you create, the ten i18n dictionaries (append new keys in a block named for your item so merges stay clean), and tests. If the fix truly needs another file, touch it minimally and say so in findings. ${W33_FILES}

${MACHINE}

${HARD_RULES}

${GATE}

Commit on million/w42-${it.key} in this repo's style (read git log -15: full-sentence subjects saying what the student gets), ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

Every behaviour change needs a test that fails on main and passes on your branch; kill at least one mutant of your fix. Keep your context lean (read files by range). Return ok=false with the reason if the brief turned out wrong or you could not finish; never claim a check or number you did not run.`
}

function reviewPrompt(it, i, r) {
  const p = ports(i)
  return `Adversarially review branch ${r.branch} (worktree ${r.worktree_path}) of Stydra against its brief ${it.brief}. Diff: git -C ${r.worktree_path} diff main...${r.branch}.

Your job is to REFUTE that it is correct and shippable. Reproduce the original problem on main yourself; confirm the branch fixes it; hunt regressions on untouched paths, other locales (si, ko at least), signed-out vs signed-in, free vs paid, IG webview UA at 390 and 320 px; tests that pass vacuously (run at least two mutants yourself, shasum backup/restore/verify); files touched outside the brief's ownership. Run the four-check gate in the worktree. ${MACHINE} ${GATE} Ports if you need a server: app ${p.app + 1}, fb ${p.fb + 1}, DBG ${p.dbg + 1}; stop everything after.

${HARD_RULES}

Implementer's report (verify, do not trust): ${JSON.stringify({ gate: r.gate, before: r.reproduced_before, mutants: r.mutants, after: r.measured_after, findings: r.findings }).slice(0, 6000)}

"blocking" = a defect a student or the owner would hit (lost data, a signed-in reader shown a form, a paid feature leaked or a paid user blocked, another user's data exposed, a lost conversion/pixel event, a hydration error, a visible layout jump, a CTA dead before hydration, SEO text or JSON-LD lost, an open redirect, untranslated UI in a non-en locale), a broken gate, the brief's problem not actually fixed, a regression, a vacuous test, or a claimed number that does not reproduce. Style nits are nonblocking. Do not edit files except a temporary mutant you restore.`
}

function fixPrompt(it, i, r, rv) {
  const p = ports(i)
  return `In the git worktree ${r.worktree_path} on branch ${r.branch} (Stydra w42 item ${it.key}, brief ${it.brief}), a reviewer found these blocking defects:
${JSON.stringify(rv.blocking, null, 2)}

For each: confirm it (reproduce where possible), fix the real ones, and refute the wrong ones with evidence. Add or tighten a test per fix and show a mutant it kills. If a part cannot be fixed cleanly, revert that part rather than land it. Re-run the four-check gate. ${MACHINE} ${GATE} Commit on the same branch in the repo's style ending with:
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
const plan = await agent(`You are the planner for Stydra's w42 wave. Three auditors returned candidates (below). Pick UP TO 8 items to build now, each by one engineer in its own git worktree.

Mandatory item "upload-phone-header": w41's upload-box-in-reach (branch million/w41-upload-box-in-reach, commits b189c5c and fix 7e67cfc, brief .claude/million/waves/w41-briefs/upload-box-in-reach.md, and its review in Session 51) was held back because a new account at 320x568 in si/es/fr/pt/de still sees 0 px of the /upload notes box (box top 544 vs the tab bar at 503). The owner chose to fix it properly: redesign /upload's phone header for a new (packless) account so the box starts on the first screen at 320x568 in all ten locales, building on that branch's commits (cherry-pick them first). Write its brief with that as the pass criterion, measured in every locale; it owns app/upload/page.tsx and whatever header component it needs.

Selection rules:
- Money first: first visit → first own pack → studying → coming back → paying. Traffic is tiny (~33 visitors a week, no paying customer yet), so prefer fixes that are plainly right over ones that need measurement to justify.
- Real: verify each pick's evidence yourself in /home/user/Stydra (read-only) before choosing it — drop anything whose evidence does not hold. Merge duplicates.
- Disjoint: no two items may own the same source file (the ten i18n dictionaries and tests excepted, but a test file one item rewrites belongs to it alone). If two good fixes need one file, merge them or pick one.
- Shippable in code alone. Sizes S or M.
- ${W33_FILES}

For each pick write a brief to ${W}/briefs/<key>.md (mkdir -p first): the problem with its evidence (file:line), who hits it and what it costs, the fix, the owned files, what to reproduce before and measure after, the tests that must fail on main, and anything the implementer must not change. Keep each brief under ~60 lines.

Candidates:
${JSON.stringify(pool, null, 1).slice(0, 300000)}

${MACHINE}
${HARD_RULES} You write only the briefs.`, { label: 'plan', phase: 'Plan', model: 'opus', schema: PLAN })

const ITEMS = (plan && plan.items ? plan.items : []).slice(0, 8)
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
  before: x.impl.reproduced_before, after: x.impl.measured_after, findings: x.impl.findings,
  review_verdict: x.review ? x.review.verdict : null,
  review_blocking: x.review ? x.review.blocking : [],
  review_nonblocking: x.review ? x.review.nonblocking : [],
  fix_report: x.fix,
} : { key: x.key, NOT_FINISHED: JSON.stringify(x.impl).slice(0, 1500) })

const integration = await agent(`You are the integrator for Stydra's w42 wave (${ITEMS.length} fixes). Work in /home/user/Stydra: git switch main && git merge --ff-only main-f77con (main-f77con is origin/main 9c0a936 plus one commit adding the w42 script); git fetch origin main and confirm origin/main has not moved past 9c0a936 (if it has, rebase local main onto it). Work on main from then on.

Land (cherry-pick every commit on each branch since its merge-base, oldest first, including fix commits). If a reviewer's blocking finding was neither fixed nor convincingly refuted in fix_report, do NOT land that item. NOT_FINISHED lands nothing. Resolve conflicts in the i18n dictionaries by keeping both blocks; any other conflict: resolve only if obviously mechanical, else skip the later item and record why. After each item, run tsc and the item's own test files; skip (git reset to before it) an item that breaks them.
${JSON.stringify(land, null, 2).slice(0, 60000)}

${MACHINE}

Then:
1. Gate the merged tree: npx tsc --noEmit (0); npm run build (87/87, or update AGENTS.md's Checks and keep tests/docs.test.ts green if the count changed); npx eslint app components lib scripts tests (prints nothing); STYDRA_GATE=1 npm test after the build, read with grep -E '^# (pass|fail)' and grep '^not ok' (fail 0). If i18n keys changed, any doc stating the en.ts key count must match (tests/docs.test.ts).
2. Check the merged tree on a local production build (next start on port 3797, fake Supabase on 3798 with the build made against it, headless Chromium, profiles under ${W}/integrate/, kill switch before the browser, /api/generate and /api/try intercepted): for each landed item, the one check that proves it on the merged tree; plus / and /try render with no hydration warnings (en, si); a hard /dashboard and /upload load each read auth/v1/user once; /upgrade shows 19.99, 39.99 and 149.99. Stop all servers, then rebuild .next with the normal process env.
3. Do NOT push: in this cloud session a push to main needs the owner's yes, which the main session asks for. Copy each brief from ${W}/briefs into .claude/million/waves/w42-briefs/ and commit that on main too. Leave local main at your last commit with a clean tree.
Commit messages in the repo's style (git log -15), ending with exactly:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

${HARD_RULES.replace('Never push (only the integrator pushes). ', 'Never push. ')}

Return plain text: landed items with original and new shas, anything not landed and why, gate numbers, merged-tree checks, the final local main sha, one curl-able production check per landed item (a string or link that will appear on a public page once deployed, or "none: signed-in only"), the planner's dropped line, and each review's nonblocking notes condensed.`, { label: 'integrate', phase: 'Integrate', model: 'opus' })

return { plan: { items: ITEMS.map(x => ({ key: x.key, title: x.title })), dropped: plan ? plan.dropped : null }, results: results.map(x => x && { key: x.key, ok: !!(x.impl && x.impl.ok), blocking: x.review ? x.review.blocking.length : null, fixed: !!x.fix }), integration }
