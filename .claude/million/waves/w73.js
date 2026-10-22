export const meta = {
  name: 'w73-voice-tutor-cls',
  description: 'w73 (Mac, small, Pro plan): cut /voice-tutor layout shift at 360 from 0.373 toward 0.1. Local only, no model calls.',
  phases: [{ title: 'Build' }, { title: 'Review' }],
}

const W = '/Users/brandon/.stydra-waves/w73'
const TOKEN_RULE = 'Be token-efficient: plan briefly, use the cheapest capable model for any sub-agent (sonnet or haiku, one at a time), only open files you need, do not re-read files, do not explain unless asked, keep reports under 10 lines.'
const HARD_RULES = `Hard rules: never print secrets or env values. .env.local Supabase is PRODUCTION: every harness fakes Supabase and a kill switch fails every non-local request before Chrome starts. Never call /api/generate, /api/try or any model route (no live model calls this wave), never load stydra.xyz in a browser (curl only), no cron, mail, push, Lemon Squeezy, Meta, Vercel env or Supabase DDL. Never push or merge into main. Commits end with: Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Read node_modules/next/dist/docs/ for any Next API you touch. ${TOKEN_RULE}`

const SPEC = `/voice-tutor at 360px wide still has CLS 0.373 after w73 (0.525 before; good is <=0.1). Find what shifts (use a PerformanceObserver layout-shift log with sources in the local fake-Supabase harness, same fake data as /Users/brandon/.stydra-waves/w72/), fix the top shifters with reserved space or stable sizing only (no copy or visual redesign, desktop unchanged, keep every behaviour: mic-blocked, webview strip, paid walls, the locked-board fit from w73 and its test). Report CLS per shifter before/after and the final number; stop at <=0.1 or after the two biggest shifters, whichever first. Add a test only where a contract is pinnable. Screenshots before/after to ${W}/.`

phase('Build')
const build = await agent(`You work in the git worktree you were started in (fresh worktree of /Users/brandon/memora main). Setup: [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules; cp /Users/brandon/memora/.env.local .env.local; git switch -c million/w73-voice-cls. Reuse a harness from /Users/brandon/.stydra-waves/w69/ (fake Supabase, outside requests blocked) with free ports. Write results to ${W}/.

${SPEC}

Gate before finishing: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0). Commit on the branch; do not push.

${HARD_RULES} Stop every server and Chrome you start. Report: branch, commits, gate numbers, CLS before/after per shifter.`, { label: 'build', phase: 'Build', isolation: 'worktree', model: 'sonnet' })

phase('Review')
const review = await agent(`Review branch million/w73-voice-cls of /Users/brandon/memora (git diff main...million/w73-voice-cls), read-only. Report only real defects, ranked, with file:line and a failing scenario (talk button unreachable, CLS regression, locked-board fit broken, weakened test, desktop layout change). If clean, say SHIP.

${SPEC}

Build report: ${JSON.stringify(build).slice(0, 2500)}

${HARD_RULES}`, { label: 'review', phase: 'Review', model: 'sonnet' })

return { build, review }
