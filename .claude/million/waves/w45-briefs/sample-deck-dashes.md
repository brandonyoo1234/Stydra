# sample-deck-dashes: the sample deck every new signup studies first reads without em dashes, in all ten languages

## Problem (verified on ad9affb0)
The prewritten photosynthesis pack in lib/demo-packs/<locale>.ts uses the em dash as punctuation in text the student reads. en.ts:14 "Stage 1 — the light-dependent reactions" and "...require light — stop the light and they stop.", :15 "Stage 2 — the Calvin cycle", :17 "caps the rate — raising the others...", plus card answers. Lines with a dash outside comments, by my grep: en 5, ko 2, es 2, fr 4, de 8, pt 7, ja 2, zh 6, hi 9, si 7, sample-notes.ts 2 (the auditor counted occurrences: 67 in all). No model is involved: the dash is on screen every time.
Who: every visitor who presses the sample on /try and every signup who opens the sample pack. 3 of 4 new packs in a 14-day window were this deck. It is the deck that is supposed to prove the cards are good, and it carries the exact tell the owner complained about.

## Fix
Rewrite each dash sentence with a colon, comma or full stop that reads naturally in that language ("Stage 1: the light-dependent reactions", "Water. The O₂ comes from splitting H₂O, not from CO₂."). Also en dashes used as punctuation; keep a hyphen or minus inside a formula or a number range. Same card order and count in all ten files (the files say: reorder one, reorder all). Change nothing but the punctuation and the minimum wording around it; do not retranslate. Comments may keep their dashes.
Before editing, read lib/sample-match.ts, tests/sample-match.test.ts, tests/sample-pack.test.ts, tests/sample-disclosed.test.ts:
- If you change any `sampleNotes` / EN_SAMPLE_NOTES text, SAMPLE_FINGERPRINTS in lib/sample-match.ts must be recomputed (the test recomputes it), AND the old text must still match as the sample so a paste copied before this deploy does not start costing a model run: keep the previous fingerprints as accepted alternates, or leave the notes paragraphs alone and fix only the deck. Choose and say which.
- If a saved sample pack is recognised anywhere by its text or title (grep `isSamplePack`, lib/demo-packs/titles.ts), existing accounts' sample packs must still be labelled as samples. Titles must not change.
- grep the repo for any other copy of these sentences (components/ExamplePack.tsx, app/try/page.tsx DEMO_CARDS, tests) and keep them in step only through owned files; if a copy lives in an unowned file, leave that file and report it.

## Owned files
lib/demo-packs/en.ts, ko.ts, es.ts, fr.ts, de.ts, pt.ts, ja.ts, zh.ts, hi.ts, si.ts, lib/demo-packs/sample-notes.ts, lib/sample-match.ts (fingerprints only), tests/sample-voice.test.ts (new), tests/sample-match.test.ts (only if alternates are added)

## Measure
New test red on main, green after. Harness: /try sample reveal in en, ko and de shows no — in the six cards; a signed-in sample pack page shows none in steps, concepts or cards; pressing "Use sample notes" still makes 0 requests to /api/try and /api/generate (intercepted) in en and one other locale.

## Tests that must fail on main
tests/sample-voice.test.ts: for every LOCALES entry walk every string value of the demo pack (title, step heading and content, concept term and definition, card question and answer) and the sample notes; fail on —, on – or -- between words, on `**`, a leading `#`, or a backtick. Mutant: put one — back into ko.ts.
Unchanged green: sample-match, sample-pack, sample-disclosed, sample-press-picks-the-pack, try-sample-free, generate-sample-free.

## Do not change
Card or step counts and order, lib/demo-packs/titles.ts, app/try/page.tsx, app/api/*, the dictionaries. hi, si, ja, zh, ko edits have no native reader: list every changed sentence per language in the handoff.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
