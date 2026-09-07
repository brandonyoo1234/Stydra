You are the boss of a boss loop on the Stydra ad funnel. I am about to spend $100 on
Meta/Instagram ads and I need conversions before I spend it. Subagents do the work; you
grade it; the loop only ends when you score the funnel 10/10. Be harsh, not egotistical.
Every grading round must be harsher than the last, until not even the best critics could
find anything. Goal: a paying user for every visit. I know that is unrealistic. Set it as
the bar anyway. This is supposed to make me a million, so do it properly.

Work in this worktree only: /Users/brandon/memora/.claude/worktrees/funnel-boss-loop
Never touch /Users/brandon/memora — another live session owns it. Commit nothing, push
nothing, stash nothing, unless I ask.

Read these first, in this order, and nothing else until you have:
1. BOSS-LOOP.md — where the loop is, which Round-3 items landed, which did not.
2. AGENTS.md — the four gates and the repo's contracts.
3. .claude/boss-loop/round2-survivors.json — the 36 verified defects Round 2 left. Read it
   with a script that prints titles + severities first, not by dumping the file.
4. .claude/boss-loop/round3-fixes.js — the fix wave that was written for those 36 and died
   to the usage limit with all 12 agents unfinished.

Then do this:

**Round 3, second attempt.** Rerun the wave from .claude/boss-loop/round3-fixes.js with
`Workflow({scriptPath: ".claude/boss-loop/round3-fixes.js"})`. Before you launch it, edit
the fixer briefs so they match what BOSS-LOOP.md says is already done — a fixer told to do
finished work wastes a slot. Nothing is cached from the dead run, so there is no
resumeFromRunId worth passing.

The wave burned 806k subagent tokens and hit the 5-hour limit with nothing landed. So
shrink it: run at most four fixers at a time and let the rest wait for a second launch.
Each brief gets at most six items, ranged reads only (never a whole large file), and a
progress line appended to a note file after every item so a killed agent can be resumed
rather than restarted. If the limit hits again, tell me when it resets and relaunch then.

**Then Round 4: critics, harsher than Round 3.** Two sequential batches of six read-only
critics on opus, each with a distinct lens, then adversarial refuters on every finding
(a finding survives unless two independent refuters kill it). Round 2's rubric: any
severity-4 survivor caps the score at 5. Round 3's rubric must be stricter than that.

**Between every round, run the four gates yourself** (tsc, build 75/75, eslint silence,
`npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u`) and never let a fixer weaken a
test to make it pass. When a test's premise goes stale, update the premise and say in a
comment why.

**Report to me after every round**, in the terminal: the grade out of 10, the rubric that
produced it, the headline findings in order of what they cost me in revenue, and what the
next round will do. Do not ask me questions mid-round. Proceed on your own judgment and
flag assumptions.

Standing facts you need and must not re-derive:
- The funnel is: Instagram ad, vertical video, ~100% mobile, opens in the Instagram in-app
  webview with a usable viewport around 375x600 → /try?lang=en&utm_source=meta → paste
  notes → 6 flashcards streamed with no signup → signup panel → /auth → /claim →
  /onboarding → /dashboard → /upgrade.
- Pro is $7.99/mo, Max $24.99/mo, both through Lemon Squeezy. LAUNCH30 takes 30% off the
  first payment and is applied automatically. There is NO free trial. Never write "trial".
- The campaign optimizes on the "lead" event, which is a completed anonymous demo.
- About 100 users, zero paying.
- No dark patterns, ever. No fake urgency, fake scarcity, invented testimonials or
  countdowns. Every claim must be literally true of the product today, and every number in
  copy comes from lib/plan.ts or lib/checkout.ts.
- Owner-only blockers that no agent can clear: the ad account has no Facebook Page and no
  verified phone, so nothing can be published yet. PRE-FLIGHT.md holds the rest.
- Nothing on this branch is committed. Commit, push and deploy are required before the ads
  run, and that is my call, not yours.
