# study-plan-voice: a study plan without ordered dashes, markdown or a closing pep line

## Problem (verified on ad9affb0)
app/api/study-plan/route.ts:117-120 system prompt: `You are a study coach...`, `Format each day as: "Day N — [Date label]: [2-3 concrete tasks]"`, `End with a short motivational note (1 sentence).` So every plan in every language has an em dash in each day heading by instruction and ends on stock encouragement. Nothing forbids markdown, the route returns `readProse` text untouched (:162-167), and the pack page's StudyPlanText prints `## Day 1 — Monday`, `# Study plan for Biology` and `---` as typed (app/pack/[id]/page.tsx:1417-1433, only stripEmphasis). `isPlanDayHeading` (lib/study-plan-text.ts:107) already accepts a colon separator, so the dash is not load-bearing.
Who: every student who sets an exam date and asks for a plan. The plan is stored and re-read daily until the exam, on exactly the return visit the product is trying to earn.

## Fix
- Prompt: plain text only, no markdown, asterisks, headings or bullets; no dashes as punctuation; each day opens on its own line as "Day N: [date label]" (label short enough for the parser's label ceiling in lib/study-plan-text.ts), then one or two short sentences of tasks said to "you" on the lines under it; nothing before Day 1; no closing encouragement or summary. Language note stays last. No em dash in the prompt text.
- Route, belt and braces, in a pure exported function in lib/study-plan-text.ts (e.g. `plainPlan(text)`): per line strip a leading `#{1,6} `, `> `, bullet marker, emphasis (stripEmphasis plus the bold-before-a-particle case), backticks; drop rule lines (`---`, `***`); on a line that is a day heading turn its first " — " / " – " into ": ". Do this yourself: do NOT rely on plainProse for the heading dash (another item is narrowing plainProse so a dash next to a digit stays). After cleaning, every line that was a day heading must still satisfy isPlanDayHeading. Apply it to the plan before returning; `truncated`, void/refund and status codes unchanged.
- Update the comment block in lib/study-plan-text.ts (:5-11) and tests/study-plan-heading.test.ts if it pins the old format string.

## Owned files
app/api/study-plan/route.ts, lib/study-plan-text.ts, tests/study-plan-voice.test.ts (new), tests/study-plan-heading.test.ts

## Measure
tsx: plainPlan("## Day 1 — Monday\n- **Review** 5 cards\n---\nYou've got this!") has no `#`, `**`, —, no rule line, first line passes isPlanDayHeading. Stored old-shape plans ("Día 1 — lunes 18 de agosto: …", "1日目 — 8月18日(月)") are still read as day headings by the unchanged page. Harness: pack page with /api/study-plan intercepted returning the decorated reply through your cleaned shape: day pills read "Day 1: Monday", "Day 2 of 5" labels (tests/study-plan-labels) still right, nothing outside its box at 320 px in en, ko, de.

## Tests that must fail on main
(a) the route's system prompt has no —, no "motivational", and names plain text, no markdown, no dashes; (b) the route with the stub provider answering the decorated reply returns the clean plan; (c) old stored shapes still parse. (a) and (b) are red on main. Mutant: restore the old format line; remove the cleaner call. Unchanged green: study-plan-labels, study-plan-store, study-plan-needs-cards, ai-void and the refund pins.

## Do not change
app/pack/[id]/page.tsx (owned by another item), lib/model-json.ts, lib/markdown-inline.ts, quotas, the request body. Wording quality is unverified without a model call: say so.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
