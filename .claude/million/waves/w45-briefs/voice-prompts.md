# voice-prompts: the tutor, /solve and deep-dive prompts ask for the plain desk voice the quiz explanation already has

## Problem (verified on ad9affb0)
- app/api/chat/route.ts:214-235: "dedicated study tutor", "praise specifically what they got right", "correct warmly", "Warm, encouraging tone", em and en dashes in the prompt's own sentences, and example lines such as `"Now you explain it back to me — what does [concept] mean…"` that a model copies. No rule against markdown or openers for typed replies and no math rule (MATH_FORMAT lives only in app/api/solve/route.ts:38). SPOKEN (:33) also contains an em dash. A voice reply (`voiceMode === true`, :244) is returned uncleaned and app/voice-tutor/page.tsx:1445 prints it raw.
- app/api/solve/route.ts:201-206: "Be thorough but clear. Use numbered steps." with nothing about headings, bold, rules or dashes, which is the shape models answer with `### Step 1` and `---`.
- app/api/deepdive/route.ts:78-90: "brilliant teacher — think Richard Feynman crossed with the best YouTube explainer", "Open with a hook", "punchy 'key takeaway'".
- lib/explain-prompt.ts:5-17 records that this "warm, specific tutor" wording produced "Your cards show that… **consistent use**—just like…" and holds the habit list that fixed it.
Who: every tutor reply, worked solution and deep dive; the tutor quota is how a free account judges Pro. The owner asked for this by name. No lift is measurable at ~33 visitors a week.

## Fix
- New lib/voice-rules.ts exporting the habit rules as constants (PLAIN_TEXT, NO_DASHES, NO_OPENERS incl. no closing encouragement, everyday words said to "you") and MATH_FORMAT moved here. lib/explain-prompt.ts imports them so there is one copy; its output must still satisfy tests/explain-voice.test.ts unchanged.
- Chat: replace the praise / warm / encouraging lines with the desk voice, remove dashes from the prompt and its example questions, add the rules and MATH_FORMAT; allow short numbered lines only when listing steps. Keep the Feynman loop, QUIZ MODE, LECTURE and the answer-first rule; where tests/tutor-answers-first.test.ts pins bytes keep them, and where a pinned sentence holds a dash change both together and say so. When `voiceMode === true`, run the reply through `plainProse` (import from lib/model-json.ts) before returning; typed replies stay byte-identical.
- Solve: "number the steps 1., 2., 3.; no headings, no bold, no horizontal rules; the last line is the answer on its own", keep MATH_FORMAT and both call sites (:175, :206).
- Deepdive: drop the persona, hook and "punchy" lines for "explain it the way you would to a friend who missed the lecture"; no dashes, no markdown inside `content`, paragraphs separated by blank lines; the JSON envelope and its keys unchanged.

## Owned files
lib/voice-rules.ts (new), lib/explain-prompt.ts, app/api/chat/route.ts, app/api/solve/route.ts, app/api/deepdive/route.ts, tests/voice-rules.test.ts (new), tests/solve-math-format.test.ts, tests/tutor-answers-first.test.ts

## Measure
No model may be called. Evidence is the prompt text and the stub: print each route's prompt before and after and attach the diff. With the stub provider answering "**Right**, the *rate* rises.", chat with voiceMode:true returns no asterisks; without voiceMode the reply is byte-identical to main.

## Tests that must fail on main
tests/voice-rules.test.ts reads each route's prompt literals: no — or – in text sent to the model; none of "Warm, encouraging", "praise", "hook", "punchy", "brilliant teacher"; each includes the shared PLAIN_TEXT and NO_DASHES constants; chat and solve include MATH_FORMAT; the voiceMode case above. Red on main for all three routes. Mutant: put one em dash back into the chat prompt. Unchanged green: explain-voice, deepdive-envelope, deepdive-answer, solve-calls-together, ai-void and refund pins.

## Do not change
app/api/generate/route.ts and app/api/try/route.ts (frozen card prompts), app/api/quiz-explain, app/api/podcast, app/api/study-plan, lib/model-json.ts, lib/markdown-inline.ts, any page, quotas, models, max_tokens. This proves the request, not the reply: list the wording as unverified until someone reads live replies.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
