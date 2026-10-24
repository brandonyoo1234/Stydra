export const meta = {
  name: 'w81-exit-points',
  description: 'w81 (Mac, small, Pro plan): audit where a cold visitor would leave (landing to first study) and fix the worst exit points. Local only, no model calls.',
  phases: [{ title: 'Build' }, { title: 'Review' }],
}

const W = '/Users/brandon/.stydra-waves/w81'
const TOKEN_RULE = 'Be token-efficient: plan briefly, use the cheapest capable model for any sub-agent (sonnet or haiku, one at a time), only open files you need, do not re-read files, do not explain unless asked, keep reports under 10 lines.'
const HARD_RULES = `Hard rules: never print secrets or env values. .env.local Supabase is PRODUCTION: every harness fakes Supabase and a kill switch fails every non-local request before Chrome starts. Never call /api/generate, /api/try or any model route (no live model calls this wave), never load stydra.xyz in a browser (curl only), no cron, mail, push, Lemon Squeezy, Meta, Vercel env or Supabase DDL. Never push or merge into main. Commits end with: Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Read node_modules/next/dist/docs/ for any Next API you touch. ${TOKEN_RULE}`

const SPEC = `Goal: find where a cold, signed-out visitor (a student arriving from TikTok/Instagram on a 360x740 phone, never heard of Stydra) would give up, then fix the worst. Do NOT just count taps (w80 did: the path is short). Judge it as that student, screen by screen in the fake-Supabase harness (/Users/brandon/.stydra-waves/w80/h/ shows the pattern): landing (is the 5-second promise clear? what does it do, for whom, why better than ChatGPT/Quizlet?), /try demo (is the sample output impressive, fast-feeling, and does it hit the aha before asking for anything?), the signup wall (is it asked for too early, is the reason stated, social proof or trust cues, Google sign-in prominent?), post-signup onboarding (name, plans: does the plans step feel like a paywall before value?), the first study session (does the user get a win in under a minute, is the next step obvious?), and the return hook (why come back tomorrow). Also read the copy for jargon, vague CTAs, walls of text, and anything that looks untrustworthy. Produce a ranked list of at most 6 exit risks, each with the screen, evidence (quote or measurement), and a concrete small fix. Then implement the top 2-3 that are safe and small (copy, ordering, CTA targets, emphasis; add any new string to all ten locales). Do NOT change pricing, plan contents or what Free includes, and make no model or production calls. Put the ranked list in ${W}/AUDIT.md and screenshots in ${W}/.`

phase('Build')
const build = await agent(`You work in the git worktree you were started in (fresh worktree of /Users/brandon/memora main). Setup: [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules; cp /Users/brandon/memora/.env.local .env.local; git switch -c million/w81-exit-points. Reuse a harness from /Users/brandon/.stydra-waves/w69/ (fake Supabase, outside requests blocked) with free ports. Write results to ${W}/.

${SPEC}

Gate before finishing: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0). Commit on the branch; do not push.

${HARD_RULES} Stop every server and Chrome you start. Report: branch, commits, gate numbers, CLS before/after per shifter.`, { label: 'build', phase: 'Build', isolation: 'worktree', model: 'sonnet' })

phase('Review')
const review = await agent(`Review branch million/w81-exit-points of /Users/brandon/memora (git diff main...million/w81-exit-points), read-only. Report only real defects, ranked, with file:line and a failing scenario (talk button unreachable, CLS regression, locked-board fit broken, weakened test, desktop layout change). If clean, say SHIP.

${SPEC}

Build report: ${JSON.stringify(build).slice(0, 2500)}

${HARD_RULES}`, { label: 'review', phase: 'Review', model: 'sonnet' })

return { build, review }
