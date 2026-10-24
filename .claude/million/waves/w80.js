export const meta = {
  name: 'w80-signup-friction',
  description: 'w80 (Mac, small, Pro plan): cut friction between the landing and a first study session for a signed-out phone visitor. Local only, no model calls.',
  phases: [{ title: 'Build' }, { title: 'Review' }],
}

const W = '/Users/brandon/.stydra-waves/w80'
const TOKEN_RULE = 'Be token-efficient: plan briefly, use the cheapest capable model for any sub-agent (sonnet or haiku, one at a time), only open files you need, do not re-read files, do not explain unless asked, keep reports under 10 lines.'
const HARD_RULES = `Hard rules: never print secrets or env values. .env.local Supabase is PRODUCTION: every harness fakes Supabase and a kill switch fails every non-local request before Chrome starts. Never call /api/generate, /api/try or any model route (no live model calls this wave), never load stydra.xyz in a browser (curl only), no cron, mail, push, Lemon Squeezy, Meta, Vercel env or Supabase DDL. Never push or merge into main. Commits end with: Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Read node_modules/next/dist/docs/ for any Next API you touch. ${TOKEN_RULE}`

const SPEC = `Goal: more of the few visitors reach a first study session. Walk the signed-out path at 360x740 in the fake-Supabase harness (/Users/brandon/.stydra-waves/w78/h/ shows the pattern): landing / -> CTA -> /try (demo, sample pack) -> /auth?mode=signup -> name -> plans step -> first study. Count taps and screens from landing to the first card or answer visible, note anything that blocks or delays (extra screen, vague CTA, field not needed, keyboard covering the button, tap target under 44px, layout shift, slow-looking state). Pick the single biggest friction that a small phone-only or copy-neutral change removes (e.g. a skippable step, a CTA that goes straight to the demo, a tap target) and fix it; add it to all ten locales if you add a key. Do not change pricing, plans, or what Free includes, and make no model or production calls. If nothing small and safe stands out, change nothing and report the tap/screen count table. Screenshots to ${W}/.`

phase('Build')
const build = await agent(`You work in the git worktree you were started in (fresh worktree of /Users/brandon/memora main). Setup: [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules; cp /Users/brandon/memora/.env.local .env.local; git switch -c million/w80-signup-friction. Reuse a harness from /Users/brandon/.stydra-waves/w69/ (fake Supabase, outside requests blocked) with free ports. Write results to ${W}/.

${SPEC}

Gate before finishing: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0). Commit on the branch; do not push.

${HARD_RULES} Stop every server and Chrome you start. Report: branch, commits, gate numbers, CLS before/after per shifter.`, { label: 'build', phase: 'Build', isolation: 'worktree', model: 'sonnet' })

phase('Review')
const review = await agent(`Review branch million/w80-signup-friction of /Users/brandon/memora (git diff main...million/w80-signup-friction), read-only. Report only real defects, ranked, with file:line and a failing scenario (talk button unreachable, CLS regression, locked-board fit broken, weakened test, desktop layout change). If clean, say SHIP.

${SPEC}

Build report: ${JSON.stringify(build).slice(0, 2500)}

${HARD_RULES}`, { label: 'review', phase: 'Review', model: 'sonnet' })

return { build, review }
