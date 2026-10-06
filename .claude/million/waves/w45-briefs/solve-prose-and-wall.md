# solve-prose-and-wall: AI replies drawn without markdown litter on /solve, the tutor and deep dives; "Try another" no longer deletes the kept answer under the wall

## Problem A (renderers), verified on ad9affb0
- lib/markdown-inline.ts exports only `stripEmphasis` (:76). Its closing rule will not close `**` against a letter, so Korean/Japanese `**정답**은` keeps its asterisks. lib/model-json.ts:210 has the fix (BOLD_BEFORE_A_PARTICLE) but only plainProse uses it (quiz explanation, grade feedback).
- app/solve/page.tsx:108-141 `renderText` knows `# ` and `## ` only: `### Step 1`, `#### Check`, `---`, `` `x = 2` ``, `> Note` are printed as typed.
- app/ai-tutor-chrome.tsx:209-232 `renderAssistantMessage` knows #..### but not ####, rules, backticks or `>`; its fullBold branch prints `fullBold[1]` (the greedy-group bug solve already documents at :124-133).
- lib/article-blocks.ts (`articleBlocks` :141): paragraph, list and heading text keep `**…**` before a particle, backticks and a leading `>`.
Who: students on /solve (the free plan's 5-a-month taste of Pro, shown beside the upgrade wall), the tutor and deep dives; Korean and Japanese readers on every bolded term. The owner asked for replies that do not read as machine output.

## Problem B (wall), verified
app/solve/page.tsx:560-573 `reset()` calls `clearSolve(userId)` and `setHint(null)`; :604 hides the picker when `wall?.replacesPicker`; the "Try another" button (~:808-811) renders under the wall too. A free student at 5/5 who presses it loses the kept answer for good and is left with only the paywall (auditor's run: key null, no picker, reload shows the wall alone).

## Fix
A. In lib/markdown-inline.ts add and export: `proseLine(line)` = stripEmphasis + the bold-before-a-particle pair + backticks off + a leading `> ` off; `isRuleLine(line)` for `---`, `***`, `___` (3+ of one mark, optional spaces); `headingOf(line)` returning `{ level, text } | null` for `#{1,6} `. Define the particle regex here as your own copy: DO NOT edit lib/model-json.ts (another item owns it). No dash conversion anywhere here (worked maths needs its minus signs), leave `$…$` alone.
   Use them in solve `renderText` (and the page's `plain()` if it exists), the tutor's `renderAssistantMessage` (also fix fullBold to clean the whole line), and articleBlocks' text. Headings of level 3-6 draw like the deepest style each renderer already has; rule lines draw nothing (or the existing blank spacer).
B. Do not render "Try another" while `wall?.replacesPicker` is true. Expose it as a named flag from `solveWall` in lib/solve-wall.ts (e.g. `canTryAnother`) so it is unit-testable. No copy change, no new i18n key.

## Owned files
lib/markdown-inline.ts, app/solve/page.tsx, app/ai-tutor-chrome.tsx, lib/article-blocks.ts, lib/solve-wall.ts, tests/prose-line.test.ts (new), tests/solve-wall-on-arrival.test.ts, tests/article-keeps-its-shape.test.ts

## Reproduce before / measure after
- tsx: stripEmphasis("**정답**은 x = 2입니다.") is unchanged on main; articleBlocks on "**미토콘드리아**는 세포의 `발전소`입니다" keeps asterisks and backticks.
- Harness /solve with a canned /api/solve reply holding `### Step 1`, `---`, `` `x` ``, `> note`, `**정답**은`: document text has no `#`, no backtick, no `**`, no line of hyphens after.
- Harness free 5/5 with a kept answer in `stydra-last-solve::<uid>`: before, button present and one click empties the key; after, no button, key and answer survive; at 4/5 the button still clears and the picker returns.

## Tests that must fail on main
- prose-line: each input above comes out clean; `3 * (x + 2) = 15`, `2**3 and 4**5`, `x - 3 = 7`, `a/b`, `- 5` survive byte-identical; `**電子伝達系**が` loses its asterisks. Mutant: remove the particle pair, the Korean case fails.
- solve-wall: the new flag is false exactly when replacesPicker is true; source pin that the button is gated on it.

## Do not change
lib/model-json.ts, app/pack/[id]/page.tsx (StudyPlanText stays; the study-plan item cleans at the route), app/api/*, any prompt, the dictionaries. Existing solve-shows-the-model-line, solve-hint, article-keeps-its-shape and markdown-inline guarantees stay green.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
