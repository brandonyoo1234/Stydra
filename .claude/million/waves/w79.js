export const meta = {
  name: 'w79-voice-landscape',
  description: 'w79 (Mac, small, Pro plan): fix /voice-tutor on a landscape phone (667x375). Local only, no model calls.',
  phases: [{ title: 'Build' }, { title: 'Review' }],
}

const W = '/Users/brandon/.stydra-waves/w79'
const TOKEN_RULE = 'Be token-efficient: plan briefly, use the cheapest capable model for any sub-agent (sonnet or haiku, one at a time), only open files you need, do not re-read files, do not explain unless asked, keep reports under 10 lines.'
const HARD_RULES = `Hard rules: never print secrets or env values. .env.local Supabase is PRODUCTION: every harness fakes Supabase and a kill switch fails every non-local request before Chrome starts. Never call /api/generate, /api/try or any model route (no live model calls this wave), never load stydra.xyz in a browser (curl only), no cron, mail, push, Lemon Squeezy, Meta, Vercel env or Supabase DDL. Never push or merge into main. Commits end with: Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Read node_modules/next/dist/docs/ for any Next API you touch. ${TOKEN_RULE}`

const SPEC = `At 667x375 landscape on /voice-tutor (harness /Users/brandon/.stydra-waves/w78/h/, locked and unlocked boards, fake Supabase) the bottom nav plus the pinned talk row (data-talk-row, sticky in app/voice-tutor/page.tsx) take 161px of 375, so the step controls and Unlock link sit under the row until scroll and the picture is partly covered. Under a landscape short-window media query only (e.g. orientation:landscape and max-height:480px; Tailwind arbitrary variant), make the row non-sticky or compact so controls and Unlock are clear of it at first view and the talk button stays reachable (scrolling to it is acceptable only if nothing is covered). Keep portrait results unchanged: 360x740 locked 0.065 / unlocked 0.039, 360x640, 320x568 (controlsClear true everywhere), wide screen untouched. Measure controlsClear, unlockClear, CLS, talk button reachable at 667x375 before/after, plus 360x740 and 320x568 regression. If no safe change exists, change nothing and say so. Screenshots to ${W}/.`

phase('Build')
const build = await agent(`You work in the git worktree you were started in (fresh worktree of /Users/brandon/memora main). Setup: [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules; cp /Users/brandon/memora/.env.local .env.local; git switch -c million/w79-voice-landscape. Reuse a harness from /Users/brandon/.stydra-waves/w69/ (fake Supabase, outside requests blocked) with free ports. Write results to ${W}/.

${SPEC}

Gate before finishing: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0). Commit on the branch; do not push.

${HARD_RULES} Stop every server and Chrome you start. Report: branch, commits, gate numbers, CLS before/after per shifter.`, { label: 'build', phase: 'Build', isolation: 'worktree', model: 'sonnet' })

phase('Review')
const review = await agent(`Review branch million/w79-voice-landscape of /Users/brandon/memora (git diff main...million/w79-voice-landscape), read-only. Report only real defects, ranked, with file:line and a failing scenario (talk button unreachable, CLS regression, locked-board fit broken, weakened test, desktop layout change). If clean, say SHIP.

${SPEC}

Build report: ${JSON.stringify(build).slice(0, 2500)}

${HARD_RULES}`, { label: 'review', phase: 'Review', model: 'sonnet' })

return { build, review }
