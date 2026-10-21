export const meta = {
  name: 'w67-whiteboard-in-the-reply',
  description: 'w67 (Mac, small, Pro plan): the tutor\'s existing reply carries whiteboard steps (no extra AI call), drawn in sync with speech and gated for Free; one designer, up to 3 lean opus implementers, reviewers, one fix pass, one integrator that gates and ships, then a separate last-stage live test the owner approved (small budget, local build only)',
  phases: [
    { title: 'Design', detail: 'one read-only designer settles the w67 contract and writes up to 3 briefs' },
    { title: 'Implement', detail: 'one opus implementer per item, own worktree' },
    { title: 'Review', detail: 'skeptical reviewer per item' },
    { title: 'Fix', detail: 'only where a reviewer found a blocking defect' },
    { title: 'Integrate', detail: 'cherry-pick, gate, push, verify deploy, session record' },
    { title: 'Live test', detail: 'after the gate: 1-token balance check, 20-30 real problems on a local build, boards drawn to PNG, extra cost per reply' },
  ],
}

// Outside any session scratchpad, as w66.
const W = '/Users/brandon/.stydra-waves/w67'
const BASELINE = 10246
const MAIN = 'eb2391ea'

const OWNER_SPEC = '.claude/million/waves/w66-owner-spec.md'
const BOARD_DOCS = '.claude/million/waves/w66-briefs/SPEC.md (section 7 is the w67 contract; section 4 sizing; section 8 fixtures) and .claude/million/waves/w66-briefs/types.ts'

const TOKEN_RULE = 'Be token-efficient: plan briefly, only open files you need, don\'t re-read files, don\'t explain unless asked, keep reports short.'

const W33_FILES = `No other wave runs in parallel now. Waves w34-w66 shipped (Sessions 44-76; main ${MAIN}); read .claude/million/SESSIONS.md "## Session 76" FIRST (its (0), (c) and (d)) and the owner's spec ${OWNER_SPEC} in full, then ${BOARD_DOCS}. This wave is w67 of four: w66 built lib/whiteboard (validate, layout, expr, ...) and components/Whiteboard.tsx, on no route; w67 (this wave) makes the tutor's EXISTING reply also carry the board steps, draws them in sync with lib/speech.ts, and gates them; w68 redesigns /voice-tutor around the board; w69 redesigns the landing page. Do not do w68-w69 work here (mount the board on the existing screens as they are).`

const SCOPE = `w67 scope. The tutor's existing reply (app/ai-tutor-chrome.tsx, app/voice-tutor/page.tsx, /solve; routes /api/chat and /api/solve) ALSO returns per-step board pieces from the FIXED set, validated by lib/whiteboard (SPEC section 7 is the contract); an invalid step falls back to its text. NO extra AI call (same request, a bit more output). Stroke animation is synced to lib/speech.ts, with pause, replay, previous and next. GATING: Pro/Max get it inside the existing quotas (lib/plan.ts PLAN_SOLVE_QUOTA and neighbours); Free gets ONE full whiteboard, then only the FIRST step with "Unlock with Pro" linking to the w64 plans screen or /upgrade. NO price, free-allowance or trial changes. All ten locales (en.ts is the source; add keys to all ten; update the key count doc the way tests/docs.test.ts requires). 360px, and TikTok/IG webviews (check the webview-UA paths already in the app). Count board use in api_usage with route 'board' as Session 76 (d) says. Carried fixes from Session 76: (1) highlighting a triangle side circles the whole triangle (should be an ellipse along that side, not crossing other labels); (2) exponent spacing in "3² + 4²" and "x² – 3x" (a gap before the superscript); (3) the negative-fraction gap ("– 1/2"); (4) label "m" overlaps the block in forces-incline; (5) SPEC section 8 vs section 4 contradict for plain-long-lines (section 8 says lines shift up, section 4 sizes a figureless board to clamp(32 + rows, 160, 480) so it is 370 tall and never shifts): the designer decides — pick section 4's sizing rule unless that breaks speech sync, then fix SPEC 8, the fixture and its test to match.`

const HARD_RULES = `Hard rules (binding): never print secrets or env values. .env.local Supabase is PRODUCTION — in any harness every Supabase request is answered by your fake and a kill switch fails every non-local request before Chrome starts; never write production data; never call /api/generate or /api/try through a server or on production (intercept them); never load a production page in a browser (curl GET only); never trigger the reminder cron or send a push or an email; never touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no live Anthropic calls (the ONE exception is the final Live test agent, which is told so explicitly; implementers, reviewers, fixers and the integrator make none — the suite pins its own stub env). Any local server you start gets the URL of your fake, never the real one. Never push (only the integrator pushes). Mutation-test with a shasum backup of each file you mutate and restore byte-for-byte. Git commits end with the Co-Authored-By line given in your prompt. ${TOKEN_RULE}`

const MACHINE = `Machine: the owner's Mac (macOS, 32 GB, Node 24); up to five sibling agents build at once, so iterate with tsc and single test files, run npm run build with NODE_OPTIONS=--max-old-space-size=3072, and if a build dies of memory wait two minutes and retry. Harness browser: the installed Google Chrome, headless, with its own --user-data-dir (never the owner's profile) and a remote-debugging port from your port range.`

const SPEC_DIR = `${W}/spec`

const DESIGN = {
  type: 'object',
  properties: {
    spec: { type: 'string', description: 'absolute path of the w67 SPEC addendum' },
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
  required: ['spec', 'items', 'dropped'],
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

const GATE = `LEAN gate for you (the integrator alone runs the full build and suite): npx tsc --noEmit (0); npx eslint app components lib scripts tests (must print nothing); and every test file you touch or that pins a file you changed (grep -l the file's basename in tests/), one at a time with npx tsx --test tests/<name>.test.ts, plus tests/i18n.test.ts and tests/docs.test.ts if you touched a dictionary, and ALWAYS the three whole-tree guards by name (do NOT grep for them): tests/ime-enter.test.ts, tests/strip-comments.test.ts, tests/decorative-emoji.test.ts. ALWAYS also run tests/user-scope.test.ts, tests/i18n.test.ts and tests/docs.test.ts. Do NOT run npm run build or the whole npm test UNLESS your item needs a browser measurement — then one build, on your ports, and still not the whole suite. Say in your report exactly which checks you ran. Full-suite baseline on main ${MAIN}: ${BASELINE} pass / 0 fail.`

function ports(i) { return { app: 4100 + i * 3, fb: 4160 + i * 3, dbg: 9900 + i * 3 } }

function implPrompt(it, i) {
  const p = ports(i)
  return `You are implementing one item of Stydra's w67 wave. Item "${it.key}": ${it.title}. Read your brief first, in full: ${it.brief}

Setup in the worktree you were started in (a fresh git worktree of /Users/brandon/memora at main):
  [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules   # never run ln when node_modules already exists: it plants a self-link inside the shared directory and breaks npm for everyone
  cp /Users/brandon/memora/.env.local .env.local
  git switch -c million/w67-${it.key}
Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md). Ports: app ${p.app} (next start for measurement; next dev --webpack for quick checks), fake/fb server ${p.fb}, Chrome DBG ${p.dbg}; any Chrome profile under ${W}/${it.key}/. Stop every server and Chrome you start before returning. Reproduce the problem on main FIRST (before editing), then fix, then show it gone.

Up to two sibling items run concurrently in other worktrees. You own ONLY these files: ${JSON.stringify(it.owned_files)} — plus new files you create, the ten i18n dictionaries (append new keys in a block named for your item so merges stay clean), and tests. If the fix truly needs another file, touch it minimally and say so in findings. ${W33_FILES}

${SCOPE}

${MACHINE}

${HARD_RULES}

${GATE}

Commit on million/w67-${it.key} in this repo's style (read git log -15: full-sentence subjects saying what the student gets), ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

Every behaviour change needs a test that fails on main and passes on your branch; kill at least one mutant of your fix. Read files by range. Return ok=false with the reason if the brief turned out wrong or you could not finish; never claim a check or number you did not run. Short report.`
}

function reviewPrompt(it, i, r) {
  const p = ports(i)
  return `Adversarially review branch ${r.branch} (worktree ${r.worktree_path}) of Stydra against its brief ${it.brief}. Diff: git -C ${r.worktree_path} diff main...${r.branch}.

Your job is to REFUTE that it is correct and shippable. LEAN review: work from the diff and the code; run tsc, the item's own test files and at least two mutants (shasum backup/restore/verify); do NOT run npm run build or the whole suite, and start a browser only if the claim is a layout or interaction measurement you cannot settle by reading. Aim for about 20 minutes. Reproduce the original problem on main yourself; confirm the branch fixes it; hunt regressions on untouched paths, other locales (si, ko at least), signed-out vs signed-in, free vs Pro vs Max, a reply with no board or a corrupt board (must still show the text answer), IG webview UA at 390 and 320 px, files touched outside the brief's ownership. ${MACHINE} ${GATE} Ports if you need a server: app ${p.app + 1}, fb ${p.fb + 1}, DBG ${p.dbg + 1}; stop everything after.

${HARD_RULES}

Implementer's report (verify, do not trust): ${JSON.stringify({ gate: r.gate, before: r.reproduced_before, mutants: r.mutants, after: r.measured_after, findings: r.findings }).slice(0, 6000)}

"blocking" = a defect a student or the owner would hit (a Free user getting more than one full board or the Pro boards; a Pro/Max user blocked or double-counted against the quota; a changed price, allowance or trial; an extra AI call; an invalid or hostile board breaking the reply or evaluating as code; provider error text reaching a student; lost text answer; speech and strokes out of step or stuck; a hydration error, a layout jump, a dead CTA before hydration, untranslated UI in a non-en locale), a broken gate, the brief's problem not fixed, a regression, a vacuous test, or a claimed number that does not reproduce. Style nits are nonblocking. Do not edit files except a temporary mutant you restore. Short report.`
}

function fixPrompt(it, i, r, rv) {
  const p = ports(i)
  return `In the git worktree ${r.worktree_path} on branch ${r.branch} (Stydra w67 item ${it.key}, brief ${it.brief}), a reviewer found these blocking defects:
${JSON.stringify(rv.blocking, null, 2)}

For each: confirm it (reproduce where possible), fix the real ones, and refute the wrong ones with evidence. Add or tighten a test per fix and show a mutant it kills. If a part cannot be fixed cleanly, revert that part rather than land it. Re-run the lean gate below. ${MACHINE} ${GATE} Commit on the same branch in the repo's style ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
${HARD_RULES} Ports: app ${p.app + 2}, fb ${p.fb + 2}, DBG ${p.dbg + 2}. Return a short plain-text report: each defect -> fixed/refuted/reverted with evidence, new commit shas, gate numbers.`
}


// ---------- Design ----------
phase('Design')
const plan = await agent(`You are the designer for Stydra's w67 wave (repo /Users/brandon/memora, read-only for you; you write only under ${SPEC_DIR} and ${W}/briefs, mkdir -p first). ${W33_FILES}

${SCOPE}

Read by line range: lib/whiteboard/index.ts and validate.ts (public API), SPEC section 7, app/api/chat and app/api/solve (prompt, response shape, streaming or not, quotas, api_usage writes), app/ai-tutor-chrome.tsx, app/solve/page.tsx, app/voice-tutor/page.tsx (where replies are rendered and spoken), lib/speech.ts (chunking and timing; the board's timeline.ts and WhiteboardView's \`drive\` hook), lib/plan.ts PLAN_SOLVE_QUOTA and neighbours, lib/api-response.ts CODE_KEYS and tests/i18n.test.ts SENT_VARS (only if a new code is needed), the w64 plans screen entry point and /upgrade link used for Unlock with Pro. Check how Free's "1 full whiteboard" can be counted without a schema change (api_usage route 'board' per Session 76 (d); no Supabase DDL — if one is unavoidable, say so and choose the no-DDL option) and that the server, not the client, decides full vs first-step-only.

Write:
1. ${SPEC_DIR}/SPEC67.md (under ~120 lines): the exact reply contract (where the board JSON rides in the existing reply, the BOARD: trailing-line parsing, size limits, what the model prompt adds and how few extra output tokens it costs), failure fallbacks (missing, truncated or corrupt board: text only, never an error), server-side gating and counting, speech sync (which unit of speech maps to which step, what happens when speech is off, paused, skipped or the voice fails), the Unlock with Pro UI and its target, the decision on the plain-long-lines contradiction, and the screens it mounts on (existing layouts only).
2. Briefs (each under ~70 lines) for UP TO 3 disjoint items in ${W}/briefs/<key>.md, e.g. "board-reply" (routes, prompt, parsing, validation, gating, counting, tests; no UI), "board-ui" (ai-tutor-chrome, solve, voice-tutor mounting, speech sync, Free gating UI, i18n in all ten locales), "board-polish" (lib/whiteboard/layout and components/whiteboard carried fixes 1-4 plus the SPEC 8/fixture/test decision 5). No two items may own the same file; name the shared contract each depends on so they can build in parallel (the UI item tests with hand-written reply fixtures).

${MACHINE}
${HARD_RULES} You edit nothing in the repo.`, { label: 'design', phase: 'Design', model: 'opus', schema: DESIGN })

const ITEMS = (plan && plan.items ? plan.items : []).slice(0, 3)
log(`design: ${ITEMS.length} items — ${ITEMS.map(x => x.key).join(', ')}`)
if (!ITEMS.length) return { plan, results: [], integration: 'no items designed' }

const CONTRACT = `The w67 contract: ${plan.spec} on top of ${BOARD_DOCS}. Never change lib/whiteboard/types.ts or the reply contract on your own — if it is wrong, say so in findings.`

// ---------- Implement -> Review -> Fix ----------
const results = await pipeline(
  ITEMS,
  (it, _o, i) => agent(implPrompt(it, i) + '\n\n' + CONTRACT, { label: `impl:${it.key}`, phase: 'Implement', isolation: 'worktree', model: 'opus', schema: IMPL }),
  (r, it, i) => {
    if (!r || !r.ok) return { key: it.key, impl: r, review: null, fix: null }
    return agent(reviewPrompt(it, i, r) + '\n\n' + CONTRACT, { label: `review:${it.key}`, phase: 'Review', model: 'opus', schema: REVIEW })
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

const integration = await agent(`You are the integrator for Stydra's w67 wave (${ITEMS.length} items: ${ITEMS.map(x => x.key).join(', ')}; the tutor's reply carries whiteboard steps, drawn in sync with speech, gated for Free). LEAN wave, so YOUR gate on the merged tree is the first full one — expect cross-item breakage, and drop (git revert) an item you cannot make green in ~20 minutes. Work in /Users/brandon/memora on main. Local main is origin/main ${MAIN} plus one commit adding this wave's script; git fetch origin main first and rebase local main onto it if it moved. Never force-push; on a non-fast-forward, fetch, rebase, re-gate, push. You make NO live Anthropic call; the live test is a separate agent that runs after you.

${CONTRACT}

Land (cherry-pick every commit on each branch since its merge-base, oldest first, including fix commits). A reviewer's blocking finding neither fixed nor convincingly refuted lands nothing for that item; NOT_FINISHED lands nothing. i18n conflicts: keep both blocks. After each item, tsc and the item's own tests; reset an item that breaks them.
${JSON.stringify(land, null, 2).slice(0, 90000)}
Full reports: the "result" lines of journal.jsonl in the newest directory under /Users/brandon/.claude/projects/-Users-brandon-memora/*/subagents/workflows/. Keep ${W}/integrate/PROGRESS.md current after every numbered step.

${MACHINE}

Then (ports app 4097, fb 4098, Chrome DBG 9897):
1. Gate the merged tree: npx tsc --noEmit (0); npm run build (87/87 or the new count, say so); npx eslint app components lib scripts tests (prints nothing); after the build, STYDRA_GATE=1 npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u (fail 0; baseline ${BASELINE}). If i18n keys changed, the doc stating the en.ts key count must match (tests/docs.test.ts). The board code now loads on /solve, /ai-tutor and /voice-tutor: keep it out of / /try /auth /upgrade first loads (they must not move beyond the documented budgets; if a budget must move, move it with a documented reason as Session 76 did).
2. Walk, in headless Chrome on the merged tree (own profile under ${W}/integrate/, fake Supabase and kill switch before Chrome, /api/chat and /api/solve answered by a FAKE that returns a board reply, a corrupt-board reply and a no-board reply; 360x740, IG webview UA): /solve and the tutor as Free (first board full, second board first step + Unlock with Pro, link target right), as Pro, with no hydration warning, no sideways scroll, no external request. Save PNGs to ${W}/integrate/shots/.
3. Copy ${W}/briefs and ${SPEC_DIR}/SPEC67.md into .claude/million/waves/w67-briefs/ and commit.
4. If code landed and the gate is green: git push origin main (auto-deploys). Wait for Ready (npx --yes vercel@latest ls stydra; fallback /Users/brandon/.npm/_npx/69f9afb961c37556/node_modules/.bin/vercel); a next/font failure gets one identical redeploy. Curl only: /api/health/ai ({"ok":true}); curl -sI / /try /auth /si /upload /upgrade /dashboard /solve /voice-tutor (200 or expected redirect); /upgrade has 149.99. IndexNow exactly once: npm run indexnow > ${W}/integrate/indexnow.log 2>&1, read it, never re-run. Never /api/generate or /api/try on production.
5. Write "## Session 77" at the end of .claude/million/SESSIONS.md (match Session 76's shape, tight): where it ran and gate numbers; deploy and time; (0) "The whiteboard in the tutor, in plain words" FIRST for a non-engineer owner (what a student now sees as Free and as Pro, how it is counted, what stays text, what the live test will tell, what w68 does next) and a line "Live test: see the Live test section appended by the last stage"; (a) what shipped per item with evidence; (b) unverified; (c) still open: carry Session 76's (c) unchanged; (d) next: w68 (voice-tutor redesign), w69 (landing redesign), non-blocking review notes, and the designer's dropped line: ${JSON.stringify(plan ? plan.dropped : '').slice(0, 3000)}. Commit and push (same rebase rule).
Commit messages in the repo's style (git log -15), ending with exactly:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

${HARD_RULES.replace('Never push (only the integrator pushes). ', 'You are the only agent that pushes code, and only to origin main. ')} If the merged gate fails and you cannot fix it cleanly, do NOT push code — still write and push the session record with what failed.

Return plain text, short: landed items with original and new shas, anything not landed and why, gate numbers, walk results, deploy id/state, curl outputs, indexnow status, the session record sha and the final origin/main sha.`, { label: 'integrate', phase: 'Integrate', model: 'opus' })

// ---------- Live test (owner-approved, separate, after the gate) ----------
phase('Live test')
const live = await agent(`You are the LIVE TEST agent for Stydra's w67 wave. The owner explicitly approved this one item: a small live test of the whiteboard feature only, on a LOCAL build only. Repo /Users/brandon/memora, main after the integrator (git log -5 to see what landed). Integrator's report, for orientation: ${JSON.stringify(String(integration).slice(0, 2500))}

SPEND NOTE (say it in your report): the Anthropic key in .env.local is the SAME key and credit production runs on (Session 76 memory: experiments once drained it and every AI route went down), so keep the spend minimal.

Steps, in order:
1. Balance check FIRST: one request of max_tokens 1 to the Anthropic API with the key from .env.local (read it in a shell variable, never print it, never write it to a file or log). If the call fails for credit/billing or looks low (also run npm run ai-spend if it reports a balance), STOP: make no further call, and report "stopped, balance low". Never retry a failing call more than once.
2. If it passes: 20-30 real problems (aim 24: about 8 maths incl. algebra, a graph, a triangle/angle and a number line; 8 physics incl. 3 force/incline diagrams; 8 chemistry incl. balancing and moles, which the board may only partly cover; plus 2 deliberately beyond the fixed set to see the text fallback). Run them through a LOCAL build only: npm run build, npm start on app port 4094 with NEXT_PUBLIC/server Supabase URL pointed at your fake on 4095 (the fake answers every Supabase request, returns a Pro plan, and records api_usage writes), kill switch against any non-local request before Chrome starts, Chrome DBG 9894, profile under ${W}/live/. Use the real /api/solve and /api/chat routes on that local server with the real model (these are the feature's routes, not production /api/generate or /api/try, which you must never call or let a request reach). Hard cap: 30 model calls in total, no loops, no retries on success; stop early if two calls in a row fail.
3. Per problem record: did the reply carry a board, how many steps validated vs fell back to text (and the reason codes), input/output tokens (from the API usage in the response or the fake's log), and the extra output tokens attributable to the board (compare with the same reply's text part, or with 3 text-only calls of the prompt as it was before w67 if you can spend them within the cap). Compute average extra tokens and extra cost per reply at the model's list price (read the price the app already uses; do not guess).
4. Render each returned board to PNG in headless Chrome (360x740, Forest theme; the final frame of each step) and judge drawing quality yourself by looking at a contact sheet: neat or not, labels colliding, graphs to scale, wrong maths, steps that fell back. Save under ${W}/live/boards/ and ${W}/live/REPORT.md (this is your own working report; the repo gets the short section below).
5. Append a "### Live test (w67)" section to the Session 77 block at the end of .claude/million/SESSIONS.md: the balance check outcome (no numbers that identify the account beyond "ok"/"low"), calls made, tokens and cost total and per reply, boards drawn vs fell back, quality verdict with 3 best and 3 worst problem examples, and what to tune (prompt, limits, or layout). Commit it (and nothing else) with a full-sentence subject, ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
and push to origin main (docs only; fetch and rebase if it moved, never force). Do not change application code in this stage; if you find a bug, write it in the report.

${MACHINE}

${HARD_RULES.replace('no live Anthropic calls (the ONE exception is the final Live test agent, which is told so explicitly; implementers, reviewers, fixers and the integrator make none — the suite pins its own stub env).', 'no Anthropic calls beyond the ones this prompt lists (you are the one stage allowed live calls: the balance check and at most 30 local-route calls).').replace('Never push (only the integrator pushes).', 'You may push only the one docs commit described above.')}

Return plain text, short: balance check ok/low, calls made, avg extra tokens and extra cost per reply, boards drawn vs fell back, quality verdict, commit sha.`, { label: 'live-test', phase: 'Live test', model: 'opus' })

return { plan: { spec: plan.spec, items: ITEMS.map(x => ({ key: x.key, title: x.title })), dropped: plan.dropped }, results: results.map(x => x && { key: x.key, ok: !!(x.impl && x.impl.ok), blocking: x.review ? x.review.blocking.length : null, fixed: !!x.fix }), integration, live }
