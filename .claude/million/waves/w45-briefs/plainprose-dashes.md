# plainprose-dashes: a quiz explanation or grade feedback keeps its minus signs, ranges and bonds

## Problem (verified on ad9affb0)
lib/model-json.ts:212-229 `plainProse` runs `.replace(/(?<=\S)\s*(?:—|\s–\s|\s--\s)\s*(?=\S)/g, ", ")` and strips a line-leading `#{1,6}\s+` or `[-•*]\s+`. Its doc comment (:200-202) says a dash between digits is a range or a minus and stays; that is true only of an unspaced en dash and a hyphen. Auditor's run of the real function: "The war ran 1914—1918" gives "1914, 1918"; "pH 7.35 – 7.45 is normal." gives "pH 7.35, 7.45 is normal."; "ΔG = ΔH – TΔS" and "ΔG = ΔH — TΔS" give "ΔG = ΔH, TΔS"; "5 -- 3 = 2" gives "5, 3 = 2"; "CH3—CH2—OH" gives "CH3, CH2, OH"; "Temperature fell to — 40 °C." gives "fell to, 40 °C."; "- 5 is the answer" gives "5 is the answer"; "# is the hash symbol" gives "is the hash symbol". Callers: lib/grade-answer.ts:73 (written-answer feedback) and app/api/quiz-explain/route.ts:145 (quiz explanation). Shipped in Session 54's addendum (4ed5ced, 400b3e2), never reviewed. tests/explain-voice.test.ts:60-70 pins only `26–28`, `5 - 2 = 3` and `26~28`.
Who: a student reading why they were wrong in a science, maths, chemistry or history pack. The explanation then states something false at the moment the product is selling accuracy. Low to moderate frequency; trust in the study loop.

## Fix
Turn a dash into a comma only when it sits between prose: a letter (\p{L}/\p{M}) or closing punctuation/bracket/quote on the left and a letter or opening bracket/quote on the right, with the u flag. Leave it when either neighbour is a digit, and when the clause (the text between sentence punctuation on that line) contains `=` or another operator sign, so ΔH – TΔS and CH3—CH2—OH survive. "to — 40 °C" must keep its minus (right neighbour is a digit). Do not strip a line-leading `- ` when the next token starts with a digit; strip a leading `#` run only as a heading marker followed by a letter-initial heading of more than one word (so "# is the hash symbol" is debatable: choose a rule, state it, pin it). The trailing-dash rule (`\s*—\s*$`) stays. Correct the doc comment to say what the rule now is. Still used by other items this wave (podcast script, voice replies): word-to-word behaviour ("the mitochondria — the powerhouse" gives a comma; `**정답**은`, backticks, headings, bullets) must not change.

## Owned files
lib/model-json.ts, tests/explain-voice.test.ts, tests/grade-verdict.test.ts (create it if absent, or add to the existing grade test: find it with `grep -ln readGrade tests/`)

## Measure
tsx table of every string above plus the existing prose cases, before and after, attached to the handoff. Add Korean and Japanese prose cases ("세포 — 생명의 단위", a particle after a number such as "1914–1918년") and Spanish/French spaced dashes, and say what each now yields. No browser needed; no route or page changes.

## Tests that must fail on main
Each reproduction string kept as-is (apart from intended markdown stripping) in tests/explain-voice.test.ts; one end-to-end `readGrade` case whose feedback holds "ΔG = ΔH – TΔS" and "1914 – 1918". Mutant: restore the old regex, the new cases fail; widen yours to digits, they fail. Existing explain-voice and grade tests stay green unchanged.

## Do not change
BOLD_BEFORE_A_PARTICLE's behaviour and the rest of lib/model-json.ts (readProse, JSON readers), lib/markdown-inline.ts (another item owns it), lib/grade-answer.ts, app/api/quiz-explain/route.ts, lib/explain-prompt.ts, any prompt.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
