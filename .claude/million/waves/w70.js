export const meta = {
  name: 'w70-colour-comfort',
  description: 'w70 (Mac, small, Pro plan): friends say the colours hurt their eyes. One designer proposes 4 calmer palettes that keep the green tint, one render agent per palette applies it through the existing tokens on a local branch and shoots 360/1280 PNGs with WCAG numbers, one collator builds the side-by-side sheet and writes the session record. NOTHING ships: the owner picks one first. No AI call.',
  phases: [
    { title: 'Design', detail: 'one read-only designer: token map, 4 palettes, contrast script, shot list' },
    { title: 'Render', detail: 'one agent per palette: apply on a local branch, build, contrast, shoot' },
    { title: 'Collate', detail: 'side-by-side sheet, session record, no deploy of any palette' },
  ],
}

// Outside any session scratchpad, as w66-w68.
const W = '/Users/brandon/.stydra-waves/w70'
const BASELINE = 10328
const MAIN = '4ee7ee9f'

const TOKEN_RULE = 'Be token-efficient: plan briefly, then do the work with the cheapest capable model (any sub-agent you start uses model sonnet or haiku for simple edits and searches, one at a time); only open files you need, don\'t re-read files, don\'t explain unless asked, keep reports short.'

const CONTEXT = `No other wave runs in parallel now. Waves w34-w68 shipped (Sessions 44-78; main ${MAIN} plus one commit adding this script); read .claude/million/SESSIONS.md "## Session 78" (its (0) and (d)) FIRST. This wave is w70, run before w69 (landing redesign) so w69's screenshots use the new palette. Do not do w69 work here.`

const SCOPE = `w70 scope, the owner's words: friends say the colours hurt their eyes. Make 4 palette variations with lower glare, softer contrast, less saturated accents, no pure-white-on-pure-black text, calmer greens, that KEEP the slight green tint so the brand stays recognisably Stydra. Apply ONLY through the existing colour tokens (app/globals.css and wherever the tokens are defined, plus the theme-color meta / manifest / OG colours if they hard-code the old values); no layout, copy, route, price or behaviour change. Every text/background pair the app actually uses must pass WCAG AA (4.5:1 body, 3:1 large text and UI edges) in both light and dark if both exist; say plainly where a variant only reaches AA by a hair. Hard-coded hex values outside the tokens: list them; a variant may route them through tokens only if that stays inside the token files and the components that hard-code them, and the render agents must then all do the same so the variants stay comparable. NOTHING SHIPS this wave: the variants live on local branches, the owner picks one, and the next session lands that one.`

const HARD_RULES = `Hard rules (binding): never print secrets or env values. .env.local Supabase is PRODUCTION — in any harness every Supabase request is answered by your fake and a kill switch fails every non-local request before Chrome starts; never write production data; never call /api/generate or /api/try (intercept them); never load a production page in a browser (curl GET only); never trigger the reminder cron or send a push or an email; never touch Lemon Squeezy, Meta, Vercel env or Supabase DDL; no Anthropic calls at all. Any local server you start gets the URL of your fake, never the real one. Never push, never merge into main (only the collator commits, and only the session record and the wave's notes). Git commits end with the Co-Authored-By line given in your prompt. ${TOKEN_RULE}`

const MACHINE = `Machine: the owner's Mac (macOS, 32 GB, Node 24); up to four sibling agents build at once, so run npm run build with NODE_OPTIONS=--max-old-space-size=3072, and if a build dies of memory wait two minutes and retry. Harness browser: the installed Google Chrome, headless, with its own --user-data-dir (never the owner's profile) and a remote-debugging port from your port range. Capture the viewport only (no captureBeyondViewport).`

const DESIGN = {
  type: 'object',
  properties: {
    spec: { type: 'string', description: 'absolute path of SPEC70.md' },
    variants: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' }, name: { type: 'string' }, idea: { type: 'string' },
          tokens_file: { type: 'string', description: 'absolute path of this variant\'s token values' },
        },
        required: ['key', 'name', 'idea', 'tokens_file'],
      },
    },
    shots: { type: 'string', description: 'absolute path of the shot script/harness the render agents reuse' },
    contrast: { type: 'string', description: 'absolute path of the contrast checker' },
    notes: { type: 'string' },
  },
  required: ['spec', 'variants', 'shots', 'contrast', 'notes'],
}

const RENDER = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' }, branch: { type: 'string' }, worktree_path: { type: 'string' }, commit: { type: 'string' },
    shots_dir: { type: 'string' }, contrast: { type: 'string' }, gate: { type: 'string' }, findings: { type: 'string' },
  },
  required: ['ok', 'branch', 'worktree_path', 'commit', 'shots_dir', 'contrast', 'gate', 'findings'],
}

function ports(i) { return { app: 4200 + i * 3, fb: 4260 + i * 3, dbg: 9950 + i * 3 } }

// ---------- Design ----------
phase('Design')
const plan = await agent(`You are the designer for Stydra's w70 wave (repo /Users/brandon/memora, read-only for you; you write only under ${W}, mkdir -p first). ${CONTEXT}

${SCOPE}

Do:
1. Map the colour tokens: where they are defined (app/globals.css and any theme file), every token, its current value, and which pairs are used as text-on-background (grep the components). List hard-coded hex/rgb colours outside the tokens (count per file) and the theme-color meta, manifest and OG colours.
2. Shoot the CURRENT palette as the baseline, from a local production build of main in a git-archive copy under ${W}/base/src (clone node_modules with cp -cR, a symlink breaks Turbopack; copy .env.local), with a fake Supabase and a kill switch before Chrome. Screens: / (landing top), /dashboard signed-in, /voice-tutor with a board (fake /api/chat), a review/study card screen, /upgrade; each at 360x740 and 1280x800. Keep the harness at ${W}/harness/ so render agents reuse it with a different app URL and output dir; PNGs to ${W}/base/shots/<screen>-<width>.png.
3. Write ${W}/contrast.mjs: reads a token values file, prints every used text/background pair with its WCAG ratio and AA pass/fail, exit 1 on a body-text fail.
4. Design 4 variants, each keeping a slight green tint: e.g. (a) "Soft sage": muted green accent, off-black background with a green cast, off-white text; (b) "Paper": warmer light-leaning greys with a green-grey accent; (c) "Low glare dark": lowest contrast that still passes AA, desaturated mint; (d) "Moss": deeper, calmer green with neutral text. Write each as ${W}/variants/<key>.json {token: value} covering every token you mapped, and run contrast.mjs on each and on the current values; adjust until all body text passes.
5. ${W}/SPEC70.md (under ~80 lines): the token map, the 4 variants as a table (background, surface, text, muted text, accent, accent text, border) with their contrast numbers next to the current ones, what each one trades, the shot list and how a render agent applies a variant (exact files and the rule for hard-coded colours).

${MACHINE}
${HARD_RULES} You edit nothing in the repo. Stop every server and Chrome you start. Return the schema.`, { label: 'design', phase: 'Design', model: 'opus', schema: DESIGN })

const VARIANTS = (plan && plan.variants ? plan.variants : []).slice(0, 4)
log(`design: ${VARIANTS.length} variants — ${VARIANTS.map(x => x.key).join(', ')}`)
if (!VARIANTS.length) return { plan, results: [], collate: 'no variants designed' }

// ---------- Render ----------
phase('Render')
const results = await parallel(VARIANTS.map((v, i) => () => {
  const p = ports(i)
  return agent(`You render one palette variant of Stydra's w70 wave: "${v.key}" (${v.name}: ${v.idea}). Read ${plan.spec} first, then ${v.tokens_file}.

Setup in the worktree you were started in (a fresh git worktree of /Users/brandon/memora at main):
  [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules   # never run ln when node_modules already exists
  cp /Users/brandon/memora/.env.local .env.local
  git switch -c million/w70-palette-${v.key}
Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md).

Apply the variant's values through the token files exactly as SPEC70.md says (and the hard-coded-colour rule it gives, identically to the other variants). Then: node ${plan.contrast} ${v.tokens_file} > ${W}/${v.key}/contrast.txt (all body text must pass; if it does not, adjust the value in your branch and in a copy ${W}/${v.key}/tokens.json, and say so). Lean gate: npx tsc --noEmit (0); npx eslint app components lib scripts tests (prints nothing); the test files that pin the files you changed (grep -l their basenames in tests/), plus tests/docs.test.ts; NOT the whole suite. Then one production build (ports: app ${p.app}, fake ${p.fb}, Chrome DBG ${p.dbg}) and run the designer's harness ${plan.shots} against it, PNGs to ${W}/${v.key}/shots/<screen>-<width>.png, same screens and sizes as ${W}/base/shots/. Look at your PNGs: say if anything became unreadable or lost the green tint.

Commit on million/w70-palette-${v.key} (subject in the repo's style, e.g. "Try the ${v.name} palette: ..."), ending with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Do not push or merge. ${MACHINE}

${HARD_RULES} Stop every server and Chrome you start. Short report.`, { label: `render:${v.key}`, phase: 'Render', isolation: 'worktree', model: 'sonnet', schema: RENDER })
}))

// ---------- Collate ----------
phase('Collate')
const done = VARIANTS.map((v, i) => ({ key: v.key, name: v.name, idea: v.idea, r: results[i] ? JSON.stringify(results[i]).slice(0, 1500) : 'NOT_FINISHED' }))
const collate = await agent(`You are the collator for Stydra's w70 wave (palette variants; nothing ships). Work in /Users/brandon/memora on main. git fetch origin main first; if origin moved past local main's base, rebase local main onto it. ${CONTEXT}

Spec: ${plan.spec}. Variants and render reports:
${JSON.stringify(done, null, 2)}
Designer notes: ${JSON.stringify(plan.notes).slice(0, 2000)}

1. Build ${W}/compare/: for each screen and width, one side-by-side PNG (current | each variant, labelled with the variant name) using node + headless Chrome (an HTML page of <img> tags shot at full width), e.g. compare/voice-tutor-360.png. Also ${W}/compare/index.html with every pair and each variant's contrast table. Check each branch still exists and has its commit; mark a variant missing if its render failed.
2. Copy ${plan.spec}, ${W}/variants/ and each ${W}/<key>/contrast.txt into .claude/million/waves/w70-palettes/ and commit.
3. Write "## Session 79" at the end of .claude/million/SESSIONS.md (match Session 78's shape, tight): where it ran; that NOTHING was deployed and why; (0) "The colour choices, in plain words" FIRST for a non-engineer owner: each variant in one or two sentences (what it feels like, what it trades), its weakest contrast pair, and where to look (${W}/compare/); the local branch per variant (million/w70-palette-<key>) and that the next session lands the one the owner picks and gates/deploys it; (a) per variant evidence; (b) unverified; (c) still open: carry Session 78's (c); (d) next: land the chosen palette, then w69 landing redesign, then the later live test. Commit and push the record only (git push origin main; it carries no app code change, say so).
Commit messages in the repo's style ending with exactly:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

${MACHINE}
${HARD_RULES.replace('Never push, never merge into main (only the collator commits, and only the session record and the wave\'s notes). ', 'You push only the session record and the wave\'s notes to origin main; never merge a palette branch. ')}

Return plain text, short: variants with branch, commit, weakest contrast pair, the compare/ paths (3-4 best side-by-side PNGs), the session record sha.`, { label: 'collate', phase: 'Collate', model: 'sonnet' })

return { plan: { spec: plan.spec, variants: VARIANTS.map(v => ({ key: v.key, name: v.name })) }, results: results.map((r, i) => ({ key: VARIANTS[i].key, ok: !!(r && r.ok), branch: r && r.branch })), collate }
