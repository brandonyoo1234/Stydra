export const meta = {
  name: 'w39-cloud-sweep',
  description: 'w39 (cloud): the sharedGetUser sweep and a suite that is green on any machine, plus up to 6 verified leftovers that touch none of the sweep pages; each built in its own worktree, adversarially reviewed, fixed, then one integrator lands, gates, ships and writes Session 49',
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
const W = `${SP}/w39`
const BASELINE = 7401

const W33_FILES = `No other wave runs in parallel now (ignore any mention of w33 running). Waves w34-w38 shipped 70 fixes (Sessions 44-48; main 46aa79b): read .claude/million/SESSIONS.md Session 48 (a), (b), (c), (d) FIRST (grep -n '^## Session 4[4-8]' for the others) and do not re-propose what landed.`

const HARD_RULES = `Hard rules (binding): never print secrets or env values. The process env's NEXT_PUBLIC_SUPABASE_URL/KEY point at PRODUCTION Supabase (there is no .env.local here) — in any harness every Supabase request is answered by your fake and a kill switch fails every non-local request before Chrome starts; never write production data; never call /api/generate or /api/try through a server or on production (intercept them); never load a production page in a browser (curl GET only); never trigger the reminder cron or send a push or an email; never touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no live Anthropic calls (there is no key). Unset NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (env -u) for every npm test run until suite-any-machine lands; any local server you start gets the URL of your fake, never the real one. Never push (only the integrator pushes). Mutation-test with a shasum backup of each file you mutate and restore byte-for-byte.`

const MACHINE = `Machine: a 4-CPU, 15 GB cloud container (Linux, Node 22); only about two agents run at once. Chromium for harnesses (puppeteer-core / playwright-core, both via node_modules or npx): /opt/pw-browsers/chromium-1194/chrome-linux/chrome, run headless with --no-sandbox. Serialise every heavy step behind one shared lock so two agents never build or run the full suite together: flock ${SP}/heavy.lock -c '<cmd>' for npm run build, the full npm test and any Chrome harness run.`

const LENSES = [
  { key: 'shared-user-sweep', lens: 'Sessions 47 and 48 dropped a verified sweep: bare supabase.auth.getUser() calls on pages where lib/shared-user.ts sharedGetUser exists (grep -rn "auth.getUser()" app components lib; the handoff counted 17 pages and 12 test files that pin the bare call). Confirm each call site, say which hard loads read auth/v1/user more than once today (measure two pages on a local production build with faked Supabase), and propose ONE item that converts them all safely: list every app/component file AND every test file that must change, and any page where a fresh user read is required (a just-bought plan, sign-out, account deletion) and must stay bare.' },
  { key: 'leftovers', lens: 'Re-verify the leftovers Session 48 (d)4 and (d)5 lists (the quiz "Study the N you missed" button never built in w38; /try topic carried through signup; .txt/.md notes uploads; YearlyAlt on /upload\'s Pro link; a rate_month_upgradable code; review-keep-going below the fold at 320 px in si/de and focus lost on the press; the install bar mounting around the 120 px line; the dashboard\'s redundant isInAppBrowser check; and the others). For each: does the evidence still hold on main 46aa79b (file:line), who hits it, and EXACTLY which files the fix touches. Return the best 6, best first.' },
  { key: 'return-path', lens: 'A student who made one pack yesterday comes back today (RETURN is the known wall: most pack-makers never came back). Read the code for every route a returning student lands on first — /dashboard, /review, the PWA start_url, the reminder push/email link targets, /library, a pack page — and find what makes the second visit fail to start studying within one press: stale or missing data, a wrong next action, a wall or prompt in the way, state lost, a slow first paint. Evidence from code (file:line) or a local run on faked Supabase.' },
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

const GATE = `Gate (AGENTS.md): npx tsc --noEmit (0); flock ${SP}/heavy.lock -c 'npm run build' (87/87 expected — if your change adds a page, say so); npx eslint app components lib scripts tests (must print nothing); flock ${SP}/heavy.lock -c 'env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY STYDRA_GATE=1 npm test' — in this container the output is TAP, so read the totals with grep -E '^# (pass|fail)' and failures with grep '^not ok'. Baseline on main here: 7400 pass / 1 fail, the one being plan-refresh-surfaces \"back from checkout with the tutor at 10/10\" (a Node 22 timing failure that item suite-any-machine owns; the owner's Mac reports ${BASELINE} / 0). Any other failure is yours. Iterate with tsc and single test files (npx tsx --test tests/<name>.test.ts); the full suite takes ~3.5 minutes and a build ~1 minute.`

function ports(i) { return { app: 3800 + i * 3, fb: 3860 + i * 3, dbg: 9800 + i * 3 } }

function implPrompt(it, i) {
  const p = ports(i)
  return `You are implementing one item of Stydra's w39 wave. Item "${it.key}": ${it.title}. Read your brief first, in full: ${it.brief}

Setup in the worktree you were started in (a fresh git worktree of /home/user/Stydra at main):
  ln -s /home/user/Stydra/node_modules node_modules
  git switch -c million/w39-${it.key}
Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md). Ports: app ${p.app} (next start for measurement; next dev --webpack for quick checks), fake/fb server ${p.fb}, Chrome DBG ${p.dbg}; any Chrome profile under ${W}/${it.key}/. Stop every server and Chrome you start before returning. Reproduce the problem on main FIRST (before editing), then fix, then show it gone.

Up to seven sibling items run in other worktrees (about two at a time). You own ONLY these files: ${JSON.stringify(it.owned_files)} — plus new files you create, the ten i18n dictionaries (append new keys in a block named for your item so merges stay clean), and tests. If the fix truly needs another file, touch it minimally and say so in findings. ${W33_FILES}

${MACHINE}

${HARD_RULES}

${GATE}

Commit on million/w39-${it.key} in this repo's style (read git log -15: full-sentence subjects saying what the student gets), ending with:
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
  return `In the git worktree ${r.worktree_path} on branch ${r.branch} (Stydra w39 item ${it.key}, brief ${it.brief}), a reviewer found these blocking defects:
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
const FIXED = { key: 'suite-any-machine', title: 'The suite is green on any machine and never reaches the real Supabase', brief: `${W}/briefs/suite-any-machine.md`, owned_files: ['tests/checkout-plan-refresh.test.ts', 'tests/funnel-try-body-cap.test.ts', 'tests/try-photo.test.ts', 'tests/plan-refresh-surfaces.test.ts', 'tests/plan-refresh-stub.ts'], why: 'a gate that is red in the cloud and two tests that build a client for production' }
const plan = await agent(`You are the planner for Stydra's w39 wave. Three auditors returned candidates (below). Pick UP TO 7 items to build now, each by one engineer in its own git worktree (an 8th item, suite-any-machine, is already fixed: it owns ${JSON.stringify(FIXED.owned_files)}; do not pick anything touching those).

Mandatory: item "shared-user-sweep" — convert every bare supabase.auth.getUser() that should share the read to lib/shared-user.ts sharedGetUser, as ONE item that owns every page/component file it touches and every test file that pins the bare call. Verify its file list yourself (grep). Keep bare any call that needs a fresh read and say why in the brief.

Then up to 6 more, from the candidates, that touch NONE of the sweep's files (that was the reason this sweep kept being dropped: it collides with page edits; the sweep wins every collision this wave).

Selection rules:
- Money first: first visit → first own pack → studying → coming back → paying. RETURN is the known wall; traffic is tiny (~33 visitors a week, no paying customer), so prefer fixes that are plainly right over ones that need measurement.
- Real: verify each pick's evidence yourself in /home/user/Stydra (read-only) before choosing it — drop anything whose evidence does not hold. Merge duplicates.
- Disjoint: no two items may own the same source file (the ten i18n dictionaries and tests excepted, but a test file one item rewrites belongs to it alone).
- Shippable in code alone. Sizes S or M.
- ${W33_FILES}

For each pick write a brief to ${W}/briefs/<key>.md (mkdir -p first): the problem with its evidence (file:line), who hits it and what it costs, the fix, the owned files, what to reproduce before and measure after, the tests that must fail on main, and anything the implementer must not change. Keep each brief under ~60 lines.

Candidates:
${JSON.stringify(pool, null, 1).slice(0, 300000)}

${MACHINE}
${HARD_RULES} You write only the briefs.`, { label: 'plan', phase: 'Plan', model: 'opus', schema: PLAN })

const ITEMS = [FIXED, ...(plan && plan.items ? plan.items : []).filter(x => x.key !== FIXED.key).slice(0, 7)]
log(`plan: ${ITEMS.length} items — ${ITEMS.map(x => x.key).join(', ')}`)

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

const integration = await agent(`You are the integrator for Stydra's w39 wave (${ITEMS.length} fixes). Work in /home/user/Stydra (its checkout is on branch main-f77con at 46aa79b, identical to origin/main): git fetch origin main, then git switch -C main origin/main — the integration happens on a local main.

Land (cherry-pick every commit on each branch since its merge-base, oldest first, including fix commits). Land suite-any-machine FIRST, so the full suite runs with the process env from then on. If a reviewer's blocking finding was neither fixed nor convincingly refuted in fix_report, do NOT land that item. NOT_FINISHED lands nothing. Resolve conflicts in the i18n dictionaries by keeping both blocks; any other conflict: resolve only if obviously mechanical, else skip the later item and record why. After each item, run tsc and the item's own test files; skip (git reset to before it) an item that breaks them.
${JSON.stringify(land, null, 2).slice(0, 60000)}

${MACHINE}

Then:
1. Gate the merged tree: npx tsc --noEmit (0); npm run build (87/87; if the page count changed, update AGENTS.md's Checks in the same commit and keep tests/docs.test.ts green); npx eslint app components lib scripts tests (prints nothing); STYDRA_GATE=1 npm test after the build, read with grep -E '^# (pass|fail)' and grep '^not ok' (fail 0 — if suite-any-machine did not land, run with env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and the one known plan-refresh-surfaces failure is the only one allowed; say so). If i18n keys changed, any doc that states the en.ts key count must match (tests/docs.test.ts).
2. Check the merged tree on a local production build (next start on port 3797, fake Supabase on 3798 with the build made against it, Chromium headless, profiles under ${W}/integrate/, kill switch before the browser, /api/generate and /api/try intercepted): for each landed item, the one check that proves it on the merged tree; plus / and /try render with no hydration warnings (en, si); a hard /dashboard and /upload load each read auth/v1/user once; /upgrade shows 19.99, 39.99 and 149.99. Stop all servers.
3. If code landed: first record the production fingerprint (curl -s https://stydra.xyz/ | grep -o '/_next/static/chunks/[^"]*' | sort | md5sum). git push origin main (Vercel auto-deploys main; the owner's standing rule for these waves), then git push origin main:main-f77con. There is no Vercel CLI here: watch the deploy through GitHub — ToolSearch "select:mcp__github__get_commit,mcp__github__list_commits" style tools on brandonyoo1234/Stydra (commit statuses / check runs posted by Vercel), and poll the curl fingerprint every 60 s for up to 15 minutes until it changes. If Vercel reports a failed build that is the known next/font fetch flake ("next/font/google ... exactly one entry"), the session-record commit in step 5 is itself a redeploy of identical code — push it and watch that one. Then curl only (never a browser on production): curl -s https://stydra.xyz/api/health/ai ({"ok":true}); curl -sI for / /try /auth /si /upload /upgrade /dashboard (200 or the expected redirect); curl -s https://stydra.xyz/upgrade | grep -c 149.99 (>=1); one curl that proves a landed item's text or chunk is live. npm run indexnow once and keep its status line. Never call /api/generate or /api/try on production.
4. Write "## Session 49" at the end of .claude/million/SESSIONS.md, matching Session 48's shape, tight: header line naming what shipped; gate line; (a) what shipped per item, before/after evidence; (b) unverified (say plainly: this wave ran in a cloud container — no Vercel logs, no Supabase reads, deploy seen only through GitHub statuses and curl); (c) still open: carry Session 48's owner items and owner calls unchanged, plus any new owner calls; (d) next candidates: Session 48's list minus what landed, plus items not landed, the reviewers' non-blocking notes, and the planner's dropped list (${JSON.stringify(plan ? plan.dropped : '').slice(0, 4000)}). Also copy each brief from ${W}/briefs into .claude/million/waves/w39-briefs/ (the scratchpad does not survive this container). Commit and push to origin main and origin main-f77con (fetch first; never force-push; if rejected, rebase onto origin/main, re-gate, push).
Commit messages in the repo's style (git log -15), ending with exactly:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

${HARD_RULES.replace('Never push (only the integrator pushes). ', '')} If the merged gate fails and you cannot fix it cleanly, do NOT push code — still write the session record with what failed and push only that.

Return plain text: landed items and shas, anything not landed and why, gate numbers, merged-tree checks, deploy evidence, curl outputs, indexnow status, session record sha.`, { label: 'integrate', phase: 'Integrate', model: 'opus' })

return { plan: { items: ITEMS.map(x => ({ key: x.key, title: x.title })), dropped: plan ? plan.dropped : null }, results: results.map(x => x && { key: x.key, ok: !!(x.impl && x.impl.ok), blocking: x.review ? x.review.blocking.length : null, fixed: !!x.fix }), integration }
