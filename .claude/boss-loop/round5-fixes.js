export const meta = {
  name: 'boss-loop-round-5-fixes',
  description: 'Round 5: one strings fixer owns all ten dictionaries, then three surface fixers in parallel over disjoint files, then a gatekeeper that runs the four gates',
  phases: [
    { title: 'Strings', detail: 'one agent owns lib/i18n/dictionaries/* so ten-locale edits cannot collide' },
    { title: 'Surfaces', detail: 'three fixers over disjoint file sets, consuming the keys stage 1 wrote' },
    { title: 'Gate', detail: 'tsc, build 75/75, eslint silence, npm test fail 0' },
  ],
}

const W = '/Users/brandon/memora/.claude/worktrees/funnel-boss-loop'
const SCRATCH = '/private/tmp/claude-501/-Users-brandon-memora/494a909b-e8a0-4c1d-b33e-053046f6394a/scratchpad'

const RULES = `
You are a FIXER on Stydra, an AI study app about to spend $100 on Instagram ads.
Work ONLY in the git worktree at ${W}. /Users/brandon/memora belongs to another
live session: never read it, never write it, never cd into it. Use absolute
paths - the shell's cwd does not reliably persist between calls.

COMMIT NOTHING. PUSH NOTHING. STASH NOTHING. Leave every change on disk.

THE FUNNEL YOU ARE FIXING. An Instagram ad, vertical video, ~100% mobile, opens
in the Instagram in-app webview with a usable viewport near 375x600, and lands
on /try?lang=en&utm_source=meta. Paste notes, six flashcards stream with no
signup, then a signup panel, /auth, /claim, /onboarding, /dashboard, /upgrade.
Pro is $7.99/mo and Max $24.99/mo through Lemon Squeezy. LAUNCH30 takes 30% off
the first payment and is applied automatically. The campaign optimises on the
"lead" event, which is a completed anonymous demo.

RULES THAT OVERRIDE ANY FIX YOU ARE GIVEN.
1. There is NO free trial. Never write the word "trial" into user-facing copy.
   Supabase "Confirm email" is OFF (META-ADS-RUNBOOK.md:86), so never write copy
   implying an email round trip either.
2. No dark patterns, ever. No fake urgency, no fake scarcity, no invented
   testimonials, no countdowns. Every claim must be literally true of the
   product as it is today.
3. Every number in copy comes from lib/plan.ts or lib/checkout.ts. An
   unsourced number is a defect even when it sounds harmless.
4. NEVER weaken a test to make it pass. If a test's premise has genuinely gone
   stale, update the premise and write a comment saying why it changed. If a
   test is right and your change breaks it, your change is wrong.
5. Stay inside YOUR FILES, listed below. Read anything; write nothing else.
   Another fixer owns the files you were not given, and you will clobber it.

THE FOUR GATES, from ${W}:
  npx tsc --noEmit                                # 0 errors
  npm run build                                   # 75/75 static pages
  npx eslint app components lib scripts tests     # silence IS the baseline
  npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u
The boss ran all four immediately before this launch and they were green: tsc 0
errors, build 75/75, eslint zero bytes, npm test fail 0 / pass 4648. So every
failure you see is this launch's, and "it was already broken" is not available
to you as an explanation. Run tsc and the tests that touch your files before
you finish; you do not need to run the full build.

TOKEN ECONOMY, and it is not optional - a previous wave died to a usage limit
and landed nothing. grep -n first, then read at most 200 lines around the hit.
Never cat a large file: app/try/page.tsx and app/pack/[id]/page.tsx are both
over 1500 lines, and lib/i18n/dictionaries/en.ts is over 1700.

PROGRESS NOTE. Append one line to your note file after EVERY item, saying what
you changed and whether it typechecks. A killed copy of you is resumed from
that file rather than restarted, so a note written only at the end is worth
nothing.

WHEN YOU FINISH, return JSON matching the schema: what you changed per item,
what you deliberately did not change and why, and anything you noticed that was
not in your list.
`

const FIX_SCHEMA = {
  type: 'object',
  required: ['items', 'gates', 'noticed'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'status', 'what_changed'],
        properties: {
          id: { type: 'string' },
          status: { type: 'string', enum: ['done', 'partial', 'refused', 'already-correct'] },
          what_changed: { type: 'string', description: 'file:line and the substance of the edit' },
          why_not: { type: 'string', description: 'required when status is refused or partial' },
        },
      },
    },
    gates: { type: 'string', description: 'exact output of tsc and of the tests you ran' },
    noticed: { type: 'string', description: 'defects you saw that were not on your list - do NOT fix them, report them' },
  },
}

const groups = (args && args.groups) || []
if (!groups.length) return { error: 'no groups supplied' }

function brief(g) {
  const items = g.items.map((it, i) => (
    `\n--- ITEM ${g.key}-${i + 1} (id ${it.id}, severity ${it.severity}) ---\n` +
    `TITLE: ${it.title}\nEVIDENCE: ${it.evidence}\nPROPOSED FIX: ${it.fix}` +
    (it.boss_note ? `\nBOSS NOTE, which overrides the proposed fix where they disagree: ${it.boss_note}` : '')
  )).join('\n')
  return RULES +
    `\nYOUR FILES - the only paths you may write:\n${g.files}\n` +
    `\nNote file: ${SCRATCH}/round5-${g.key}.md\n` +
    `\nYOU HAVE ${g.items.length} ITEMS. Each was filed by a critic and survived three` +
    ` adversarial refuters, so the defect is real and the file:line is correct; what you` +
    ` still owe is judgement about the fix.\n${items}`
}

const stage1 = groups.filter((g) => g.stage === 1)
const stage2 = groups.filter((g) => g.stage !== 1)

let strings = []
if (stage1.length) {
  phase('Strings')
  strings = await parallel(stage1.map((g) => () => agent(brief(g), {
    label: 'fix:' + g.key, phase: 'Strings', schema: FIX_SCHEMA,
  })))
  log('Stage 1 done: ' + strings.filter(Boolean).length + '/' + stage1.length + ' agents returned')
}

phase('Surfaces')
const surfaces = await parallel(stage2.map((g) => () => agent(brief(g), {
  label: 'fix:' + g.key, phase: 'Surfaces', schema: FIX_SCHEMA,
})))
log('Stage 2 done: ' + surfaces.filter(Boolean).length + '/' + stage2.length + ' agents returned')

const reports = strings.concat(surfaces)
const dead = groups.filter((g, i) => !reports[i]).map((g) => g.key)

phase('Gate')
const gate = await agent(RULES +
  `\nYOUR FILES: anything in ${W} that you must touch to make the four gates green.\n` +
  `\nNote file: ${SCRATCH}/round5-gate.md\n` +
  `\nYou are the GATEKEEPER. Four fixers have just edited this tree in parallel.` +
  ` Run all four gates and make them green.\n` +
  `\nRules specific to you. (1) A fixer's change is presumed right: when a test` +
  ` fails, first ask whether the TEST's premise went stale, and if it did, update the` +
  ` premise with a comment saying why. Only revert a fixer when its change is` +
  ` actually wrong, and say so explicitly in your report. (2) NEVER delete an` +
  ` assertion or loosen a matcher to get to green - that is the one thing the owner` +
  ` has forbidden outright. (3) If two fixers edited the same lines and one is` +
  ` clobbered, restore the lost one rather than picking a winner. (4) Report the` +
  ` VERBATIM final output of all four gates. The boss reruns them and will compare.\n` +
  `\nWhat the fixers reported. Each item's detail is capped so that EVERY fixer` +
  ` reaches you: a truncated report is still a fixer you must audit.\n` +
  JSON.stringify(reports.filter(Boolean).map((r) => ({
    items: (r.items || []).map((it) => ({ id: it.id, status: it.status,
      what_changed: String(it.what_changed || '').slice(0, 1200) })),
    noticed: String(r.noticed || '').slice(0, 1500),
  }))) +
  (dead.length ? `\n\nTHESE FIXERS DIED and landed partial work - check their note files under ${SCRATCH}: ${dead.join(', ')}` : ''),
  { label: 'gatekeeper', phase: 'Gate', schema: FIX_SCHEMA })

return { reports: reports.filter(Boolean), dead_fixers: dead, gate }
