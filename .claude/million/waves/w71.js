export const meta = {
  name: 'w71-board-live-test-and-caching',
  description: 'w71 (Mac, small, Pro plan): a second small owner-approved live test of the w68 board prompt rules (force/incline diagrams, chemistry) against a LOCAL build only, plus prompt-caching the fixed system block of the chat route to cut the board\'s extra input cost. 1-token balance check first.',
  phases: [{ title: 'Build+Test' }, { title: 'Review' }],
}

const W = '/Users/brandon/.stydra-waves/w71'
const TOKEN_RULE = 'Be token-efficient: plan briefly, use the cheapest capable model for any sub-agent (sonnet or haiku, one at a time), only open files you need, do not re-read files, do not explain unless asked, keep reports under 10 lines.'
const HARD_RULES = `Hard rules: never print secrets or env values. .env.local Supabase is PRODUCTION: every harness fakes Supabase and a kill switch fails every non-local request before Chrome starts (the Anthropic API is the one allowed outside host, called by the local server only). Never call /api/generate or /api/try on production, never load stydra.xyz in a browser (curl only), no cron, mail, push, Lemon Squeezy, Meta, Vercel env or Supabase DDL. Never push or merge into main. Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>. Read node_modules/next/dist/docs/ for any Next API you touch. Live calls share production's Anthropic credit: do a 1-token balance check first and stop if it fails; at most 12 live calls in total, model as the route uses today. ${TOKEN_RULE}`

const SPEC = `Owner-approved this session: (A) a second small live test, local build only, of w68's board prompt rules (read .claude/million/SESSIONS.md "## Session 78" and the w67/w68 specs for what to measure: [board] console.info output tokens, steps, degraded, locked). Cases: a block on an incline with friction (force diagram: weight, normal, friction, components), a block on a floor, a chemistry case (balanced equation or mole ratio), and two non-board questions to confirm no board appears. Record per call: output tokens, steps, degraded, whether the board is correct, whether the words after the board contradict it. (B) Prompt-cache the fixed system block in app/api/chat/route.ts the way app/api/generate/route.ts does (cache_control ephemeral on the stable prefix; note Anthropic does not cache a prefix shorter than the model minimum, so check the block length first and say plainly if it is too short to cache or if the board's extra block can be moved into the stable prefix). Measure cache_creation/cache_read input tokens from two consecutive live calls and state the input-cost change. Add or adapt a test pinning the cache_control placement. No behaviour change otherwise.`

phase('Build+Test')
const build = await agent(`You work in the git worktree you were started in (fresh worktree of /Users/brandon/memora main). Setup: [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules; cp /Users/brandon/memora/.env.local .env.local; git switch -c million/w71-board-cache. Reuse the harness in /Users/brandon/.stydra-waves/w68/ or w70/harness/ with ports 4500/4503/9991. Write results to ${W}/.

${SPEC}

Gate before finishing: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0). Commit the caching change on the branch; do not push.

${HARD_RULES} Stop every server and Chrome you start. Report: branch, commits, gate numbers, per-case live results table, cache numbers, any prompt-rule defect found (do not fix prompt wording without saying so).`, { label: 'build', phase: 'Build+Test', isolation: 'worktree', model: 'opus' })

phase('Review')
const review = await agent(`Review branch million/w71-board-cache of /Users/brandon/memora (git diff main...million/w71-board-cache), read-only. Report only real defects, ranked, with file:line and a failing scenario: cache_control on a block that varies per request, a changed reply behaviour, a weakened test, a leaked secret or provider error text reaching a student. If clean, say SHIP.

${SPEC}

Build report: ${JSON.stringify(build).slice(0, 2500)}

${HARD_RULES}`, { label: 'review', phase: 'Review', model: 'sonnet' })

return { build, review }
