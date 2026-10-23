export const meta = {
  name: 'w77-voice-unlocked-controls',
  description: 'w77 (Mac, small, Pro plan): clear the unlocked board's step controls from the pinned talk row at 360. Local only, no model calls.',
  phases: [{ title: 'Build' }, { title: 'Review' }],
}

const W = '/Users/brandon/.stydra-waves/w77'
const TOKEN_RULE = 'Be token-efficient: plan briefly, use the cheapest capable model for any sub-agent (sonnet or haiku, one at a time), only open files you need, do not re-read files, do not explain unless asked, keep reports under 10 lines.'
const HARD_RULES = `Hard rules: never print secrets or env values. .env.local Supabase is PRODUCTION: every harness fakes Supabase and a kill switch fails every non-local request before Chrome starts. Never call /api/generate, /api/try or any model route (no live model calls this wave), never load stydra.xyz in a browser (curl only), no cron, mail, push, Lemon Squeezy, Meta, Vercel env or Supabase DDL. Never push or merge into main. Commits end with: Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Read node_modules/next/dist/docs/ for any Next API you touch. ${TOKEN_RULE}`

const SPEC = `On /voice-tutor at 360px (harness from /Users/brandon/.stydra-waves/w76/h, fixtures boards.json, the "full" unlocked run), the board's step controls sit at y 561-605 while the pinned talk row starts at y 572, so controlsClear is false: the talk row covers the controls until the user scrolls (the locked board is already clear, w72). Find how w72 cleared the locked case and make the unlocked board's controls clear of the talk row at the first viewport on a phone (md:hidden / phone-only changes only; a wide screen must not change). Options: shrink the unlocked stage on a phone, move the controls above the stage, or reserve space; pick the smallest that keeps the board readable and the talk button reachable. Measure controlsClear, CLS and talk-row/nav positions before/after for both locked and unlocked runs; CLS must not rise above 0.065 (locked) / 0.053 (unlocked). If no safe change exists, change nothing and say so. Screenshots to ${W}/.`

phase('Build')
const build = await agent(`You work in the git worktree you were started in (fresh worktree of /Users/brandon/memora main). Setup: [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules; cp /Users/brandon/memora/.env.local .env.local; git switch -c million/w77-voice-unlocked-controls. Reuse a harness from /Users/brandon/.stydra-waves/w69/ (fake Supabase, outside requests blocked) with free ports. Write results to ${W}/.

${SPEC}

Gate before finishing: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0). Commit on the branch; do not push.

${HARD_RULES} Stop every server and Chrome you start. Report: branch, commits, gate numbers, CLS before/after per shifter.`, { label: 'build', phase: 'Build', isolation: 'worktree', model: 'sonnet' })

phase('Review')
const review = await agent(`Review branch million/w77-voice-unlocked-controls of /Users/brandon/memora (git diff main...million/w77-voice-unlocked-controls), read-only. Report only real defects, ranked, with file:line and a failing scenario (talk button unreachable, CLS regression, locked-board fit broken, weakened test, desktop layout change). If clean, say SHIP.

${SPEC}

Build report: ${JSON.stringify(build).slice(0, 2500)}

${HARD_RULES}`, { label: 'review', phase: 'Review', model: 'sonnet' })

return { build, review }
