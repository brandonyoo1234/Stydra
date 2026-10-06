export const meta = {
  name: 'w46-lean',
  description: 'w46 (Mac, lean): no audit phase; a planner picks up to 12 fixes straight from Session 55 (c)/(d); implementers run tsc, eslint and their own tests only; reviewers work from the diff; one integrator runs the full gate, pushes, checks the deploy and writes Session 56',
  phases: [
    { title: 'Plan', detail: 'pick up to 16 disjoint, shippable fixes and write briefs' },
    { title: 'Implement', detail: 'one opus implementer per item, own worktree' },
    { title: 'Review', detail: 'skeptical reviewer per item' },
    { title: 'Fix', detail: 'only where a reviewer found a blocking defect' },
    { title: 'Integrate', detail: 'cherry-pick, gate, merged-tree checks, push, verify deploy, session record' },
  ],
}

const SP = '/private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad'
const W = `${SP}/w46`
const BASELINE = 8070

const W33_FILES = `No other wave runs in parallel now (ignore any mention of w33 running). Waves w34-w45 shipped 133 fixes (Sessions 44-55; main 174eaf6); read .claude/million/SESSIONS.md Session 55 (a), (b), (c), (d) FIRST, then the Session 54 addendum and the (d) lists of Sessions 52-54 (grep -n '^## Session [45]' for line numbers) and do not re-propose what landed.`

const HARD_RULES = `Hard rules (binding): never print secrets or env values. .env.local Supabase is PRODUCTION — in any harness every Supabase request is answered by your fake and a kill switch fails every non-local request before Chrome starts; never write production data; never call /api/generate or /api/try through a server or on production (intercept them); never load a production page in a browser (curl GET only); never trigger the reminder cron or send a push or an email; never touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no live Anthropic calls. Any local server you start gets the URL of your fake, never the real one; the suite itself pins its own stub env since w39. Never push (only the integrator pushes). Mutation-test with a shasum backup of each file you mutate and restore byte-for-byte.`

const MACHINE = `Machine: the owner's Mac (macOS, 32 GB, Node 24); up to sixteen sibling agents build at once, so iterate with tsc and single test files, run npm run build with NODE_OPTIONS=--max-old-space-size=3072, and if a build dies of memory wait two minutes and retry. Harness browser: the installed Google Chrome, headless, with its own --user-data-dir (never the owner's profile) and a remote-debugging port from your port range.`

const LENSES = [
  { key: "w44-study-loop", lens: "Re-verify on main 174eaf6 what Session 54 (d)5 leaves open in the study loop: outbox-reread (/review saying all caught up when 20 new cards were rated offline with more unseen behind; stale comment lib/rating-outbox.ts:17-18), bottom-nav-guard (lib/supabase-lazy.ts:83 catch recording every rejection as a chunk failure; the Review tab pressed on /review), solve-wall (the wall arriving moves the answer 71-220 px; Try another problem under the wall clears the kept answer; the tutor composer live at quota), quiz-share-link (share text and card still say Try it with yours / stydra.xyz/try; Share button 39 px tall), refund-pins (study-plan as an eleventh site), and the empty-state plain Links on /review and /weak-spots. For each: does the evidence hold (file:line, or a run on a local production build with a faked Supabase behind the kill switch), who hits it, EXACTLY which files the fix touches." },
  { key: "w44-public-pages", lens: "Re-verify on main 174eaf6 what Session 54 (d)5 and the Session 54 addendum leave open on public and first-visit pages: landing-nav es@320 with no slack (row 2.7 px over), first-paint (si desktop residual shift; English Forgot password? until the dictionary loads), footer-prefetch (ConsentStrip /privacy#choices prefetch), share-head (app/layout.tsx:135 old twitter:description default), upload (I have notes to paste opening the topic field for an hour after a stranger's topic press), invite-title-font (Session 54 (d)2: the one-line shareFirstPaintStyle change, measure first), and whether the wordmark-dropping headers on /upgrade, the locale landings and the shared pack can keep the wordmark with a smaller fix. curl a local production build; measure layout in headless Chrome with a faked Supabase. No copy rewrites of /try. For each: does the evidence hold (file:line, or a run on a local production build with a faked Supabase behind the kill switch), who hits it, EXACTLY which files the fix touches." },
  { key: "ai-voice", lens: "The owner's complaint (2026-10-05): AI text in Stydra feels unnatural \u2014 raw **markdown** asterisks shown literally, em dashes, stock openers like 'Your cards show that'. The quiz explanation and grade feedback were fixed (lib/explain-prompt.ts, plainProse in lib/model-json.ts, tests/explain-voice.test.ts; read them and the Session 54 addendum). Audit EVERY other place model text reaches a student: tutor/chat, /solve steps and answer, deep-dive, study plan, summary and concepts on the pack page, podcast recap, notes, weak-spots advice, sample/demo decks in the repo. For each: where is the prompt (file:line), how is the reply rendered (markdown renderer or plain text?), can raw markdown or LaTeX leak as literal characters, does the prompt ask for the stiff voice. Read code and stored fixtures only; make NO model calls. Propose per-surface fixes sized S/M that reuse plainProse or the explain-prompt voice rules, each with a test that fails on a reply containing **bold**, a heading, or an em dash where the surface renders plain text. Do not touch app/api/generate/route.ts's card prompt (three waves of failed experiments; frozen)." },
  { key: "study-fun", lens: "The owner asked (2026-10-05) that studying be 'so fun that people keep coming back', with animations for correct answers. Shipped so far (Session 54 addendum): quiz pop/shake/streak burst, ExplainPanel, RatingFlourish on /review and the pack study screen (components/study-fx/, lib/study-fx.ts, app/globals.css study-fx-*). Audit what is still flat or broken, on a local production build with a faked Supabase in headless Chrome at 390 px, with and without prefers-reduced-motion: no streak badge on the pack study screen or /review (needs a non-quiz key in ten dictionaries); Next stays disabled while the explanation loads; quiz results screen and the end of a review session (is there a finish moment? QuizCelebration use); the flip on the pack study card; rating buttons 42 px tall on the pack page; the daily review completion and streak on the home; sound/haptics are out of scope. Propose only S/M items that add no dependency, respect reduced motion, keep 44 px targets and cause zero layout shift, each with what to measure. For each: does the evidence hold (file:line, or a run on a local production build with a faked Supabase behind the kill switch), who hits it, EXACTLY which files the fix touches." },
  { key: "phone-overflow-rest", lens: "The owner asked (2026-10-05): on mobile some text protrudes out of boxes, fix everything. Session 54 addendum fixed /, /upgrade, /try, shared pack, signed-in home, friends, solve, onboarding, settings and the quiz (tests/public-phone-overflow.test.ts, tests/mobile-overflow-app.test.ts, tests/quiz-overflow.test.ts). Sweep everything NOT yet swept, on a local production build with a faked Supabase in headless Chrome at 320, 360 and 390 px in en, ko, de, si and ja, seeding long unbroken tokens (60+ chars, a long URL, a long Korean string) into every user- or model-supplied string: /pack/[id] (title, summary, concepts, cards list, study card faces, tutor, deep dive), /review, /weak-spots, /notes, /upload (file names, errors), /auth and /continue, /invite/[token], /dashboard pieces, /friends invites, /leaderboard if any, podcast, study plan, toasts/banners/modals, the install bar, the bottom nav labels in de/si, /vs pages, legal pages, 404. Measure document scrollWidth vs clientWidth and every element whose right edge passes its box; report each with selector, file:line, px over, and the smallest class change (min-w-0, wrap-anywhere, truncate). Group findings into file-disjoint candidates." },
  { key: "drops-and-debt", lens: "Session 54 (d)3 and (d)4. (d)4: items dropped by the w44 planner \u2014 re-verify each on main 174eaf6 and say plainly whether it is worth a worktree NOW: the signed-out or other-account paid return; ?lang= precedence on /share; /upload edits lost after a lost save reply; rate_month_upgradable. (d)3 = Session 48 (d)2, still not done as a review: adversarially review WITH MUTANTS the fixes that shipped on a reviewer's second pass or with no review \u2014 the three w44 fix-pass items (landing-nav-overflow, footer-prefetch, meta-filter), the Session 54 addendum's eight cherry-picks (never adversarially reviewed: explain voice, study-fx, quiz overflow, grade plain prose, the two overflow sweeps), then w38/w37/w36's as time allows. Mutate in a scratch worktree of your own (shasum backup, restore byte-for-byte) \u2014 never in /Users/brandon/memora itself. Report as candidates only REAL defects a student or the owner would hit, or a money/data-loss/auth behaviour no test pins, with the mutant and the test that should have caught it." },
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

const GATE = `LEAN gate for you (the owner asked for faster waves; the integrator alone runs the full build and suite): npx tsc --noEmit (0); npx eslint app components lib scripts tests (must print nothing); and every test file you touch or that pins a file you changed (grep -l the file's basename in tests/), one at a time with npx tsx --test tests/<name>.test.ts, plus tests/i18n.test.ts and tests/docs.test.ts if you touched a dictionary. Do NOT run npm run build or the whole npm test UNLESS your item needs a browser measurement — then one build, on your ports, and still not the whole suite. Say in your report exactly which checks you ran. Full-suite baseline on main 174eaf6 for reference: ${BASELINE} pass / 0 fail.`

function ports(i) { return { app: 3800 + i * 3, fb: 3860 + i * 3, dbg: 9800 + i * 3 } }

function implPrompt(it, i) {
  const p = ports(i)
  return `You are implementing one item of Stydra's w46 wave. Item "${it.key}": ${it.title}. Read your brief first, in full: ${it.brief}

Setup in the worktree you were started in (a fresh git worktree of /Users/brandon/memora at main):
  [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules   # never run ln when node_modules already exists: it plants a self-link inside the shared directory and breaks npm for everyone
  cp /Users/brandon/memora/.env.local .env.local
  git switch -c million/w46-${it.key}
Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md). Ports: app ${p.app} (next start for measurement; next dev --webpack for quick checks), fake/fb server ${p.fb}, Chrome DBG ${p.dbg}; any Chrome profile under ${W}/${it.key}/. Stop every server and Chrome you start before returning. Reproduce the problem on main FIRST (before editing), then fix, then show it gone.

Up to eleven sibling items run concurrently in other worktrees. You own ONLY these files: ${JSON.stringify(it.owned_files)} — plus new files you create, the ten i18n dictionaries (append new keys in a block named for your item so merges stay clean), and tests. If the fix truly needs another file, touch it minimally and say so in findings. ${W33_FILES}

${MACHINE}

${HARD_RULES}

${GATE}

Commit on million/w46-${it.key} in this repo's style (read git log -15: full-sentence subjects saying what the student gets), ending with:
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
  return `In the git worktree ${r.worktree_path} on branch ${r.branch} (Stydra w46 item ${it.key}, brief ${it.brief}), a reviewer found these blocking defects:
${JSON.stringify(rv.blocking, null, 2)}

For each: confirm it (reproduce where possible), fix the real ones, and refute the wrong ones with evidence. Add or tighten a test per fix and show a mutant it kills. If a part cannot be fixed cleanly, revert that part rather than land it. Re-run the lean gate below. ${MACHINE} ${GATE} Commit on the same branch in the repo's style ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
${HARD_RULES} Ports: app ${p.app + 2}, fb ${p.fb + 2}, DBG ${p.dbg + 2}. Return a short plain-text report: each defect → fixed/refuted/reverted with evidence, new commit shas, gate numbers.`
}

const pool = 'none: no audit phase this wave'

// ---------- Plan ----------
phase('Plan')
const plan = await agent(`You are the planner for Stydra's w46 wave. There is NO audit phase this wave (speed). Your candidates are Session 55's own lists in /Users/brandon/memora/.claude/million/SESSIONS.md: (c) 'New owner calls from w45' that are plainly defects, (d)4 planner drops and (d)6 non-blocking review notes — each already has a reviewer's evidence. Start with what a student would feel: the quiz double tap on a short phone that lands on the sticky Next and skips a question (a regression w45 landed knowingly — fix it properly, e.g. Next not accepting a press for a few hundred ms after it appears or not overlapping the last option); several metered explain calls left in flight by fast Next presses (abort or dedupe); the recall finish burst firing at 0 correct; the podcast cleaner eating 'Host:'/'Narrator:' as first words and leaking _[music]_, ---, '> ', 'Host 1:', '진행자:'; the run badge and streak days on the PACK study screen; a renderer so stored study plans lose their markdown; the voice tutor page drawing raw m.content; solve prose leaks (language tag of a fenced opener, single-star, **H**2O); plainProse dash cases; Study again during the confetti burst; /try og vs twitter description. Pick UP TO 12 items to build now, in parallel, each by one engineer in its own git worktree. Up to 12, not at least 12: a weak item wastes a worktree.

Selection rules:
- Money first: first visit → first own pack → studying → coming back → paying. Traffic is tiny (~33 visitors a week, no paying customer yet), so prefer fixes that are plainly right over ones that need measurement to justify.
- Real: verify each pick's evidence yourself in /Users/brandon/memora (read-only) before choosing it — drop anything whose evidence does not hold. Merge duplicates.
- Disjoint: no two items may own the same source file (the ten i18n dictionaries and tests excepted, but a test file one item rewrites belongs to it alone). If two good fixes need one file, merge them or pick one.
- Shippable in code alone. Sizes S or M.
- ${W33_FILES}

For each pick write a brief to ${W}/briefs/<key>.md (mkdir -p first): the problem with its evidence (file:line), who hits it and what it costs, the fix, the owned files, what to reproduce before and measure after, the tests that must fail on main, and anything the implementer must not change. Keep each brief under ~60 lines.

Do not pick: anything Session 55 marks 'as on main' with near-zero reach, the frozen card prompt in app/api/generate/route.ts, pricing or meter changes, anything needing an owner login.

${MACHINE}
${HARD_RULES} You write only the briefs.`, { label: 'plan', phase: 'Plan', model: 'opus', schema: PLAN })

const ITEMS = (plan && plan.items ? plan.items : []).slice(0, 12)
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

const integration = await agent(`You are the integrator for Stydra's w46 wave (${ITEMS.length} fixes picked by the planner straight from Session 55's (c) and (d) lists; this wave is LEAN: implementers and reviewers did NOT run the build or the full suite, so YOUR gate on the merged tree is the first full one — expect to find and repair cross-item breakage, and drop (git revert) an item you cannot make green in ~20 minutes rather than hold the wave). Work in /Users/brandon/memora on main. Local main is origin/main 174eaf6 plus one commit adding this wave's script; git fetch origin main first and, if origin/main has moved past 174eaf6, rebase local main onto it. No other wave runs in parallel. Never force-push; if a push is rejected as non-fast-forward, fetch, rebase, re-run the gate, push again.

Land (cherry-pick every commit on each branch since its merge-base, oldest first, including fix commits). If a reviewer's blocking finding was neither fixed nor convincingly refuted in fix_report, do NOT land that item. NOT_FINISHED lands nothing. Resolve conflicts in the i18n dictionaries by keeping both blocks; any other conflict: resolve only if obviously mechanical, else skip the later item and record why. After each item, run tsc and the item's own test files; skip (git reset to before it) an item that breaks them.
${JSON.stringify(land, null, 2).slice(0, 90000)}

${MACHINE}

Then:
1. Gate the merged tree: npx tsc --noEmit (0); npm run build (87/87, or update AGENTS.md's Checks in the same commit and keep tests/docs.test.ts green if the count changed); npx eslint app components lib scripts tests (prints nothing); after the build, STYDRA_GATE=1 npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u (fail 0). If i18n keys changed, any doc stating the en.ts key count must match (tests/docs.test.ts).
2. Check the merged tree on a local production build (next start on port 3797, fake Supabase on 3798 with the build made against it, DBG 9797, headless Chrome profiles under ${W}/integrate/, kill switch before the browser, every Supabase request faked, /api/generate and /api/try intercepted, never the live routes): for each landed item, the one check that proves it on the merged tree; plus / and /try render with no hydration warnings (en, si); a hard /dashboard and /upload load each read auth/v1/user once; /upgrade shows 19.99, 39.99 and 149.99. Stop all servers, then rebuild .next with the normal .env.local.
3. Copy each brief from ${W}/briefs into .claude/million/waves/w46-briefs/ and commit that on main.
4. If code landed and the gate is green: git push origin main (it auto-deploys). Wait for the production deployment to be Ready (npx --yes vercel@latest ls stydra; fallback binary /Users/brandon/.npm/_npx/69f9afb961c37556/node_modules/.bin/vercel). On a next/font build failure redeploy the identical source once before diagnosing. Then curl only (never a browser on production): curl -s https://stydra.xyz/api/health/ai ({"ok":true}); curl -sI for / /try /auth /si /upload /upgrade /dashboard (200 or the expected redirect); curl -s https://stydra.xyz/upgrade | grep -c 149.99 (>=1); one curl-able marker per landed item that has a signed-out one. Then npm run indexnow exactly once. Never call /api/generate or /api/try on production.
5. Write "## Session 56" at the end of .claude/million/SESSIONS.md (read Session 55 first and match its shape; keep it tight): where it ran (the owner's Mac again) and the gate numbers; the deploy and the time every before/after read starts from; (a) what shipped per item, one short paragraph each with before → after evidence; (b) unverified; (c) still open: carry Session 53's owner items and owner calls unchanged, plus any new owner calls; (d) next candidates: Session 53's list minus what landed, plus items not landed, the reviewers' non-blocking notes, and what the planner dropped (from ${W}/briefs and the plan's "dropped" line: ${JSON.stringify(plan ? plan.dropped : '').slice(0, 4000)}). Traffic is about 33 visitors a week with no paying customer: claim no funnel effect, only what was measured on the harness. Commit and push (same rebase rule).
Commit messages in the repo's style (git log -15), ending with exactly:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

${HARD_RULES.replace('Never push (only the integrator pushes). ', 'You are the only agent that pushes, and only to origin main. ')} If the merged gate fails and you cannot fix it cleanly, do NOT push code — still write and push the session record with what failed.

Return plain text: landed items with original and new shas, anything not landed and why, gate numbers, merged-tree checks, deploy id/state, curl outputs, indexnow status, the session record sha and the final origin/main sha.`, { label: 'integrate', phase: 'Integrate', model: 'opus' })

return { plan: { items: ITEMS.map(x => ({ key: x.key, title: x.title })), dropped: plan ? plan.dropped : null }, results: results.map(x => x && { key: x.key, ok: !!(x.impl && x.impl.ok), blocking: x.review ? x.review.blocking.length : null, fixed: !!x.fix }), integration }
