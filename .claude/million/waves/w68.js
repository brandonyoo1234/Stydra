export const meta = {
  name: 'w68-voice-tutor-redesign',
  description: 'w68 (Mac, small, Pro plan): /voice-tutor redesigned calm around the whiteboard, plus the w67 live-test fixes (prose after the board line kept, force/incline prompt rules, label layout); one designer, up to 3 lean opus implementers, sonnet reviewers, one fix pass, one integrator that gates, walks and ships. No live AI call.',
  phases: [
    { title: 'Design', detail: 'one read-only designer settles the layout and writes up to 3 briefs' },
    { title: 'Implement', detail: 'one opus implementer per item, own worktree' },
    { title: 'Review', detail: 'skeptical reviewer per item' },
    { title: 'Fix', detail: 'only where a reviewer found a blocking defect' },
    { title: 'Integrate', detail: 'cherry-pick, gate, walk with before/after PNGs, push, verify deploy, session record' },
  ],
}

// Outside any session scratchpad, as w66.
const W = '/Users/brandon/.stydra-waves/w68'
const BASELINE = 10296
const MAIN = '767f878c'

const OWNER_SPEC = '.claude/million/waves/w66-owner-spec.md'
const BOARD_DOCS = '.claude/million/waves/w66-briefs/SPEC.md (section 7 is the w67 reply contract; section 4 sizing; section 8 fixtures) and .claude/million/waves/w66-briefs/types.ts'

const TOKEN_RULE = 'Be token-efficient: plan briefly, then do the work with the cheapest capable model (any sub-agent you start uses model sonnet or haiku for simple edits and searches, one at a time); only open files you need, don\'t re-read files, don\'t explain unless asked, keep reports short.'

const W33_FILES = `No other wave runs in parallel now. Waves w34-w67 shipped (Sessions 44-77; main ${MAIN}); read .claude/million/SESSIONS.md "## Session 77" FIRST (its (0), (c), (d) and "### Live test (w67)") and the owner's spec ${OWNER_SPEC} (the voice-tutor part) in full, then ${BOARD_DOCS} and .claude/million/waves/w67-briefs/SPEC67.md. This wave is w68 of four: w66 built the board, w67 put it in the tutor's reply (live), w68 (this wave) redesigns /voice-tutor around the board and fixes what the w67 live test found; w69 redesigns the landing page and w70 softens the palette. Do not do w69-w70 work here (use the existing colour tokens as they are).`

const SCOPE = `w68 scope. (A) VOICE TUTOR REDESIGN, the owner's words: app/voice-tutor "is ugly". Make it calm: one clear layout, the whiteboard at the centre, a clear speaking / listening / thinking state (one obvious indicator, not several), big obvious controls (talk/stop, pause/replay of the board, end), no clutter (drop decorative gradients, glows, emoji and redundant labels on this screen; keep the existing colour tokens). Phone first (360x740 and 390), then 1280. KEEP, with their tests: mic-blocked handling (w58), the TikTok/IG webview strip and its UA paths, the paid walls and quota behaviour, the w67 board gating (Free one full board, then first step + Unlock with Pro), speech sync, all ten locales (en.ts is the source; add keys to all ten and keep the key-count doc right per tests/docs.test.ts; remove keys that become unused). No route, price, allowance or AI change beyond (B). (B) w67 LIVE-TEST FIXES (correctness first): (1) prose the model writes AFTER the BOARD line is currently dropped by the parser, which once hid a correction and showed a WRONG answer (10 kg block on a 20 degree incline) — keep the reply's text whole, and when the board's text and the trailing prose disagree, the text answer wins; (2) prompt rules: numbers unquoted, force sizes relative not newtons, slopes as inclines, draw the figure once, chemistry may use the board; keep the extra tokens per reply at or below w67's (about +220 output on a board turn); (3) layout: subscripts take the whole word, never break between a number and its unit, tick labels off the curve, the normal force always drawn and the weight arrow clear of its label; (4) Session 77's notes: the tutor draws each board twice (hidden desktop sidebar + phone sheet: mount once), npm run ai-spend counting 'board' rows as calls, the /solve last-line rule conflicting with the BOARD line. Prompt-caching the fixed system block is OUT (needs a live test).`

const HARD_RULES = `Hard rules (binding): never print secrets or env values. .env.local Supabase is PRODUCTION — in any harness every Supabase request is answered by your fake and a kill switch fails every non-local request before Chrome starts; never write production data; never call /api/generate or /api/try through a server or on production (intercept them); never load a production page in a browser (curl GET only); never trigger the reminder cron or send a push or an email; never touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no live Anthropic calls at all in this wave (the suite pins its own stub env; prompt changes are checked against fixtures, and the next live test is a later, separately approved step). Any local server you start gets the URL of your fake, never the real one. Never push (only the integrator pushes). Mutation-test with a shasum backup of each file you mutate and restore byte-for-byte. Git commits end with the Co-Authored-By line given in your prompt. ${TOKEN_RULE}`

const MACHINE = `Machine: the owner's Mac (macOS, 32 GB, Node 24); up to five sibling agents build at once, so iterate with tsc and single test files, run npm run build with NODE_OPTIONS=--max-old-space-size=3072, and if a build dies of memory wait two minutes and retry. Harness browser: the installed Google Chrome, headless, with its own --user-data-dir (never the owner's profile) and a remote-debugging port from your port range.`

const SPEC_DIR = `${W}/spec`

const DESIGN = {
  type: 'object',
  properties: {
    spec: { type: 'string', description: 'absolute path of the w68 SPEC addendum' },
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
  return `You are implementing one item of Stydra's w68 wave. Item "${it.key}": ${it.title}. Read your brief first, in full: ${it.brief}

Setup in the worktree you were started in (a fresh git worktree of /Users/brandon/memora at main):
  [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules   # never run ln when node_modules already exists: it plants a self-link inside the shared directory and breaks npm for everyone
  cp /Users/brandon/memora/.env.local .env.local
  git switch -c million/w68-${it.key}
Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md). Ports: app ${p.app} (next start for measurement; next dev --webpack for quick checks), fake/fb server ${p.fb}, Chrome DBG ${p.dbg}; any Chrome profile under ${W}/${it.key}/. Stop every server and Chrome you start before returning. Reproduce the problem on main FIRST (before editing), then fix, then show it gone.

Up to two sibling items run concurrently in other worktrees. You own ONLY these files: ${JSON.stringify(it.owned_files)} — plus new files you create, the ten i18n dictionaries (append new keys in a block named for your item so merges stay clean), and tests. If the fix truly needs another file, touch it minimally and say so in findings. ${W33_FILES}

${SCOPE}

${MACHINE}

${HARD_RULES}

${GATE}

Commit on million/w68-${it.key} in this repo's style (read git log -15: full-sentence subjects saying what the student gets), ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

Every behaviour change needs a test that fails on main and passes on your branch; kill at least one mutant of your fix. Read files by range. Return ok=false with the reason if the brief turned out wrong or you could not finish; never claim a check or number you did not run. Short report.`
}

function reviewPrompt(it, i, r) {
  const p = ports(i)
  return `Adversarially review branch ${r.branch} (worktree ${r.worktree_path}) of Stydra against its brief ${it.brief}. Diff: git -C ${r.worktree_path} diff main...${r.branch}.

Your job is to REFUTE that it is correct and shippable. LEAN review: work from the diff and the code; run tsc, the item's own test files and at least two mutants (shasum backup/restore/verify); do NOT run npm run build or the whole suite, and start a browser only if the claim is a layout or interaction measurement you cannot settle by reading. Aim for about 20 minutes. Reproduce the original problem on main yourself; confirm the branch fixes it; hunt regressions on untouched paths, other locales (si, ko at least), signed-out vs signed-in, free vs Pro vs Max, a reply with no board, a corrupt board, or prose after the BOARD line (must still show the whole text answer), IG webview UA at 390 and 320 px, files touched outside the brief's ownership. ${MACHINE} ${GATE} Ports if you need a server: app ${p.app + 1}, fb ${p.fb + 1}, DBG ${p.dbg + 1}; stop everything after.

${HARD_RULES}

Implementer's report (verify, do not trust): ${JSON.stringify({ gate: r.gate, before: r.reproduced_before, mutants: r.mutants, after: r.measured_after, findings: r.findings }).slice(0, 6000)}

"blocking" = a defect a student or the owner would hit (a WRONG or truncated text answer shown to a student; mic-blocked, webview strip or paid wall behaviour lost; a Free user getting more than one full board or the Pro boards; a Pro/Max user blocked or double-counted against the quota; a changed price, allowance or trial; an extra AI call; an invalid or hostile board breaking the reply or evaluating as code; provider error text reaching a student; lost text answer; speech and strokes out of step or stuck; a hydration error, a layout jump, a dead CTA before hydration, untranslated UI in a non-en locale), a broken gate, the brief's problem not fixed, a regression, a vacuous test, or a claimed number that does not reproduce. Style nits are nonblocking. Do not edit files except a temporary mutant you restore. Short report.`
}

function fixPrompt(it, i, r, rv) {
  const p = ports(i)
  return `In the git worktree ${r.worktree_path} on branch ${r.branch} (Stydra w68 item ${it.key}, brief ${it.brief}), a reviewer found these blocking defects:
${JSON.stringify(rv.blocking, null, 2)}

For each: confirm it (reproduce where possible), fix the real ones, and refute the wrong ones with evidence. Add or tighten a test per fix and show a mutant it kills. If a part cannot be fixed cleanly, revert that part rather than land it. Re-run the lean gate below. ${MACHINE} ${GATE} Commit on the same branch in the repo's style ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
${HARD_RULES} Ports: app ${p.app + 2}, fb ${p.fb + 2}, DBG ${p.dbg + 2}. Return a short plain-text report: each defect -> fixed/refuted/reverted with evidence, new commit shas, gate numbers.`
}


// ---------- Design ----------
phase('Design')
const plan = await agent(`You are the designer for Stydra's w68 wave (repo /Users/brandon/memora, read-only for you; you write only under ${SPEC_DIR} and ${W}/briefs, mkdir -p first). ${W33_FILES}

${SCOPE}

Read by line range: app/voice-tutor/page.tsx and whatever it imports for layout, mic, webview strip and walls (and their tests: grep -l voice-tutor tests/); components/Whiteboard.tsx and the w67 TutorBoard mount; the board parser in the w67 reply path (where BOARD: is split off) and the /api/chat and /api/solve prompts; lib/whiteboard/layout (labels, subscripts, ticks, forces); app/ai-tutor-chrome.tsx (the double mount); scripts/ai-spend; ${W.replace('w68','w67')}/live/REPORT.md and its boards/ for the concrete failures. Look at the current /voice-tutor at 360 and 1280 in the local harness (fake Supabase, kill switch, fake /api/chat) and save before-PNGs to ${W}/before/.

Write:
1. ${SPEC_DIR}/SPEC68.md (under ~100 lines): the voice-tutor layout at 360 and 1280 (a plain wireframe in text: what is where, the ONE state indicator and its three states, the controls and their sizes, what is removed), what stays (mic-blocked, webview strip, walls, gating, speech sync, locales) and the tests that pin each; the parser contract for prose after BOARD: (text kept whole, text wins on disagreement); the exact prompt rule changes and their token budget; the layout fixes.
2. Briefs (each under ~70 lines) for UP TO 3 disjoint items in ${W}/briefs/<key>.md, e.g. "voice-tutor-layout" (app/voice-tutor and its own components, i18n in all ten locales, before/after PNGs), "board-reply-fixes" (parser keeps trailing prose, prompt rules, /solve last-line conflict, ai-spend 'board' rows; tests with hand-written replies including the incline case), "board-drawing-fixes" (lib/whiteboard/layout and components/whiteboard: subscripts, number+unit, tick labels, forces; plus the tutor's double mount if no other item owns that file). No two items may own the same file; name the shared contract each depends on so they can build in parallel.

${MACHINE}
${HARD_RULES} You edit nothing in the repo.`, { label: 'design', phase: 'Design', model: 'opus', schema: DESIGN })

const ITEMS = (plan && plan.items ? plan.items : []).slice(0, 3)
log(`design: ${ITEMS.length} items — ${ITEMS.map(x => x.key).join(', ')}`)
if (!ITEMS.length) return { plan, results: [], integration: 'no items designed' }

const CONTRACT = `The w68 contract: ${plan.spec} (SPEC68) on top of ${BOARD_DOCS}. Never change lib/whiteboard/types.ts or the reply contract beyond what SPEC68 says — if it is wrong, say so in findings.`

// ---------- Implement -> Review -> Fix ----------
const results = await pipeline(
  ITEMS,
  (it, _o, i) => agent(implPrompt(it, i) + '\n\n' + CONTRACT, { label: `impl:${it.key}`, phase: 'Implement', isolation: 'worktree', model: 'opus', schema: IMPL }),
  (r, it, i) => {
    if (!r || !r.ok) return { key: it.key, impl: r, review: null, fix: null }
    return agent(reviewPrompt(it, i, r) + '\n\n' + CONTRACT, { label: `review:${it.key}`, phase: 'Review', model: 'sonnet', schema: REVIEW })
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

const integration = await agent(`You are the integrator for Stydra's w68 wave (${ITEMS.length} items: ${ITEMS.map(x => x.key).join(', ')}; /voice-tutor redesigned around the board, plus the w67 live-test fixes). LEAN wave, so YOUR gate on the merged tree is the first full one — expect cross-item breakage, and drop (git revert) an item you cannot make green in ~20 minutes. Work in /Users/brandon/memora on main. Local main is origin/main ${MAIN} plus one commit adding this wave's script; git fetch origin main first and rebase local main onto it if it moved. Never force-push; on a non-fast-forward, fetch, rebase, re-gate, push. You make NO live Anthropic call.

${CONTRACT}

Land (cherry-pick every commit on each branch since its merge-base, oldest first, including fix commits). A reviewer's blocking finding neither fixed nor convincingly refuted lands nothing for that item; NOT_FINISHED lands nothing. i18n conflicts: keep both blocks. After each item, tsc and the item's own tests; reset an item that breaks them.
${JSON.stringify(land, null, 2).slice(0, 90000)}
Full reports: the "result" lines of journal.jsonl in the newest directory under /Users/brandon/.claude/projects/-Users-brandon-memora/*/subagents/workflows/. Keep ${W}/integrate/PROGRESS.md current after every numbered step.

${MACHINE}

Then (ports app 4097, fb 4098, Chrome DBG 9897):
1. Gate the merged tree: npx tsc --noEmit (0); npm run build (87/87 or the new count, say so); npx eslint app components lib scripts tests (prints nothing); after the build, STYDRA_GATE=1 npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u (fail 0; baseline ${BASELINE}). If i18n keys changed, the doc stating the en.ts key count must match (tests/docs.test.ts). Keep board and voice-tutor code out of / /try /auth /upgrade first loads (they must not move beyond the documented budgets; if a budget must move, move it with a documented reason as Session 76 did).
2. Walk, in headless Chrome on the merged tree (own profile under ${W}/integrate/, fake Supabase and kill switch before Chrome, /api/chat and /api/solve answered by a FAKE that returns a board reply, a reply with prose after the BOARD line (the incline case: the corrected text must show), a corrupt board and no board; mic permission denied once): /voice-tutor at 360x740 with the IG webview UA, at 390 and at 1280, as Free (first board full, second locked with Unlock) and as Pro; listening / thinking / speaking states visible; mic-blocked message; no hydration warning, no sideways scroll, no external request. Save after-PNGs to ${W}/integrate/shots/ next to the designer's ${W}/before/.
3. Copy ${W}/briefs and ${SPEC_DIR}/SPEC68.md into .claude/million/waves/w68-briefs/ and commit.
4. If code landed and the gate is green: git push origin main (auto-deploys). Wait for Ready (npx --yes vercel@latest ls stydra; fallback /Users/brandon/.npm/_npx/69f9afb961c37556/node_modules/.bin/vercel); a next/font failure gets one identical redeploy. Curl only: /api/health/ai ({"ok":true}); curl -sI / /try /auth /si /upload /upgrade /dashboard /solve /voice-tutor (200 or expected redirect); /upgrade has 149.99. IndexNow exactly once: npm run indexnow > ${W}/integrate/indexnow.log 2>&1, read it, never re-run. Never /api/generate or /api/try on production.
5. Write "## Session 78" at the end of .claude/million/SESSIONS.md (match Session 77's shape, tight): where it ran and gate numbers; deploy and time; (0) "The voice tutor and the board, in plain words" FIRST for a non-engineer owner (what the screen looks like now and what was removed, what a student sees as Free and as Pro, the wrong-answer bug and that it is fixed, how drawing changed, where the before/after PNGs are, what w69/w70 do next); (a) what shipped per item with evidence; (b) unverified (no live call ran: say which prompt changes are untested against the real model); (c) still open: carry Session 77's (c); (d) next: w70 colour comfort (suggest it before w69 so the landing screenshots use the new palette), w69 landing redesign, a later small live test of the new prompt rules, non-blocking review notes, and the designer's dropped line: ${JSON.stringify(plan ? plan.dropped : '').slice(0, 3000)}. Commit and push (same rebase rule).
Commit messages in the repo's style (git log -15), ending with exactly:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

${HARD_RULES.replace('Never push (only the integrator pushes). ', 'You are the only agent that pushes code, and only to origin main. ')} If the merged gate fails and you cannot fix it cleanly, do NOT push code — still write and push the session record with what failed.

Return plain text, short: landed items with original and new shas, anything not landed and why, gate numbers, walk results with 3-4 PNG paths (before and after), deploy id/state, curl outputs, indexnow status, the session record sha and the final origin/main sha.`, { label: 'integrate', phase: 'Integrate', model: 'opus' })

return { plan: { spec: plan.spec, items: ITEMS.map(x => ({ key: x.key, title: x.title })), dropped: plan.dropped }, results: results.map(x => x && { key: x.key, ok: !!(x.impl && x.impl.ok), blocking: x.review ? x.review.blocking.length : null, fixed: !!x.fix }), integration }
