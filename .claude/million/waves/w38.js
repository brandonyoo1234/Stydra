export const meta = {
  name: 'w38-wide-sweep',
  description: 'w38: 5 end-to-end auditors plus the verified leftovers of w37 find what stops Stydra earning, a planner picks up to 16 non-overlapping fixes, each built in its own worktree, adversarially reviewed, fixed, then one integrator lands, gates, ships and writes the session record',
  phases: [
    { title: 'Audit', detail: '12 read-only auditors, one per funnel lens' },
    { title: 'Plan', detail: 'pick up to 16 disjoint, shippable fixes and write briefs' },
    { title: 'Implement', detail: 'one opus implementer per item, own worktree' },
    { title: 'Review', detail: 'skeptical reviewer per item' },
    { title: 'Fix', detail: 'only where a reviewer found a blocking defect' },
    { title: 'Integrate', detail: 'cherry-pick, gate, merged-tree checks, push, verify deploy, session record' },
  ],
}

const SP = '/private/tmp/claude-501/-Users-brandon-memora/99b44381-3efb-4d36-84ea-895e82825df3/scratchpad'
const W = `${SP}/w38`
const BASELINE = 7239

const W33_FILES = `No other wave runs in parallel now (ignore any mention of w33 running). Waves w34-w37 shipped 59 fixes (Sessions 44-47; main 3055c13): read .claude/million/SESSIONS.md Session 47 (a), (b), (d) FIRST and do not re-propose what landed.`

const HARD_RULES = `Hard rules (binding): never print secrets or env values. .env.local Supabase is PRODUCTION — in any harness every Supabase request is answered by your fake and a kill switch fails every non-local request before Chrome starts; never write production data; never call /api/generate or /api/try through a server or on production (intercept them); never load a production page in a browser (curl GET only); never trigger the reminder cron or send a push or an email; never touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no live Anthropic calls. Never push (only the integrator pushes). Mutation-test with a shasum backup of each file you mutate and restore byte-for-byte.`

const LENSES = [
  { key: 'onboarding-e2e', lens: 'A brand-new account from signup to the end of the first study session, driven end to end on a local production build with faked Supabase at 390x844 in en, si and ko: /auth signup → /onboarding (every step, reload on each step, Back on each step) → first pack (sample, topic, pasted notes) → study → summary → what the screen tells them to do next. Report every place the flow stalls, loses state, shows the wrong language, or leaves no obvious next press.' },
  { key: 'quiz-and-tools', lens: 'The quiz, weak-spots, mistake journal, study plan, exam-date and solve features as a returning student uses them on a phone: wrong results, state lost on reload, gates that misfire for free/Pro/Max, limits explained badly, results that do not feed back into what to study next. Drive them on a local production build with faked Supabase; /api model routes intercepted.' },
  { key: 'checkout-path', lens: 'From any upgrade prompt to a landed plan: every CheckoutLink/upgrade CTA carries the right variant, billing period, user id and language through signup and through the in-app-browser handoff; the return from checkout (?upgraded=1, purchase watch, plan refresh) on every page; cancel/portal links; what a paid student sees if the webhook is late. Code and local build only — never open a real checkout, never touch Lemon Squeezy.' },
  { key: 'seams', lens: 'The 59 fixes shipped in waves w34-w37 were built in parallel worktrees. Hunt seams between them: two fixes that each add a bar/strip/prompt to the same screen (install bar, browser hint, reminder ask, yearly line, calendar link, unsaved-pack notice, upgrade wall) and now stack or overlap at 320x568 and 390x844 in en/si/de; duplicated helpers that drifted; localStorage keys two features both write; effects that double-fire page_view or reads. Measure on a local production build with faked Supabase.' },
  { key: 'shared-user-sweep', lens: 'Session 47 dropped a verified sweep: 16 bare supabase.auth.getUser() calls across /upload and ~14 other pages where sharedGetUser exists. Confirm each call site, measure auth/v1/user requests per hard load per page on a local production build with faked Supabase, and propose ONE item that converts them all safely (list every file), noting any page where a fresh user read is required (just-bought plan).' },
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

Return up to 5 candidates, best first. Each must be: real (evidence you can point to — file:line, or a reproduction you ran on a local build with a faked Supabase), shippable in code alone by one engineer in one sitting (no owner logins, no Lemon Squeezy/Meta/Vercel env/DB DDL changes, no new email or push sending, no live model calls), and worth money (say who hits it and what it costs). Prefer fewer, surer candidates over many speculative ones; confidence must be honest. Name every file the fix would touch. No style nits, no refactors for their own sake, no copy rewrites of /try.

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

const GATE = `Gate (AGENTS.md): npx tsc --noEmit (0); npm run build (86/86 expected — if your change adds a page, say so); npx eslint app components lib scripts tests (must print nothing); npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u (baseline ${BASELINE} pass / 0 fail). Up to ten builds run on this 32 GB machine at once: iterate with tsc and single test files (npx tsx --test tests/<name>.test.ts), run npm run build with NODE_OPTIONS=--max-old-space-size=3072, and if a build dies of memory, wait two minutes and retry.`

function ports(i) { return { app: 3800 + i * 3, fb: 3860 + i * 3, dbg: 9800 + i * 3 } }

function implPrompt(it, i) {
  const p = ports(i)
  return `You are implementing one item of Stydra's w38 wave. Item "${it.key}": ${it.title}. Read your brief first, in full: ${it.brief}

Setup in the worktree you were started in (a fresh git worktree of /Users/brandon/memora at main):
  ln -s /Users/brandon/memora/node_modules node_modules
  cp /Users/brandon/memora/.env.local .env.local
  git switch -c million/w38-${it.key}
Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md). Ports: app ${p.app} (next start for measurement; next dev --webpack for quick checks), fake/fb server ${p.fb}, Chrome DBG ${p.dbg}; any Chrome profile under ${W}/${it.key}/. Stop every server and Chrome you start before returning. Reproduce the problem on main FIRST (before editing), then fix, then show it gone.

Up to fifteen sibling items run concurrently in other worktrees, plus w33. You own ONLY these files: ${JSON.stringify(it.owned_files)} — plus new files you create, the ten i18n dictionaries (append new keys in a block named for your item so merges stay clean), and tests. If the fix truly needs another file, touch it minimally and say so in findings. ${W33_FILES}

${HARD_RULES}

${GATE}

Commit on million/w38-${it.key} in this repo's style (read git log -15: full-sentence subjects saying what the student gets), ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

Every behaviour change needs a test that fails on main and passes on your branch; kill at least one mutant of your fix. Keep your context lean (read files by range). Return ok=false with the reason if the brief turned out wrong or you could not finish; never claim a check or number you did not run.`
}

function reviewPrompt(it, i, r) {
  const p = ports(i)
  return `Adversarially review branch ${r.branch} (worktree ${r.worktree_path}) of Stydra against its brief ${it.brief}. Diff: git -C ${r.worktree_path} diff main...${r.branch}.

Your job is to REFUTE that it is correct and shippable. Reproduce the original problem on main yourself; confirm the branch fixes it; hunt regressions on untouched paths, other locales (si, ko at least), signed-out vs signed-in, free vs paid, IG webview UA at 390 and 320 px; tests that pass vacuously (run at least two mutants yourself, shasum backup/restore/verify); files touched outside the brief's ownership. Run the four-check gate in the worktree. Ports if you need a server: app ${p.app + 1}, fb ${p.fb + 1}, DBG ${p.dbg + 1}; stop everything after.

${HARD_RULES}

Implementer's report (verify, do not trust): ${JSON.stringify({ gate: r.gate, before: r.reproduced_before, mutants: r.mutants, after: r.measured_after, findings: r.findings }).slice(0, 6000)}

"blocking" = a defect a student or the owner would hit (lost data, a signed-in reader shown a form, a paid feature leaked or a paid user blocked, another user's data exposed, a lost conversion/pixel event, a hydration error, a visible layout jump, a CTA dead before hydration, SEO text or JSON-LD lost, an open redirect, untranslated UI in a non-en locale), a broken gate, the brief's problem not actually fixed, a regression, a vacuous test, or a claimed number that does not reproduce. Style nits are nonblocking. Do not edit files except a temporary mutant you restore.`
}

function fixPrompt(it, i, r, rv) {
  const p = ports(i)
  return `In the git worktree ${r.worktree_path} on branch ${r.branch} (Stydra w38 item ${it.key}, brief ${it.brief}), a reviewer found these blocking defects:
${JSON.stringify(rv.blocking, null, 2)}

For each: confirm it (reproduce where possible), fix the real ones, and refute the wrong ones with evidence. Add or tighten a test per fix and show a mutant it kills. If a part cannot be fixed cleanly, revert that part rather than land it. Re-run the four-check gate. ${GATE} Commit on the same branch in the repo's style ending with:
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
const plan = await agent(`You are the planner for Stydra's w38 wave. Five auditors returned candidates (below). ALSO read /private/tmp/claude-501/-Users-brandon-memora/99b44381-3efb-4d36-84ea-895e82825df3/scratchpad/w38/dropped.md in full: the previous planner verified those candidates but dropped them only for file conflicts inside that wave — they are free now; re-verify and prefer them where the evidence holds. Pick UP TO 16 items to build now, in parallel, each by one engineer in its own git worktree.

Selection rules:
- Money first: prefer what moves a student from first visit → first own pack → studying → coming back → paying. RETURN is the known wall (25 of 37 pack-makers never came back), then conversion.
- Real: verify each pick's evidence yourself in the code (/Users/brandon/memora, read-only) before choosing it — drop anything whose evidence does not hold. Merge duplicates across lenses.
- Disjoint: no two items may own the same source file (the ten i18n dictionaries and tests excepted). If two good fixes need one file, merge them into one item or pick one.
- Shippable in code alone (no owner logins, LS/Meta/Vercel env/DB DDL, no email/push sending, no live model calls). Sizes S or M; an L only if it is clearly the biggest lever.
- ${W33_FILES}
- Up to 16, not at least 16: a weak item wastes a worktree.

For each pick write a brief to ${W}/briefs/<key>.md (mkdir -p first): the problem with its evidence (file:line), who hits it and what it costs, the fix, the owned files, what to reproduce before and measure after, the tests that must fail on main, and anything the implementer must not change. Keep each brief under ~60 lines.

Candidates:
${JSON.stringify(pool, null, 1).slice(0, 400000)}

${HARD_RULES} You write only the briefs.`, { label: 'plan', phase: 'Plan', model: 'opus', schema: PLAN })

const ITEMS = (plan && plan.items ? plan.items : []).slice(0, 16)
log(`plan: ${ITEMS.length} items — ${ITEMS.map(x => x.key).join(', ')}`)
if (!ITEMS.length) return { audits: pool, plan, results: [], integration: 'no items planned' }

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

const integration = await agent(`You are the integrator for Stydra's w38 wave (${ITEMS.length} fixes from a 12-lens funnel audit). Work in /Users/brandon/memora on main.

IMPORTANT: w33 runs in parallel and its own integrator may push to main while you work. Always git fetch and rebase onto the latest origin/main before gating and again right before pushing; if a push is rejected as non-fast-forward, fetch, rebase, re-run the gate, push again. Never force-push. If the tree at /Users/brandon/memora is dirty with someone else's in-progress cherry-picks, wait (check every 3 minutes, up to 60 minutes) rather than touching it; if it stays busy, do your work in a fresh worktree of origin/main and push from there.

Land (cherry-pick every commit on each branch since its merge-base, oldest first, including fix commits). If a reviewer's blocking finding was neither fixed nor convincingly refuted in fix_report, do NOT land that item. NOT_FINISHED lands nothing. Resolve conflicts in the i18n dictionaries by keeping both blocks; any other conflict: resolve only if obviously mechanical, else skip the later item and record why. After each item, run tsc and the item's own test files; skip (git reset to before it) an item that breaks them.
${JSON.stringify(land, null, 2).slice(0, 60000)}

Then:
1. Gate the merged tree: npx tsc --noEmit (0); npm run build (page count; if it changed, update AGENTS.md's Checks in the same commit and keep tests/docs.test.ts green); npx eslint app components lib scripts tests (prints nothing); npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u (fail 0). If i18n keys changed, any doc that states the en.ts key count must match (tests/docs.test.ts).
2. Check the merged tree on a local production build (next start on port 3797, fb 3798, DBG 9797, chrome profiles under ${W}/integrate/, kill switch before Chrome, every Supabase request faked, /api/generate and /api/try intercepted, never the live routes): for each landed item, the one check that proves it on the merged tree; plus / and /try render with no hydration warnings (en, si); /auth signup → /onboarding on the fake; a hard /dashboard load has one auth/v1/user; /upgrade shows 19.99, 39.99 and 149.99 (dummy yearly env if needed, then rebuild clean). Stop all servers.
3. If code landed: push origin main (auto-deploys). Wait for the production deployment Ready (npx --yes vercel@latest ls stydra; fallback /Users/brandon/.npm/_npx/69f9afb961c37556/node_modules/.bin/vercel). On a next/font build failure redeploy the identical source once before diagnosing. Then curl only (never a browser on production): curl -s https://stydra.xyz/api/health/ai ({"ok":true}); curl -sI for / /try /auth /si /upload /upgrade /dashboard (200 or the expected redirect); curl -s https://stydra.xyz/upgrade | grep -c 149.99 (>=1). npm run indexnow once. Never call /api/generate or /api/try on production.
4. Write the NEXT FREE "## Session N" in .claude/million/SESSIONS.md (w33's integrator may have written 43 — read the file end first; match the previous session's shape, keep it tight): (a) what shipped per item, one short paragraph each with before/after evidence; (b) unverified; (c) still open: carry the previous session's owner items unchanged; (d) next candidates: the previous list minus what landed, plus items not landed and the reviewers' non-blocking notes, plus the audit candidates the planner dropped that still look worth doing (from ${W}/briefs and the plan's "dropped" line: ${JSON.stringify(plan.dropped).slice(0, 4000)}). Commit and push (same rebase rule).
Commit messages in the repo's style, ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

${HARD_RULES.replace('Never push (only the integrator pushes). ', '')} If the merged gate fails and you cannot fix it cleanly, do NOT push code — still write the session record with what failed.

Return plain text: landed items and shas, anything not landed and why, gate numbers, merged-tree checks, deploy id/state, curl outputs, indexnow status, session record sha.`, { label: 'integrate', phase: 'Integrate', model: 'opus' })

return { plan: { items: ITEMS.map(x => ({ key: x.key, title: x.title })), dropped: plan.dropped }, results: results.map(x => x && { key: x.key, ok: !!(x.impl && x.impl.ok), blocking: x.review ? x.review.blocking.length : null, fixed: !!x.fix }), integration }
