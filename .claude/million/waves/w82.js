export const meta = {
  name: 'w82-exit-points-2',
  description: 'w82 (Mac, small, Pro plan): fix exit risks 2, 3, 5 and 6 from the w81 audit. Local only, no model calls.',
  phases: [{ title: 'Build' }, { title: 'Review' }],
}

const W = '/Users/brandon/.stydra-waves/w82'
const TOKEN_RULE = 'Be token-efficient: plan briefly, use the cheapest capable model for any sub-agent (sonnet or haiku, one at a time), only open files you need, do not re-read files, do not explain unless asked, keep reports under 10 lines.'
const HARD_RULES = `Hard rules: never print secrets or env values. .env.local Supabase is PRODUCTION: every harness fakes Supabase and a kill switch fails every non-local request before Chrome starts. Never call /api/generate, /api/try or any model route (no live model calls this wave), never load stydra.xyz in a browser (curl only), no cron, mail, push, Lemon Squeezy, Meta, Vercel env or Supabase DDL. Never push or merge into main. Commits end with: Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Read node_modules/next/dist/docs/ for any Next API you touch. ${TOKEN_RULE}`

const SPEC = `Read /Users/brandon/.stydra-waves/w81/AUDIT.md (risks 2-6; risk 1 already landed). Fix, smallest first, each only if safe: (2) in the in-app-browser banner (components/BrowserHint.tsx) make the Open in Safari/Chrome buttons btn-ghost so they do not compete with Start review; keep the CLS reserve span in step. (5) for TikTok/Instagram/Facebook webviews show that banner above the signup form instead of below the fold. (3) on /try put the zero-effort sample-notes door before the photo door and give it primary weight, taking care with the doorTaken/sampleDoorRef race logic and tests. (6) one hero line on the landing that says why Stydra beats ChatGPT/Quizlet (grounded in the existing The difference section; no unverifiable claims, no pricing changes); new strings go into all ten locales. Skip any that cannot be made safe and say why. No pricing, plan or Free-allowance changes, no model or production calls. Harness pattern: /Users/brandon/.stydra-waves/w81/h/ (reuse). Measure CLS before/after on /, /try, /auth; it must not rise. Screenshots to ${W}/.`

phase('Build')
const build = await agent(`You work in the git worktree you were started in (fresh worktree of /Users/brandon/memora main). Setup: [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules; cp /Users/brandon/memora/.env.local .env.local; git switch -c million/w82-exit-points-2. Reuse a harness from /Users/brandon/.stydra-waves/w69/ (fake Supabase, outside requests blocked) with free ports. Write results to ${W}/.

${SPEC}

Gate before finishing: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0). Commit on the branch; do not push.

${HARD_RULES} Stop every server and Chrome you start. Report: branch, commits, gate numbers, CLS before/after per shifter.`, { label: 'build', phase: 'Build', isolation: 'worktree', model: 'sonnet' })

phase('Review')
const review = await agent(`Review branch million/w82-exit-points-2 of /Users/brandon/memora (git diff main...million/w82-exit-points-2), read-only. Report only real defects, ranked, with file:line and a failing scenario (talk button unreachable, CLS regression, locked-board fit broken, weakened test, desktop layout change). If clean, say SHIP.

${SPEC}

Build report: ${JSON.stringify(build).slice(0, 2500)}

${HARD_RULES}`, { label: 'review', phase: 'Review', model: 'sonnet' })

return { build, review }
