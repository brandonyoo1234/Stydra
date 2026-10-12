export const meta = {
  name: 'w59-lean-walks',
  description: 'w59 (Mac, lean): the known loose ends and three fresh lenses (how studying feels judged again as one experience, phone overflow in all ten locales on every screen changed since w51, notes, deep dive and podcast walked whole), a planner picks up to 14 fixes, lean implementers and reviewers, one integrator runs the full gate, pushes, checks the deploy and writes Session 69',
  phases: [
    { title: 'Audit', detail: '5 read-only auditors' },
    { title: 'Plan', detail: 'pick up to 16 disjoint, shippable fixes and write briefs' },
    { title: 'Implement', detail: 'one opus implementer per item, own worktree' },
    { title: 'Review', detail: 'skeptical reviewer per item' },
    { title: 'Fix', detail: 'only where a reviewer found a blocking defect' },
    { title: 'Integrate', detail: 'cherry-pick, gate, merged-tree checks, push, verify deploy, session record' },
  ],
}

const SP = '/private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad'
const W = `${SP}/w59`
const BASELINE = 9738

const W33_FILES = `No other wave runs in parallel now (ignore any mention of w33 running). Waves w34-w58 shipped 281 fixes (Sessions 44-68; main 90e3fb1); read .claude/million/SESSIONS.md Session 68 (a), (b), (c), (d) FIRST, then Session 67's and the Session 54 addendum (grep -n '^## Session [45]' for line numbers) and do not re-propose what landed.`

const HARD_RULES = `Hard rules (binding): never print secrets or env values. .env.local Supabase is PRODUCTION — in any harness every Supabase request is answered by your fake and a kill switch fails every non-local request before Chrome starts; never write production data; never call /api/generate or /api/try through a server or on production (intercept them); never load a production page in a browser (curl GET only); never trigger the reminder cron or send a push or an email; never touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no live Anthropic calls. Any local server you start gets the URL of your fake, never the real one; the suite itself pins its own stub env since w39. Never push (only the integrator pushes). Mutation-test with a shasum backup of each file you mutate and restore byte-for-byte.`

const MACHINE = `Machine: the owner's Mac (macOS, 32 GB, Node 24); up to sixteen sibling agents build at once, so iterate with tsc and single test files, run npm run build with NODE_OPTIONS=--max-old-space-size=3072, and if a build dies of memory wait two minutes and retry. Harness browser: the installed Google Chrome, headless, with its own --user-data-dir (never the owner's profile) and a remote-debugging port from your port range.`

const LENSES = [
  { key: "loose-ends", lens: "Known loose ends, read Session 68 (b), (c) and (d) first (all of (d) 3 and 4) and verify each on main 90e3fb1 before sizing it; read code, build only if you must measure. Production's AI is still down for lack of provider credit. From w59: on a health check slower than 2.5 s with nothing stored, the offers are drawn and then withdrawn and upgrade_shown has already fired (hold the event until the answer; say what the smallest honest rule is); a saved shared pack remembered per browser so a second device makes a second copy (ask the server, the packs row can carry its source); a two-press confirm on Stop sharing and New link; the tutor conversation lost on reload (lib/tutor-store.ts, per pack, bounded, cleared on sign-out); the 88 px shift when an outage ends on an open /upgrade tab; the paid-list page failure in the day budget that alerts nobody. From Session 67: the badge unlock moment (once, with something to see, reduced motion honoured) and a next-badge line under the dashboard strip; the 20-letter Sinhala name. Then what still stands of Session 66 (d) 3-4 and 65 (d) 3-4: sign-out's 2.5 s wait, Edit's aria-busy wait, two buttons dealing one session, the dashboard re-read that throws. Owner items to restate, not fix: add Anthropic credit, npm run ai-spend, packs.card_count DDL, the api_usage(created_at) index, the Next bump, LS_VARIANT_PRO_YEARLY, funnel_events DDL. Each candidate: file:line evidence, the smallest fix, EXACTLY which files it touches, grouped so owned files stay disjoint." },
  { key: "study-feel-again", lens: "The owner's standing ask is that studying be so fun people come back, with animation for a correct answer and a real explanation of why a wrong answer is wrong, and that AI text never reads as a machine (no literal ** or #, no em dashes, no 'Great question'). Fourteen waves have touched it; judge it again as a student would, as one experience. With every model route intercepted by canned replies written the way the real prompts ask (read each prompt; include replies that break the rules: markdown marks, an em dash, a three-paragraph explanation, an explanation that only restates the answer), walk on the local build en and ko at 390x844 and 1280x720: a 20-card review with a mix of ratings, a Write-mode session, a 10-question quiz with 4 misses, and the pack study session. For each: what happens at a correct answer, a wrong one, a streak of 5, the halfway point, the last card and the finish (is there something to see and hear each time, is it the same thing every time until it is noise, does it ever delay the next card by more than 400 ms or eat a tap, is it honoured off under reduced motion and the sound setting); the wrong-answer explanation (does it say why the chosen answer is wrong and not only what is right, in two sentences, about this card, readable at 320 px, with a way to ask one follow-up; what is shown while it loads, when it fails, when the outage is on); every place AI text is drawn (explanations, tutor, notes, quiz reasons, grade feedback, study plan) passed through the same cleaner or not (list each renderer and what a ** , a # heading, a table, LaTeX and an em dash become there). Report what is flat, repetitive, slow, untrue or machine-sounding, each with the smallest change; the card prompt in app/api/generate/route.ts is frozen. Walk it on a local production build with a faked Supabase behind the kill switch, in headless installed Chrome at 390x844 and 320x568, in en and ko (and si where text length matters). Every /api AI route is intercepted in-page with canned replies; make NO model calls. Report only what a student would actually feel: something broken, confusing, slow to respond, a dead press, text outside its box, an English string in a ko page, a moment that should feel good and falls flat. Each candidate: selector or file:line, a screenshot path, who hits it, the smallest fix, EXACTLY which files it touches." },
  { key: "phone-overflow-ten-locales", lens: "The owner's standing complaint is text protruding out of boxes on a phone. Sixty fixes have landed since the last full sweep. On the local build, signed in against the fake with long real-shaped data (a 90-character pack title with no spaces in it and one with, a 20-letter Sinhala name, 4-digit streak and XP, an exam 400 days out, a 300-character card front with LaTeX and a URL, a quiz option of 200 characters, a tutor answer with a wide table and a code block), measure at 320x568 and 360x740 in all ten locales (start with de, si, ko, es, fr, then the rest) every screen and every state a w51-w59 fix added or changed: home (quiet day, due day, exam day, outage), dashboard and its nudges, the pack page (edit bar, add card, remove, exam row, share and invite sheets, study session and its finish), review and its finish and next steps, quiz picker rows (Resume, last score), quiz and results and the failed-start screen, /upload in each phase and the ready screen, tutor sheet with the too-long note and the outage note, voice tutor mic-blocked, /solve, notes, deep dive, podcast, /upgrade with the outage line, /auth, /onboarding, /profile and badges, /settings, the share and invite pages, the offline page, every toast and dialog. For each, programmatically: any element whose scrollWidth exceeds its clientWidth or whose rect leaves its parent or the viewport, any text clipped by overflow hidden with no ellipsis or title, any two controls intersecting, any touch target under 44 px, any horizontal page scroll. Report each with locale, viewport, screen, selector, the measured pixels and the smallest fix; group by file so owned files stay disjoint. Walk it on a local production build with a faked Supabase behind the kill switch, in headless installed Chrome at 390x844 and 320x568, in en and ko (and si where text length matters). Every /api AI route is intercepted in-page with canned replies; make NO model calls. Report only what a student would actually feel: something broken, confusing, slow to respond, a dead press, text outside its box, an English string in a ko page, a moment that should feel good and falls flat. Each candidate: selector or file:line, a screenshot path, who hits it, the smallest fix, EXACTLY which files it touches." },
  { key: "walk-notes-deepdive-podcast", lens: "Notes, Live Notes, Deep dive and Podcast recap were given an outage line in w59 and have never been walked as features. Read each page and route first and say in one paragraph what it promises on the page, on /upgrade and on the landing, and which plan it belongs to. Then with their routes intercepted (canned replies shaped as the real prompts ask, including a long one, one cut off at max_tokens, a 429, the month wall, the outage reply, and for anything with audio a canned audio response and a failure), walk on the local build as free and Pro, en and ko, at 390x844 and 1280x720: every way in and whether a free student is told the price of entry before the wait and not after; the wait (what is shown, cancel, leave and return, is a second press a second bill); the result as drawn (headings, lists, math, code, tables, no literal marks), saved or lost on reload and found again from where; edit, copy, export or share if offered and what each really produces; turning the result into cards or a quiz if promised; Live Notes with the microphone denied, unsupported and silent, and a 40-minute session's length limits; the podcast player (play, pause, seek, speed, background tab, the lock screen, a second player started while one plays); what each costs against which quota and whether the count shown is true; and every promise on a selling page about these four that the feature does not keep today. Report what is broken, lost, untrue, double-billed or a dead end. Walk it on a local production build with a faked Supabase behind the kill switch, in headless installed Chrome at 390x844 and 320x568, in en and ko (and si where text length matters). Every /api AI route is intercepted in-page with canned replies; make NO model calls. Report only what a student would actually feel: something broken, confusing, slow to respond, a dead press, text outside its box, an English string in a ko page, a moment that should feel good and falls flat. Each candidate: selector or file:line, a screenshot path, who hits it, the smallest fix, EXACTLY which files it touches." },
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

const GATE = `LEAN gate for you (the owner asked for faster waves; the integrator alone runs the full build and suite): npx tsc --noEmit (0); npx eslint app components lib scripts tests (must print nothing); and every test file you touch or that pins a file you changed (grep -l the file's basename in tests/), one at a time with npx tsx --test tests/<name>.test.ts, plus tests/i18n.test.ts and tests/docs.test.ts if you touched a dictionary, and ALWAYS the whole-tree guards that take seconds: grep -l -i 'ime-enter\\|strip-comments\\|decorative-emoji' tests/*.test.ts and run those files. ALWAYS also run tests/user-scope.test.ts, tests/i18n.test.ts and tests/docs.test.ts (whole-tree guards that a basename grep misses; w48 lost a review round to user-scope). Do NOT run npm run build or the whole npm test UNLESS your item needs a browser measurement — then one build, on your ports, and still not the whole suite. Say in your report exactly which checks you ran. Full-suite baseline on main 90e3fb1 for reference: ${BASELINE} pass / 0 fail.`

function ports(i) { return { app: 3800 + i * 3, fb: 3860 + i * 3, dbg: 9800 + i * 3 } }

function implPrompt(it, i) {
  const p = ports(i)
  return `You are implementing one item of Stydra's w59 wave. Item "${it.key}": ${it.title}. Read your brief first, in full: ${it.brief}

Setup in the worktree you were started in (a fresh git worktree of /Users/brandon/memora at main):
  [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules   # never run ln when node_modules already exists: it plants a self-link inside the shared directory and breaks npm for everyone
  cp /Users/brandon/memora/.env.local .env.local
  git switch -c million/w59-${it.key}
Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md). Ports: app ${p.app} (next start for measurement; next dev --webpack for quick checks), fake/fb server ${p.fb}, Chrome DBG ${p.dbg}; any Chrome profile under ${W}/${it.key}/. Stop every server and Chrome you start before returning. Reproduce the problem on main FIRST (before editing), then fix, then show it gone.

Up to fifteen sibling items run concurrently in other worktrees. You own ONLY these files: ${JSON.stringify(it.owned_files)} — plus new files you create, the ten i18n dictionaries (append new keys in a block named for your item so merges stay clean), and tests. If the fix truly needs another file, touch it minimally and say so in findings. ${W33_FILES}

${MACHINE}

${HARD_RULES}

${GATE}

Commit on million/w59-${it.key} in this repo's style (read git log -15: full-sentence subjects saying what the student gets), ending with:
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
  return `In the git worktree ${r.worktree_path} on branch ${r.branch} (Stydra w59 item ${it.key}, brief ${it.brief}), a reviewer found these blocking defects:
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
const plan = await agent(`You are the planner for Stydra's w59 wave. Six auditors returned candidates (below). Pick UP TO 14 items to build now, in parallel, each by one engineer in its own git worktree. Up to 14, not at least 14: a weak item wastes a worktree.

Selection rules:
- Money first: first visit → first own pack → studying → coming back → paying. Traffic is tiny (~33 visitors a week, no paying customer yet), so prefer fixes that are plainly right over ones that need measurement to justify.
- Real: verify each pick's evidence yourself in /Users/brandon/memora (read-only) before choosing it — drop anything whose evidence does not hold. Merge duplicates.
- Disjoint: no two items may own the same source file (the ten i18n dictionaries and tests excepted, but a test file one item rewrites belongs to it alone). If two good fixes need one file, merge them or pick one.
- Shippable in code alone. Sizes S or M.
- ${W33_FILES}

For each pick write a brief to ${W}/briefs/<key>.md (mkdir -p first): the problem with its evidence (file:line), who hits it and what it costs, the fix, the owned files, what to reproduce before and measure after, the tests that must fail on main, and anything the implementer must not change. Keep each brief under ~60 lines.

Candidates:
${JSON.stringify(pool, null, 1).slice(0, 300000)}

${MACHINE}
${HARD_RULES} You write only the briefs.`, { label: 'plan', phase: 'Plan', model: 'opus', schema: PLAN })

const ITEMS = (plan && plan.items ? plan.items : []).slice(0, 14)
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

const integration = await agent(`You are the integrator for Stydra's w59 wave (${ITEMS.length} fixes from four audits: the loose ends and three fresh lenses; this wave is LEAN: implementers and reviewers did NOT run the build or the full suite, so YOUR gate on the merged tree is the first full one — expect to find and repair cross-item breakage, and drop (git revert) an item you cannot make green in ~20 minutes rather than hold the wave). Work in /Users/brandon/memora on main. Local main is origin/main 90e3fb1 plus one commit adding this wave's script; git fetch origin main first and, if origin/main has moved past 90e3fb1, rebase local main onto it. No other wave runs in parallel. Never force-push; if a push is rejected as non-fast-forward, fetch, rebase, re-run the gate, push again.

Land (cherry-pick every commit on each branch since its merge-base, oldest first, including fix commits). If a reviewer's blocking finding was neither fixed nor convincingly refuted in fix_report, do NOT land that item. NOT_FINISHED lands nothing. Resolve conflicts in the i18n dictionaries by keeping both blocks; any other conflict: resolve only if obviously mechanical, else skip the later item and record why. After each item, run tsc and the item's own test files; skip (git reset to before it) an item that breaks them.
${JSON.stringify(land, null, 2).slice(0, 90000)}
Each field above is cut short so that EVERY item fits; the full implementer, reviewer and fixer reports are the "result" lines of the journal.jsonl in the newest directory under /Users/brandon/.claude/projects/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/subagents/workflows/ (match agentId to its "started" line\'s label). Check that the list above holds ${ITEMS.length} items before you start; if one is missing, read it from the journal.

${MACHINE}

Then:
1. Gate the merged tree: npx tsc --noEmit (0); npm run build (87/87, or update AGENTS.md's Checks in the same commit and keep tests/docs.test.ts green if the count changed); npx eslint app components lib scripts tests (prints nothing); after the build, STYDRA_GATE=1 npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u (fail 0). If i18n keys changed, any doc stating the en.ts key count must match (tests/docs.test.ts).
2. Check the merged tree on a local production build (next start on port 3797, fake Supabase on 3798 with the build made against it, DBG 9797, headless Chrome profiles under ${W}/integrate/, kill switch before the browser, every Supabase request faked, /api/generate and /api/try intercepted, never the live routes): for each landed item, the one check that proves it on the merged tree; plus / and /try render with no hydration warnings (en, si); a hard /dashboard and /upload load each read auth/v1/user once; /upgrade shows 19.99, 39.99 and 149.99. Stop all servers, then rebuild .next with the normal .env.local.
3. Copy each brief from ${W}/briefs into .claude/million/waves/w59-briefs/ and commit that on main.
4. If code landed and the gate is green: git push origin main (it auto-deploys). Wait for the production deployment to be Ready (npx --yes vercel@latest ls stydra; fallback binary /Users/brandon/.npm/_npx/69f9afb961c37556/node_modules/.bin/vercel). On a next/font build failure redeploy the identical source once before diagnosing. Then curl only (never a browser on production): curl -s https://stydra.xyz/api/health/ai ({"ok":true}); curl -sI for / /try /auth /si /upload /upgrade /dashboard (200 or the expected redirect); curl -s https://stydra.xyz/upgrade | grep -c 149.99 (>=1); one curl-able marker per landed item that has a signed-out one. Then run IndexNow exactly once, as its own foreground command with the output kept: npm run indexnow > ${W}/integrate/indexnow.log 2>&1; read that log for the status line, and NEVER re-run it (not on a timeout, not to see the output again, not after a second push of Session notes) — the last two waves pinged twice. Never call /api/generate or /api/try on production.
5. Write "## Session 69" at the end of .claude/million/SESSIONS.md (read Session 68 first and match its shape; keep it tight): where it ran (the owner's Mac again) and the gate numbers; the deploy and the time every before/after read starts from; (a) what shipped per item, one short paragraph each with before → after evidence; (b) unverified; (c) still open: carry Session 53's owner items and owner calls unchanged, plus any new owner calls; (d) next candidates: Session 53's list minus what landed, plus items not landed, the reviewers' non-blocking notes, and what the planner dropped (from ${W}/briefs and the plan's "dropped" line: ${JSON.stringify(plan ? plan.dropped : '').slice(0, 4000)}). Traffic is about 33 visitors a week with no paying customer: claim no funnel effect, only what was measured on the harness. Commit and push (same rebase rule).
Commit messages in the repo's style (git log -15), ending with exactly:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

${HARD_RULES.replace('Never push (only the integrator pushes). ', 'You are the only agent that pushes, and only to origin main. ')} If the merged gate fails and you cannot fix it cleanly, do NOT push code — still write and push the session record with what failed.

Return plain text: landed items with original and new shas, anything not landed and why, gate numbers, merged-tree checks, deploy id/state, curl outputs, indexnow status, the session record sha and the final origin/main sha.`, { label: 'integrate', phase: 'Integrate', model: 'opus' })

return { plan: { items: ITEMS.map(x => ({ key: x.key, title: x.title })), dropped: plan ? plan.dropped : null }, results: results.map(x => x && { key: x.key, ok: !!(x.impl && x.impl.ok), blocking: x.review ? x.review.blocking.length : null, fixed: !!x.fix }), integration }
