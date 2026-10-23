export const meta = {
  name: 'w76-voice-residual-cls',
  description: 'w76 (Mac, small, Pro plan): raise the /voice-tutor loading slot to ~28rem. Local only, no model calls.',
  phases: [{ title: 'Build' }, { title: 'Review' }],
}

const W = '/Users/brandon/.stydra-waves/w76'
const TOKEN_RULE = 'Be token-efficient: plan briefly, use the cheapest capable model for any sub-agent (sonnet or haiku, one at a time), only open files you need, do not re-read files, do not explain unless asked, keep reports under 10 lines.'
const HARD_RULES = `Hard rules: never print secrets or env values. .env.local Supabase is PRODUCTION: every harness fakes Supabase and a kill switch fails every non-local request before Chrome starts. Never call /api/generate, /api/try or any model route (no live model calls this wave), never load stydra.xyz in a browser (curl only), no cron, mail, push, Lemon Squeezy, Meta, Vercel env or Supabase DDL. Never push or merge into main. Commits end with: Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Read node_modules/next/dist/docs/ for any Next API you touch. ${TOKEN_RULE}`

const SPEC = `On /voice-tutor at 360px (harness from /Users/brandon/.stydra-waves/w73/), CLS is 0.080: shifter 1 (0.049, stage grows when the reply arrives) is a redesign, leave it. Shifter 2 (0.031): the real locked board is ~94px taller than the 22rem loading slot in app/voice-tutor/page.tsx. Raise that slot to ~28rem, keep it md:hidden and inside the 20-29rem range tests/voice-board-pending.test.ts allows, update the comment. Measure CLS before/after. If a taller slot makes unlocked boards shift up by more than it saves, change nothing and say so. Screenshots to ${W}/.`

phase('Build')
const build = await agent(`You work in the git worktree you were started in (fresh worktree of /Users/brandon/memora main). Setup: [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules; cp /Users/brandon/memora/.env.local .env.local; git switch -c million/w76-voice-residual-cls. Reuse a harness from /Users/brandon/.stydra-waves/w69/ (fake Supabase, outside requests blocked) with free ports. Write results to ${W}/.

${SPEC}

Gate before finishing: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0). Commit on the branch; do not push.

${HARD_RULES} Stop every server and Chrome you start. Report: branch, commits, gate numbers, CLS before/after per shifter.`, { label: 'build', phase: 'Build', isolation: 'worktree', model: 'sonnet' })

phase('Review')
const review = await agent(`Review branch million/w76-voice-residual-cls of /Users/brandon/memora (git diff main...million/w76-voice-residual-cls), read-only. Report only real defects, ranked, with file:line and a failing scenario (talk button unreachable, CLS regression, locked-board fit broken, weakened test, desktop layout change). If clean, say SHIP.

${SPEC}

Build report: ${JSON.stringify(build).slice(0, 2500)}

${HARD_RULES}`, { label: 'review', phase: 'Review', model: 'sonnet' })

return { build, review }
