export const meta = {
  name: 'w66-whiteboard-core',
  description: 'w66 (Mac, small, Pro plan): the tutor whiteboard core with no AI call: one designer fixes the board language and writes up to 3 briefs (engine, renderer, one small carried fix), lean implementers and reviewers, one integrator gates, renders fixture boards on the merged tree, pushes, checks the deploy and writes Session 76',
  phases: [
    { title: 'Design', detail: 'one read-only designer writes SPEC.md, the types contract and up to 3 briefs' },
    { title: 'Implement', detail: 'one opus implementer per item, own worktree' },
    { title: 'Review', detail: 'skeptical reviewer per item' },
    { title: 'Fix', detail: 'only where a reviewer found a blocking defect' },
    { title: 'Integrate', detail: 'cherry-pick, gate, fixture boards on the merged tree, push, verify deploy, session record' },
  ],
}

// Outside any session scratchpad, as w65.
const W = '/Users/brandon/.stydra-waves/w66'
const BASELINE = 10157

// The owner's own words for the next four waves; this wave builds only part 1's core.
const OWNER_SPEC = '.claude/million/waves/w66-owner-spec.md'

const W33_FILES = `No other wave runs in parallel now. Waves w34-w65 shipped 316 fixes (Sessions 44-75; main 41002797); read .claude/million/SESSIONS.md Session 75 (0) and (d) FIRST and the owner's spec ${OWNER_SPEC} in full. This wave is w66 of four: w66 builds the whiteboard's engine and renderer with NO AI call and does not yet show it to any student; w67 makes the tutor's existing reply carry board steps, syncs it to speech, gates it and runs the owner's approved live test; w68 redesigns /voice-tutor around the board; w69 redesigns the landing page. Do not do w67-w69 work here.`

const HARD_RULES = `Hard rules (binding): never print secrets or env values. .env.local Supabase is PRODUCTION — in any harness every Supabase request is answered by your fake and a kill switch fails every non-local request before Chrome starts; never write production data; never call /api/generate or /api/try through a server or on production (intercept them); never load a production page in a browser (curl GET only); never trigger the reminder cron or send a push or an email; never touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no live Anthropic calls. Any local server you start gets the URL of your fake, never the real one; the suite itself pins its own stub env since w39. Never push (only the integrator pushes). Mutation-test with a shasum backup of each file you mutate and restore byte-for-byte.`

const MACHINE = `Machine: the owner's Mac (macOS, 32 GB, Node 24); up to five sibling agents build at once, so iterate with tsc and single test files, run npm run build with NODE_OPTIONS=--max-old-space-size=3072, and if a build dies of memory wait two minutes and retry. Harness browser: the installed Google Chrome, headless, with its own --user-data-dir (never the owner's profile) and a remote-debugging port from your port range.`

const SPEC_DIR = `${W}/spec`

const DESIGN = {
  type: 'object',
  properties: {
    spec: { type: 'string', description: 'absolute path of SPEC.md' },
    types: { type: 'string', description: 'absolute path of the types.ts contract' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' }, title: { type: 'string' }, brief: { type: 'string' },
          owned_files: { type: 'array', items: { type: 'string' } }, why: { type: 'string' },
        },
        required: ['key', 'title', 'brief', 'owned_files', 'why'],
      },
    },
    dropped: { type: 'string' },
  },
  required: ['spec', 'types', 'items', 'dropped'],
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

const GATE = `LEAN gate for you (the owner asked for faster waves; the integrator alone runs the full build and suite): npx tsc --noEmit (0); npx eslint app components lib scripts tests (must print nothing); and every test file you touch or that pins a file you changed (grep -l the file's basename in tests/), one at a time with npx tsx --test tests/<name>.test.ts, plus tests/i18n.test.ts and tests/docs.test.ts if you touched a dictionary, and ALWAYS the three whole-tree guards by name (do NOT grep for them: nearly every test imports strip-comments, so a content grep matches ~600 files): tests/ime-enter.test.ts, tests/strip-comments.test.ts, tests/decorative-emoji.test.ts. ALWAYS also run tests/user-scope.test.ts, tests/i18n.test.ts and tests/docs.test.ts (whole-tree guards that a basename grep misses; w48 lost a review round to user-scope). Do NOT run npm run build or the whole npm test UNLESS your item needs a browser measurement — then one build, on your ports, and still not the whole suite. Say in your report exactly which checks you ran. Full-suite baseline on main 41002797 for reference: ${BASELINE} pass / 0 fail.`

function ports(i) { return { app: 3800 + i * 3, fb: 3860 + i * 3, dbg: 9800 + i * 3 } }

function implPrompt(it, i) {
  const p = ports(i)
  return `You are implementing one item of Stydra's w66 whiteboard wave. Item "${it.key}": ${it.title}. Read your brief first, in full: ${it.brief}

Setup in the worktree you were started in (a fresh git worktree of /Users/brandon/memora at main):
  [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules   # never run ln when node_modules already exists: it plants a self-link inside the shared directory and breaks npm for everyone
  cp /Users/brandon/memora/.env.local .env.local
  git switch -c million/w66-${it.key}
Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md). Ports: app ${p.app} (next start for measurement; next dev --webpack for quick checks), fake/fb server ${p.fb}, Chrome DBG ${p.dbg}; any Chrome profile under ${W}/${it.key}/. Stop every server and Chrome you start before returning. Reproduce the problem on main FIRST (before editing), then fix, then show it gone.

Up to four sibling items run concurrently in other worktrees. You own ONLY these files: ${JSON.stringify(it.owned_files)} — plus new files you create, the ten i18n dictionaries (append new keys in a block named for your item so merges stay clean), and tests. If the fix truly needs another file, touch it minimally and say so in findings. ${W33_FILES}

${MACHINE}

${HARD_RULES}

${GATE}

Commit on million/w66-${it.key} in this repo's style (read git log -15: full-sentence subjects saying what the student gets), ending with:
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
  return `In the git worktree ${r.worktree_path} on branch ${r.branch} (Stydra w66 item ${it.key}, brief ${it.brief}), a reviewer found these blocking defects:
${JSON.stringify(rv.blocking, null, 2)}

For each: confirm it (reproduce where possible), fix the real ones, and refute the wrong ones with evidence. Add or tighten a test per fix and show a mutant it kills. If a part cannot be fixed cleanly, revert that part rather than land it. Re-run the lean gate below. ${MACHINE} ${GATE} Commit on the same branch in the repo's style ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
${HARD_RULES} Ports: app ${p.app + 2}, fb ${p.fb + 2}, DBG ${p.dbg + 2}. Return a short plain-text report: each defect → fixed/refuted/reverted with evidence, new commit shas, gate numbers.`
}


// ---------- Design ----------
phase('Design')
const plan = await agent(`You are the designer for Stydra's w66 wave: the core of the tutor's WHITEBOARD (repo /Users/brandon/memora, read-only for you; you write only under ${SPEC_DIR} and ${W}/briefs, mkdir -p first). ${W33_FILES}

Read by line range: app/solve/page.tsx and app/api/solve, app/api/chat, app/ai-tutor-chrome.tsx, app/voice-tutor/page.tsx (how replies arrive and are shown), lib/speech.ts (how speech is chunked and timed, for w67's sync), lib/math-plain.ts (how maths is shown today), lib/plan.ts PLAN_SOLVE_QUOTA and neighbours (for w67's gating, describe only).

Write:
1. ${SPEC_DIR}/SPEC.md (under ~200 lines): the board language. A board is a list of STEPS; each step has the spoken/written line and zero or more PIECES from the owner's FIXED set only (line, arrow, circle, box, triangle, angle mark, label, highlight/circle-this, underline, axes, plotted function, number line), plus maths text (fractions, powers, roots). The AI never sends coordinates: it names things (a function and its x-range; a triangle by side lengths and/or angles with vertex names; a number line's range and marked points; a force diagram as a body and named forces with directions and relative sizes). The app's LAYOUT computes every coordinate to scale and fits the board into a fixed viewBox with even margins and no label collisions; anything it cannot lay out neatly degrades to a simpler piece or to text. VALIDATION: an unknown piece, a missing field, a non-finite number, an impossible triangle, a function that is not in the safe expression grammar (numbers, x, + - * / ^, parentheses, sin cos tan sqrt abs log exp, pi, e; NO eval/Function) or too many pieces makes that one step plain text. LOOK: neat handwriting-style text (pick a font already shipped or a system stack; no new font fetch on first load), one ink colour plus one accent, consistent stroke widths, generous spacing; 360px phones first; dark mode. ANIMATION: each piece draws stroke by stroke (SVG stroke-dashoffset), a step's pieces in order, with play/pause, replay, previous/next step, reduced-motion shows each step whole; a timing hook w67 will drive from speech. The exact JSON w67 will ask the model for (shape, limits, an example per strong area: algebra steps, a graph, a triangle with an angle, a number line, a simple force diagram), and how w67 will gate it (Pro/Max inside existing quotas; Free 1 full board then the first step and Unlock with Pro, the owner's decision) — described, not built.
2. ${SPEC_DIR}/types.ts: the exact TypeScript contract both items share, VERBATIM: the incoming step/piece types (what the AI sends), and the laid-out primitives (what layout outputs and the renderer draws, in board units). Both implementers copy it byte-for-byte to lib/whiteboard/types.ts, so it must compile on its own (no imports).
3. Briefs (each under ~70 lines) for UP TO 3 disjoint items in ${W}/briefs/<key>.md:
   - "board-engine": lib/whiteboard/{types,validate,layout,expr}.ts (+ any lib/whiteboard/*.ts) and tests: parse and validate incoming steps, the safe expression parser and sampler for plotted functions (asymptotes and gaps cut, not joined), triangle solving from sides/angles, number lines, axes with tidy ticks, force diagrams, label placement without overlap, fit-to-viewBox; pure functions, no React.
   - "board-renderer": components/Whiteboard.tsx (+ components/whiteboard/*.tsx) and tests: draws laid-out primitives as SVG, stroke-by-stroke animation, controls (play/pause, replay, previous, next) with 44px targets and new i18n keys in all ten locales, clean maths (fractions stacked, powers raised), 360px and dark mode, reduced motion. It consumes ONLY the laid-out primitives from types.ts, so it does not wait for the engine; test it with hand-written primitive fixtures. Not mounted on any route yet.
   - optionally ONE small carried item from Session 75 (d) that touches neither (e.g. the onboarding plans step's blank frame, app/onboarding/page.tsx) if its evidence still holds; otherwise none.
   No two items may own the same file except lib/whiteboard/types.ts, which both copy identically. Name the fixture boards the integrator will render (at least 12: two per strong area, one invalid step, one too-complex picture that degrades), as JSON files the designer writes to ${SPEC_DIR}/fixtures/.

${MACHINE}
${HARD_RULES} You edit nothing in the repo.`, { label: 'design', phase: 'Design', model: 'opus', schema: DESIGN })

const ITEMS = (plan && plan.items ? plan.items : []).slice(0, 3)
log(`design: ${ITEMS.length} items — ${ITEMS.map(x => x.key).join(', ')}`)
if (!ITEMS.length) return { plan, results: [], integration: 'no items designed' }

const CONTRACT = `The board contract: ${plan.spec} and ${plan.types} (copy types.ts byte-for-byte to lib/whiteboard/types.ts; never change it on your own — if it is wrong, say so in findings). Fixtures: ${SPEC_DIR}/fixtures/.`

// ---------- Implement → Review → Fix ----------
const results = await pipeline(
  ITEMS,
  (it, _o, i) => agent(implPrompt(it, i) + '\n\n' + CONTRACT, { label: `impl:${it.key}`, phase: 'Implement', isolation: 'worktree', model: 'opus', schema: IMPL }),
  (r, it, i) => {
    if (!r || !r.ok) return { key: it.key, impl: r, review: null, fix: null }
    return agent(reviewPrompt(it, i, r) + '\n\n' + CONTRACT + ' Also judge NEATNESS on the fixtures: labels never overlap strokes or each other, everything inside the viewBox with even margins, graphs to scale, a too-complex or invalid step degrades cleanly; and that no AI-supplied number becomes a coordinate unchecked and nothing evaluates a string as code.', { label: `review:${it.key}`, phase: 'Review', model: 'opus', schema: REVIEW })
      .then(rv => ({ key: it.key, impl: r, review: rv, fix: null }))
  },
  (x, it, i) => {
    if (!x.impl || !x.impl.ok || !x.review || !x.review.blocking.length) return x
    return agent(fixPrompt(it, i, x.impl, x.review) + '\n\n' + CONTRACT, { label: `fix:${it.key}`, phase: 'Fix', model: 'opus' })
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

const integration = await agent(`You are the integrator for Stydra's w66 wave (${ITEMS.length} items: the whiteboard's engine and renderer, no AI call, not yet on any route; LEAN wave, so YOUR gate on the merged tree is the first full one — expect cross-item breakage, and drop (git revert) an item you cannot make green in ~20 minutes). Work in /Users/brandon/memora on main. Local main is origin/main 41002797 plus one commit adding this wave's script; git fetch origin main first and rebase local main onto it if it moved. Never force-push; on a non-fast-forward, fetch, rebase, re-gate, push.

${CONTRACT} Both items add lib/whiteboard/types.ts with identical content; if a cherry-pick conflicts on it, the two copies differ — keep the designer's ${plan.types} version and fix the item that drifted.

Land (cherry-pick every commit on each branch since its merge-base, oldest first, including fix commits). A reviewer's blocking finding neither fixed nor convincingly refuted lands nothing for that item; NOT_FINISHED lands nothing. i18n conflicts: keep both blocks. After each item, tsc and the item's own tests; reset an item that breaks them.
${JSON.stringify(land, null, 2).slice(0, 90000)}
Full reports: the "result" lines of journal.jsonl in the newest directory under /Users/brandon/.claude/projects/-Users-brandon-memora/*/subagents/workflows/. Keep ${W}/integrate/PROGRESS.md current after every numbered step.

${MACHINE}

Then:
1. Gate the merged tree: npx tsc --noEmit (0); npm run build (87/87; if a whole-tree test such as a dead-file or bundle-budget guard objects to the unmounted board, fix it the way that test documents, not by deleting the test); npx eslint app components lib scripts tests (prints nothing); after the build, STYDRA_GATE=1 npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u (fail 0; baseline ${BASELINE}). If i18n keys changed, the doc stating the en.ts key count must match (tests/docs.test.ts). First-load budgets for /, /try, /auth, /upgrade must not move (the board is on no route yet).
2. If BOTH engine and renderer landed: render every fixture in ${SPEC_DIR}/fixtures/ through validate → layout → <Whiteboard> in a harness-only page that you do NOT commit (e.g. a temporary route in a throwaway worktree, or a tsx script that renders to static SVG, plus headless Chrome with its own profile under ${W}/integrate/, kill switch before Chrome, port 3797/9797), at 360x740 and 1280x800, light and dark, each step's final frame; save PNGs to ${W}/integrate/boards/ and check programmatically: every element inside the viewBox, no label bbox overlapping another label, the invalid and too-complex fixtures degrade as SPEC.md says. Also check that /, /try, /solve, /voice-tutor are unchanged (no board on them, no hydration warning). Remove the harness route afterwards and confirm git status is clean.
3. Copy ${W}/briefs, ${SPEC_DIR}/SPEC.md, ${SPEC_DIR}/types.ts and ${SPEC_DIR}/fixtures into .claude/million/waves/w66-briefs/ and commit (w67 builds on SPEC.md).
4. If code landed and the gate is green: git push origin main (auto-deploys). Wait for Ready (npx --yes vercel@latest ls stydra; fallback /Users/brandon/.npm/_npx/69f9afb961c37556/node_modules/.bin/vercel); a next/font failure gets one identical redeploy. Curl only: /api/health/ai ({"ok":true}); curl -sI / /try /auth /si /upload /upgrade /dashboard /solve /voice-tutor (200 or expected redirect); /upgrade has 149.99. IndexNow exactly once: npm run indexnow > ${W}/integrate/indexnow.log 2>&1, read it, never re-run. Never /api/generate or /api/try on production.
5. Write "## Session 76" at the end of .claude/million/SESSIONS.md (match Session 75's shape, tight): where it ran and the gate numbers; the deploy and its time; (0) "The whiteboard, in plain words" FIRST for a non-engineer owner: what a board can now draw, what it looks like (point to the PNGs in ${W}/integrate/boards/), what it cannot do yet, what w67 must do before any student sees it, and the owner's gating decision restated; (a) what shipped per item with evidence; (b) unverified; (c) still open: carry Session 75's owner items and calls unchanged; (d) next: w67 (reply carries steps, speech sync, gating, the owner's approved live test), w68 (voice-tutor redesign), w69 (landing redesign), plus non-blocking review notes and the designer's dropped line: ${JSON.stringify(plan ? plan.dropped : '').slice(0, 3000)}. Commit and push (same rebase rule).
Commit messages in the repo's style (git log -15), ending with exactly:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

${HARD_RULES.replace('Never push (only the integrator pushes). ', 'You are the only agent that pushes, and only to origin main. ')} If the merged gate fails and you cannot fix it cleanly, do NOT push code — still write and push the session record with what failed.

Return plain text: landed items with original and new shas, anything not landed and why, gate numbers, fixture-board results, deploy id/state, curl outputs, indexnow status, the session record sha and the final origin/main sha.`, { label: 'integrate', phase: 'Integrate', model: 'opus' })

return { plan: { spec: plan.spec, items: ITEMS.map(x => ({ key: x.key, title: x.title })), dropped: plan.dropped }, results: results.map(x => x && { key: x.key, ok: !!(x.impl && x.impl.ok), blocking: x.review ? x.review.blocking.length : null, fixed: !!x.fix }), integration }
