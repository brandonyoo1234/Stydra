# podcast-plain-script: the recap script on screen is plain paragraphs, and the prompt stops asking for a hyped host

## Problem (verified on ad9affb0)
- app/podcast/page.tsx:807 prints `{script}` in one `<p>` with no cleaner and no whitespace handling, so paragraph breaks collapse into a wall and any `**bold**`, `## Part one`, `[INTRO]` or dash the model wrote is shown. lib/speech.ts:199 already strips `[*_`#>~]` before speaking: the ear is protected, the eye is not.
- app/api/podcast/route.ts:124-134 returns `readProse` text untouched. Its prompt (:90-103) asks for "fun, engaging", "conversational, energetic and encouraging", forbids only "bullet points or headers" and itself contains an em dash.
- The recap is stored per pack (`saveRecap`, page :454; lib/podcast-store.ts), so a decorated script is re-shown on every return.
Who: anyone generating a recap, a plan-gated feature a buyer is judging; the owner asked for a natural voice.

## Fix
- Route: `plainProse` (lib/model-json.ts, import only) on the script before the empty check; keep `truncated`, the void/refund paths and the response shape exactly.
- Page: draw the script as paragraphs (split on blank lines), and pass a kept recap through plainProse when it is read or shown, so recaps saved before the fix are clean too. Confirm lib/model-json.ts is safe to import in a client page (no server-only import); if it is not, clean with `stripEmphasis` from lib/markdown-inline.ts plus a local line pass instead. What is spoken must stay the same text that is shown.
- Prompt: plain spoken sentences only; no asterisks, headings, emoji, bracketed stage directions or speaker labels; no dashes as punctuation, use a comma or a full stop; replace "fun, engaging" and "energetic and encouraging" with the way you would talk a friend through it the night before the exam; keep the open, close, 400-word and language lines. No em dash in the prompt text itself.

## Owned files
app/api/podcast/route.ts, app/podcast/page.tsx, tests/podcast-script-is-plain.test.ts (new)

## Measure
Harness with /api/podcast intercepted, canned script "**[INTRO]**\n\n## Part one\nToday we cover *photosynthesis*.\n\nSecond paragraph.": before, one block with the markers; after, two paragraphs, no `**`, no `#`. A recap stored in the old shape in localStorage (see lib/podcast-store.ts for the key) shows clean after reload. No text outside its box at 320 and 390 px in en and ko. The play control still reads the whole script.

## Tests that must fail on main
- Route with the suite's stub provider answering the decorated script: the returned `script` has no `**` and no leading `#`. Use word-to-word dashes only in dash assertions: plainProse's dash rule is being narrowed by another item this wave (digits and formulas will keep their dashes).
- Source pin: the page no longer prints `{script}` inside a single `<p>`; the prompt has no "energetic", no —, and names plain text.
Mutant: delete the plainProse call in the route. Unchanged green: podcast-store, podcast-retry-says-it-is-trying, the refund pins.

## Do not change
app/api/chat/route.ts and app/voice-tutor/page.tsx (the voice-prompts item cleans voice replies at the route), lib/model-json.ts, lib/speech.ts, lib/podcast-store.ts, quota and voice-check behaviour. Wording quality cannot be proven without a model call: say so.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
