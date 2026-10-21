export const meta = {
  name: 'w69-landing-redesign',
  description: 'w69 (Mac, small, Pro plan): calm, de-slopped landing page for the TikTok traffic, plus the small /voice-tutor talk-button fix. One build agent on a local branch, one review agent, before/after shots at 360 and 1280 from the local harness only. Nothing deploys until the owner has seen the shots. No AI call.',
  phases: [{ title: 'Build' }, { title: 'Review' }],
}

const W = '/Users/brandon/.stydra-waves/w69'
const TOKEN_RULE = 'Be token-efficient: plan briefly, use the cheapest capable model for any sub-agent (sonnet or haiku, one at a time), only open files you need, do not re-read files, do not explain unless asked, keep reports under 10 lines.'

const HARD_RULES = `Hard rules: never print secrets or env values. .env.local Supabase is PRODUCTION: every harness fakes Supabase and a kill switch fails every non-local request before Chrome starts. Never call /api/generate or /api/try (intercept them), never load stydra.xyz in a browser (curl only), no cron, mail, push, Lemon Squeezy, Meta, Vercel env or Supabase DDL, no Anthropic call. Never push or merge into main. Commits end with the line: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>. Read node_modules/next/dist/docs/ for any Next API you touch (AGENTS.md). Machine: owner's Mac, NODE_OPTIONS=--max-old-space-size=3072 for builds; headless Google Chrome with its own --user-data-dir; capture the viewport only. ${TOKEN_RULE}`

const SPEC = `Goal, the owner's words: app/landing-page.tsx looks "AI slop". The owner just promoted Stydra on TikTok, so new visitors arrive on a phone (360-430px wide) and the page must convert them well: fewer gradients/glows/emoji/buzzwords; real screenshots or a short clip of the tutor drawing on its whiteboard (build it from the real board component rendering a fixed sample, no AI call); ONE headline, ONE primary CTA that goes to the /try path (check how /try and signup are wired today and keep that exact path working); a short proof line, the three plan prices as they are today (Pro 19.99, Max 39.99, yearly 149.99; do not change any price or plan copy meaning), and a clear last CTA. REMOVE components/ScrollStoryMotion.tsx and whatever drives it (components/ScrollStory.tsx, components/motion-live.ts, tests/still-motion.test.ts: delete or adapt only what is dead, keep tests green and honest). Use the new Soft sage tokens already on main (do not hard-code colours). KEEP: SEO text, JSON-LD, hreflang, all ten locales (add keys to en.ts and all ten dictionaries; remove dead keys everywhere; docs.test and the placeholder tests must pass), the webview prepaint, the /try path and the first-load budgets (or say plainly what moves and why). Conversion polish: tap targets >= 44px, the CTA above the fold at 360x740 with no horizontal scroll, no layout shift, no cookie/modal in the way, the signed-in redirect/CTA state still right, and a short 3-step "how it works" in plain words.
Also (small, same branch, separate commit): on /voice-tutor at 360 the talk button hides behind the bottom nav while a board shows, and at 1280 a locked board pushes it below the fold. Make the talk button always reachable (sticky above the nav / board height capped) without changing behaviour.`

phase('Build')
const build = await agent(`You build Stydra's w69 in the git worktree you were started in (fresh worktree of /Users/brandon/memora main). Setup: [ -e node_modules ] || ln -s /Users/brandon/memora/node_modules node_modules; cp /Users/brandon/memora/.env.local .env.local; git switch -c million/w69-landing. Read .claude/million/SESSIONS.md "## Session 79" first, then app/landing-page.tsx.

${SPEC}

First shoot BEFORE shots of / (landing) and /voice-tutor (with a board, fake /api/chat) at 360x740 and 1280x800 into ${W}/before/ (mkdir -p; reuse the harness in /Users/brandon/.stydra-waves/w70/harness/ with your own ports 4400/4403/9990). Then build, then AFTER shots into ${W}/after/ with the same names, and look at them yourself: say what you see, plainly. Gate before you finish: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87 unless you removed a route, say so), STYDRA_GATE=1 npm test (fail 0), and report the landing first-load JS before and after. Commit landing and voice-tutor separately on million/w69-landing. Do not push.

${HARD_RULES} Stop every server and Chrome you start. Report: branch, commits, gate numbers, budget before/after, what moved and why, paths of the shots.`, { label: 'build', phase: 'Build', isolation: 'worktree', model: 'opus' })

phase('Review')
const review = await agent(`Review branch million/w69-landing of /Users/brandon/memora (git diff main...million/w69-landing) against this spec, read-only. Report only real defects, ranked, each with file:line and a failing scenario: lost SEO text/JSON-LD/hreflang, a missing locale key, a broken /try or signup path, a hard-coded colour, an invisible-at-360 CTA, horizontal scroll, price copy changed, dead code left from ScrollStoryMotion, any test weakened to pass. If clean, say SHIP.

${SPEC}

Build report: ${JSON.stringify(build).slice(0, 2500)}

${HARD_RULES}`, { label: 'review', phase: 'Review', model: 'sonnet' })

return { build, review }
