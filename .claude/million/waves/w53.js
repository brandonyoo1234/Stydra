export const meta = {
  name: 'w53-lean-walks',
  description: 'w53 (Mac, lean): the known loose ends and five fresh lenses (what day it is and streaks, the subscription lifecycle, light and dark themes, a second look at how fun studying is, two tabs and two devices), a planner picks up to 14 fixes, lean implementers and reviewers, one integrator runs the full gate, pushes, checks the deploy and writes Session 63',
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
const W = `${SP}/w53`
const BASELINE = 8910

const W33_FILES = `No other wave runs in parallel now (ignore any mention of w33 running). Waves w34-w52 shipped 214 fixes (Sessions 44-62; main d75ac8f); read .claude/million/SESSIONS.md Session 62 (a), (b), (c), (d) FIRST, then Session 61's and the Session 54 addendum (grep -n '^## Session [45]' for line numbers) and do not re-propose what landed.`

const HARD_RULES = `Hard rules (binding): never print secrets or env values. .env.local Supabase is PRODUCTION — in any harness every Supabase request is answered by your fake and a kill switch fails every non-local request before Chrome starts; never write production data; never call /api/generate or /api/try through a server or on production (intercept them); never load a production page in a browser (curl GET only); never trigger the reminder cron or send a push or an email; never touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no live Anthropic calls. Any local server you start gets the URL of your fake, never the real one; the suite itself pins its own stub env since w39. Never push (only the integrator pushes). Mutation-test with a shasum backup of each file you mutate and restore byte-for-byte.`

const MACHINE = `Machine: the owner's Mac (macOS, 32 GB, Node 24); up to sixteen sibling agents build at once, so iterate with tsc and single test files, run npm run build with NODE_OPTIONS=--max-old-space-size=3072, and if a build dies of memory wait two minutes and retry. Harness browser: the installed Google Chrome, headless, with its own --user-data-dir (never the owner's profile) and a remote-debugging port from your port range.`

const LENSES = [
  { key: "loose-ends", lens: "Known loose ends, read Session 62 (b), (c) and (d) first and verify each on main d75ac8f before sizing it; read code, build only if you must measure. First the ones that cost a student something, each with a failing test or a measured walk as evidence: a Live Notes retry after a dropped stream spends a SECOND pack of the free month and leaves two packs with the same title (the half one and the whole one) \u2014 the retry should replace or complete the half pack and bill once; a held Enter on Show answer repeating onto the card and flipping it back; on a small phone at the tutor's wall the upgrade offer half under the composer; the typed-tutor button showing no allowance where the voice link beside it does; a date answered on the sample pack applied to the next upload for an account that already has its own packs; /upload's starting line below the fold on a first pack. Then the twice-dropped editor items, now that Edit is reachable on a phone and app/pack/[id]/page.tsx is free: Add a card in the pack editor, and a way to dismiss a write error in the edit bar. Then: the invite card's emoji depending on a jsdelivr fetch at render time (what does the card show when that fetch fails on production \u2014 tofu, a crash, or the title without the emoji?); a service worker installed before w53 showing the English offline page; the integrator's count repair 5e7e0272; the rest of Session 62 (d)4 and what still stands of Session 61 (d)4. Each candidate: file:line evidence, the smallest fix, EXACTLY which files it touches, grouped so owned files stay disjoint." },
  { key: "time-and-streaks", lens: "Everything that depends on what day it is. Read how 'today', due dates, the streak, the daily goal, 'held your streak', weekly charts, the reminder cron's day and the exam countdown are computed (grep for Date, toISOString, getTimezoneOffset, timeZone, startOfDay, streak, due). With unit tests under TZ=Asia/Seoul, America/Los_Angeles, Pacific/Kiritimati, Asia/Colombo (a :30 offset) and a DST-change day in Europe/Berlin and America/New_York, and a faked clock in the browser walk: a student who studies at 23:58 and 00:02 local (two days or one?); who flies Seoul \u2192 LA mid-streak (does the streak break or double-count, do cards due 'today' vanish or pile up); who studies on the 25-hour and 23-hour days; whose phone clock is a day wrong; an exam 'in 1 day' at 00:30 the night before; a card rated at 23:59 whose next due date is computed in UTC and so lands a day early or late; the weekly chart's bar for 'today' in a zone ahead of UTC; server-rendered dates that differ from the client's and flicker. Server and client must agree which day a rating belongs to. Report each wrong day with a failing test; no Supabase DDL." },
  { key: "billing-lifecycle", lens: "By code reading and unit tests against the stub PostgREST only \u2014 never a request to Lemon Squeezy, never a checkout or portal URL opened, never production: build the state machine of a subscription as the app sees it (the webhook route, lib/profile.ts saveProfile, the plan gates, /upgrade, settings' billing section, the ?upgraded=1 arrival) and feed the webhook handler canned, correctly signed test events in every order a real provider can send them: created then payment_success; payment_success BEFORE created; the same event twice; updated arriving out of order with an older timestamp; cancelled (still active until period end) then expired; payment_failed \u2192 past_due \u2192 recovered; refunded; a plan change Pro \u2192 Max and Max \u2192 Pro mid-period; monthly \u2192 yearly; an event for an email that has no account yet and the account made afterwards; two subscriptions on one account; an event whose custom user id is missing. After each sequence, what plan does the student have, when does it end, what do /upgrade and settings say, and are quotas the right plan's? Report every sequence that leaves a payer on free, a non-payer on a paid plan, a wrong end date, a duplicate profile row or a screen that lies, with a failing test. The first paying customer has not arrived yet; this is the path they will take." },
  { key: "dark-and-themes", lens: "Nobody has swept the themes. In light and dark (prefers-color-scheme and the in-app switch if there is one, including switching mid-session and the first paint before hydration), at 390x844 and 1280x720, screenshot and read every screen of the core loop and the secondary tools, every dialog, sheet, toast, wall, empty state, error state, the celebration and verdict animations, charts, the pack editor, form fields with autofill, focus rings, skeletons, scrollbars, the OG/invite card and the offline page. Report: text or icons that vanish or drop under 4.5:1 in one theme; a white or black slab that ignores the theme (hard-coded hex, an image or SVG with a baked background, an iframe, a canvas confetti colour); borders or dividers that disappear; a flash of the wrong theme on a hard load or on client navigation; the browser chrome colour (theme-color) and the iOS status bar not matching; right/wrong colours that are indistinguishable for red-green colour blindness without an icon or word; selection and autofill colours that make typed text unreadable. Walk it on a local production build with a faked Supabase behind the kill switch, in headless installed Chrome at 390x844 and 320x568, in en and ko (and si where text length matters). Every /api AI route is intercepted in-page with canned replies; make NO model calls. Report only what a student would actually feel: something broken, confusing, slow to respond, a dead press, text outside its box, an English string in a ko page, a moment that should feel good and falls flat. Each candidate: selector or file:line, a screenshot path, who hits it, the smallest fix, EXACTLY which files it touches." },
  { key: "study-delight-second-look", lens: "The owner asked that studying be 'so fun that people keep coming back', with animations for correct answers and, especially, a good explanation of WHY an answer is wrong. w44-w47 built that; nobody has walked it since five waves landed on top. With canned model replies only, play three full sessions as a student (a 12-card study run with mixed ratings, a 10-question quiz with 4 wrong, a /review of 20 due cards) in en and ko at 390x844, recording a frame sequence of each moment: the correct-answer beat (does it fire every time, within 100 ms, does it get stale by the tenth one or vary, does it ever block the next press); the wrong-answer moment (is the explanation there at once or behind a press and a wait, does it say why THIS chosen option is wrong and not only why the right one is right, is it short, free of ** marks and em dashes, in the student's language, and readable without scrolling on a phone); combo/streak feedback mid-session; the finish screen (does it name what was learned, what to do next, and give one reason to come back tomorrow that is true); sound or haptics if any (off by default? a switch?). Then say what is still flat: moments with no response at all, feedback that is identical every time, a wall of text where one line would do, a celebration that plays for a bad score. Propose S/M fixes only, no new model calls per card, the card prompt in app/api/generate/route.ts stays frozen. Walk it on a local production build with a faked Supabase behind the kill switch, in headless installed Chrome at 390x844 and 320x568, in en and ko (and si where text length matters). Every /api AI route is intercepted in-page with canned replies; make NO model calls. Report only what a student would actually feel: something broken, confusing, slow to respond, a dead press, text outside its box, an English string in a ko page, a moment that should feel good and falls flat. Each candidate: selector or file:line, a screenshot path, who hits it, the smallest fix, EXACTLY which files it touches." },
  { key: "two-tabs-two-devices", lens: "A student with the app open on a laptop and a phone, or in two tabs. With two browser contexts against one fake Supabase: rate cards on one and look at the other (does due count, streak, 'locked in N', the library's counts catch up on focus or stay stale until reload; does the stale one overwrite the newer rating); edit a pack title or card in one while the other is mid-study on it; delete a pack in one while the other is on its page, in its quiz or about to save a rating to it; sign out in one (what does the other do on its next press \u2014 a clear way back in, or silent failures); upgrade in one (does the other still show the free wall); change language or theme in one; finish onboarding in one while the other still shows it; start a generate in one and open /upload in the other (double spend?); the local outbox and per-user localStorage keys when two different accounts use the same browser one after the other. Report data lost, counted twice, or shown wrong for more than one focus/visibility change, with a failing test where it can be unit-tested. Walk it on a local production build with a faked Supabase behind the kill switch, in headless installed Chrome at 390x844 and 320x568, in en and ko (and si where text length matters). Every /api AI route is intercepted in-page with canned replies; make NO model calls. Report only what a student would actually feel: something broken, confusing, slow to respond, a dead press, text outside its box, an English string in a ko page, a moment that should feel good and falls flat. Each candidate: selector or file:line, a screenshot path, who hits it, the smallest fix, EXACTLY which files it touches." },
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

const GATE = `LEAN gate for you (the owner asked for faster waves; the integrator alone runs the full build and suite): npx tsc --noEmit (0); npx eslint app components lib scripts tests (must print nothing); and every test file you touch or that pins a file you changed (grep -l the file's basename in tests/), one at a time with npx tsx --test tests/<name>.test.ts, plus tests/i18n.test.ts and tests/docs.test.ts if you touched a dictionary, and ALWAYS the whole-tree guards that take seconds: grep -l -i 'ime-enter\\|strip-comments\\|decorative-emoji' tests/*.test.ts and run those files. ALWAYS also run tests/user-scope.test.ts, tests/i18n.test.ts and tests/docs.test.ts (whole-tree guards that a basename grep misses; w48 lost a review round to user-scope). Do NOT run npm run build or the whole npm test UNLESS your item needs a browser measurement — then one build, on your ports, and still not the whole suite. Say in your report exactly which checks you ran. Full-suite baseline on main d75ac8f for reference: ${BASELINE} pass / 0 fail.`

function ports(i) { return { app: 3800 + i * 3, fb: 3860 + i * 3, dbg: 9800 + i * 3 } }

function implPrompt(it, i) {
  const p = ports(i)
  return `You are implementing one item of Stydra's w53 wave. Item "${it.key}": ${it.title}. Read your brief first, in full: ${it.brief}

Setup in the worktree you were started in (a fresh git worktree of /Users/brandon/memora at main):
  [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules   # never run ln when node_modules already exists: it plants a self-link inside the shared directory and breaks npm for everyone
  cp /Users/brandon/memora/.env.local .env.local
  git switch -c million/w53-${it.key}
Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md). Ports: app ${p.app} (next start for measurement; next dev --webpack for quick checks), fake/fb server ${p.fb}, Chrome DBG ${p.dbg}; any Chrome profile under ${W}/${it.key}/. Stop every server and Chrome you start before returning. Reproduce the problem on main FIRST (before editing), then fix, then show it gone.

Up to fifteen sibling items run concurrently in other worktrees. You own ONLY these files: ${JSON.stringify(it.owned_files)} — plus new files you create, the ten i18n dictionaries (append new keys in a block named for your item so merges stay clean), and tests. If the fix truly needs another file, touch it minimally and say so in findings. ${W33_FILES}

${MACHINE}

${HARD_RULES}

${GATE}

Commit on million/w53-${it.key} in this repo's style (read git log -15: full-sentence subjects saying what the student gets), ending with:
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
  return `In the git worktree ${r.worktree_path} on branch ${r.branch} (Stydra w53 item ${it.key}, brief ${it.brief}), a reviewer found these blocking defects:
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
const plan = await agent(`You are the planner for Stydra's w53 wave. Six auditors returned candidates (below). Pick UP TO 14 items to build now, in parallel, each by one engineer in its own git worktree. Up to 14, not at least 14: a weak item wastes a worktree.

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

const integration = await agent(`You are the integrator for Stydra's w53 wave (${ITEMS.length} fixes from six audits: the loose ends and five fresh lenses; this wave is LEAN: implementers and reviewers did NOT run the build or the full suite, so YOUR gate on the merged tree is the first full one — expect to find and repair cross-item breakage, and drop (git revert) an item you cannot make green in ~20 minutes rather than hold the wave). Work in /Users/brandon/memora on main. Local main is origin/main d75ac8f plus one commit adding this wave's script; git fetch origin main first and, if origin/main has moved past d75ac8f, rebase local main onto it. No other wave runs in parallel. Never force-push; if a push is rejected as non-fast-forward, fetch, rebase, re-run the gate, push again.

Land (cherry-pick every commit on each branch since its merge-base, oldest first, including fix commits). If a reviewer's blocking finding was neither fixed nor convincingly refuted in fix_report, do NOT land that item. NOT_FINISHED lands nothing. Resolve conflicts in the i18n dictionaries by keeping both blocks; any other conflict: resolve only if obviously mechanical, else skip the later item and record why. After each item, run tsc and the item's own test files; skip (git reset to before it) an item that breaks them.
${JSON.stringify(land, null, 2).slice(0, 90000)}
Each field above is cut short so that EVERY item fits; the full implementer, reviewer and fixer reports are the "result" lines of the journal.jsonl in the newest directory under /Users/brandon/.claude/projects/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/subagents/workflows/ (match agentId to its "started" line\'s label). Check that the list above holds ${ITEMS.length} items before you start; if one is missing, read it from the journal.

${MACHINE}

Then:
1. Gate the merged tree: npx tsc --noEmit (0); npm run build (87/87, or update AGENTS.md's Checks in the same commit and keep tests/docs.test.ts green if the count changed); npx eslint app components lib scripts tests (prints nothing); after the build, STYDRA_GATE=1 npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u (fail 0). If i18n keys changed, any doc stating the en.ts key count must match (tests/docs.test.ts).
2. Check the merged tree on a local production build (next start on port 3797, fake Supabase on 3798 with the build made against it, DBG 9797, headless Chrome profiles under ${W}/integrate/, kill switch before the browser, every Supabase request faked, /api/generate and /api/try intercepted, never the live routes): for each landed item, the one check that proves it on the merged tree; plus / and /try render with no hydration warnings (en, si); a hard /dashboard and /upload load each read auth/v1/user once; /upgrade shows 19.99, 39.99 and 149.99. Stop all servers, then rebuild .next with the normal .env.local.
3. Copy each brief from ${W}/briefs into .claude/million/waves/w53-briefs/ and commit that on main.
4. If code landed and the gate is green: git push origin main (it auto-deploys). Wait for the production deployment to be Ready (npx --yes vercel@latest ls stydra; fallback binary /Users/brandon/.npm/_npx/69f9afb961c37556/node_modules/.bin/vercel). On a next/font build failure redeploy the identical source once before diagnosing. Then curl only (never a browser on production): curl -s https://stydra.xyz/api/health/ai ({"ok":true}); curl -sI for / /try /auth /si /upload /upgrade /dashboard (200 or the expected redirect); curl -s https://stydra.xyz/upgrade | grep -c 149.99 (>=1); one curl-able marker per landed item that has a signed-out one. Then run IndexNow exactly once, as its own foreground command with the output kept: npm run indexnow > ${W}/integrate/indexnow.log 2>&1; read that log for the status line, and NEVER re-run it (not on a timeout, not to see the output again, not after a second push of Session notes) — the last two waves pinged twice. Never call /api/generate or /api/try on production.
5. Write "## Session 63" at the end of .claude/million/SESSIONS.md (read Session 62 first and match its shape; keep it tight): where it ran (the owner's Mac again) and the gate numbers; the deploy and the time every before/after read starts from; (a) what shipped per item, one short paragraph each with before → after evidence; (b) unverified; (c) still open: carry Session 53's owner items and owner calls unchanged, plus any new owner calls; (d) next candidates: Session 53's list minus what landed, plus items not landed, the reviewers' non-blocking notes, and what the planner dropped (from ${W}/briefs and the plan's "dropped" line: ${JSON.stringify(plan ? plan.dropped : '').slice(0, 4000)}). Traffic is about 33 visitors a week with no paying customer: claim no funnel effect, only what was measured on the harness. Commit and push (same rebase rule).
Commit messages in the repo's style (git log -15), ending with exactly:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

${HARD_RULES.replace('Never push (only the integrator pushes). ', 'You are the only agent that pushes, and only to origin main. ')} If the merged gate fails and you cannot fix it cleanly, do NOT push code — still write and push the session record with what failed.

Return plain text: landed items with original and new shas, anything not landed and why, gate numbers, merged-tree checks, deploy id/state, curl outputs, indexnow status, the session record sha and the final origin/main sha.`, { label: 'integrate', phase: 'Integrate', model: 'opus' })

return { plan: { items: ITEMS.map(x => ({ key: x.key, title: x.title })), dropped: plan ? plan.dropped : null }, results: results.map(x => x && { key: x.key, ok: !!(x.impl && x.impl.ok), blocking: x.review ? x.review.blocking.length : null, fixed: !!x.fix }), integration }
