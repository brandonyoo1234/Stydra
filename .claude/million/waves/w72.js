export const meta = {
  name: 'w72-voice-tutor-locked-board-overlap',
  description: 'w72 (Mac, small, Pro plan): fix the /voice-tutor locked-board overlap (pinned talk row covers step controls/Unlock at 360), measure CLS before/after, measure the "$149.99/year" tap target. Local only, no model calls.',
  phases: [{ title: 'Build' }, { title: 'Review' }],
}

const W = '/Users/brandon/.stydra-waves/w72'
const TOKEN_RULE = 'Be token-efficient: plan briefly, use the cheapest capable model for any sub-agent (sonnet or haiku, one at a time), only open files you need, do not re-read files, do not explain unless asked, keep reports under 10 lines.'
const HARD_RULES = `Hard rules: never print secrets or env values. .env.local Supabase is PRODUCTION: every harness fakes Supabase and a kill switch fails every non-local request before Chrome starts. Never call /api/generate, /api/try or any model route (no live model calls this wave), never load stydra.xyz in a browser (curl only), no cron, mail, push, Lemon Squeezy, Meta, Vercel env or Supabase DDL. Never push or merge into main. Commits end with: Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Read node_modules/next/dist/docs/ for any Next API you touch. ${TOKEN_RULE}`

const SPEC = `(A) /voice-tutor at 360px wide: when the board is locked, the sticky talk row (added in 427db759) covers the step controls and the Unlock link until the page is scrolled. Fix it so both stay reachable without scrolling and the talk button stays reachable (e.g. reserve bottom space equal to the pinned row, or place the controls above it). Read .claude/million/SESSIONS.md "## Session 80" for context. Measure CLS on /voice-tutor at 360 BEFORE the fix and AFTER (same harness, same fake data, report both numbers; the earlier 0.525/0.268 had no baseline). (B) Measure, do not necessarily change, the "or $149.99/year" tap target on /upgrade at 360: report its rendered box in px; if under 44px tall, enlarge it with padding only (no copy or layout change otherwise). Add a test only where a contract is pinnable (e.g. the reserved space). Screenshots before/after to ${W}/.`

phase('Build')
const build = await agent(`You work in the git worktree you were started in (fresh worktree of /Users/brandon/memora main). Setup: [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules; cp /Users/brandon/memora/.env.local .env.local; git switch -c million/w72-voice-overlap. Reuse a harness from /Users/brandon/.stydra-waves/w69/ (fake Supabase, outside requests blocked) with free ports. Write results to ${W}/.

${SPEC}

Gate before finishing: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0). Commit on the branch; do not push.

${HARD_RULES} Stop every server and Chrome you start. Report: branch, commits, gate numbers, CLS before/after, tap-target px before/after.`, { label: 'build', phase: 'Build', isolation: 'worktree', model: 'sonnet' })

phase('Review')
const review = await agent(`Review branch million/w72-voice-overlap of /Users/brandon/memora (git diff main...million/w72-voice-overlap), read-only. Report only real defects, ranked, with file:line and a failing scenario (overlap still present at 360, talk button unreachable, CLS regression, weakened test, desktop layout change). If clean, say SHIP.

${SPEC}

Build report: ${JSON.stringify(build).slice(0, 2500)}

${HARD_RULES}`, { label: 'review', phase: 'Review', model: 'sonnet' })

return { build, review }
