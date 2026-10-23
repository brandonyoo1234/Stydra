export const meta = {
  name: 'w78-voice-short-phones',
  description: 'w78 (Mac, small, Pro plan): check /voice-tutor on short phones (360x640, 320x568, 667x375 landscape) and fix only real defects. Local only, no model calls.',
  phases: [{ title: 'Build' }, { title: 'Review' }],
}

const W = '/Users/brandon/.stydra-waves/w78'
const TOKEN_RULE = 'Be token-efficient: plan briefly, use the cheapest capable model for any sub-agent (sonnet or haiku, one at a time), only open files you need, do not re-read files, do not explain unless asked, keep reports under 10 lines.'
const HARD_RULES = `Hard rules: never print secrets or env values. .env.local Supabase is PRODUCTION: every harness fakes Supabase and a kill switch fails every non-local request before Chrome starts. Never call /api/generate, /api/try or any model route (no live model calls this wave), never load stydra.xyz in a browser (curl only), no cron, mail, push, Lemon Squeezy, Meta, Vercel env or Supabase DDL. Never push or merge into main. Commits end with: Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Read node_modules/next/dist/docs/ for any Next API you touch. ${TOKEN_RULE}`

const SPEC = `w76/w77 tuned /voice-tutor at 360x740 only (BOARD_FIT picture cap and the loading slot in app/voice-tutor/page.tsx, components/TutorBoard.tsx). Using the harness in /Users/brandon/.stydra-waves/w76/h/ (see also w77/) (locked and unlocked boards, fake Supabase), measure at 360x640, 320x568 and 667x375 landscape: talk button reachable and not covered, step controls and Unlock link clear of the pinned talk row, board readable (picture not shrunk to nothing), CLS. Fix only real defects (covered controls, unreachable talk button, CLS above 0.1) with phone-only changes; a wide screen must not change and the 360x740 numbers (CLS 0.065 locked / 0.039 unlocked, controlsClear true) must not regress. If all sizes are fine, change nothing and report the table. Screenshots to ${W}/.`

phase('Build')
const build = await agent(`You work in the git worktree you were started in (fresh worktree of /Users/brandon/memora main). Setup: [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules; cp /Users/brandon/memora/.env.local .env.local; git switch -c million/w78-voice-short-phones. Reuse a harness from /Users/brandon/.stydra-waves/w69/ (fake Supabase, outside requests blocked) with free ports. Write results to ${W}/.

${SPEC}

Gate before finishing: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0). Commit on the branch; do not push.

${HARD_RULES} Stop every server and Chrome you start. Report: branch, commits, gate numbers, CLS before/after per shifter.`, { label: 'build', phase: 'Build', isolation: 'worktree', model: 'sonnet' })

phase('Review')
const review = await agent(`Review branch million/w78-voice-short-phones of /Users/brandon/memora (git diff main...million/w78-voice-short-phones), read-only. Report only real defects, ranked, with file:line and a failing scenario (talk button unreachable, CLS regression, locked-board fit broken, weakened test, desktop layout change). If clean, say SHIP.

${SPEC}

Build report: ${JSON.stringify(build).slice(0, 2500)}

${HARD_RULES}`, { label: 'review', phase: 'Review', model: 'sonnet' })

return { build, review }
