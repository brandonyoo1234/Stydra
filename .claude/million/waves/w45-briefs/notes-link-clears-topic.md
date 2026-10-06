# notes-link-clears-topic: "I have notes to paste" on the sample pack opens the notes box, not a topic pressed on /try an hour ago

## Problem (verified in source on ad9affb0; not reproduced in a browser)
components/TopicStart.tsx:246-251 links to `/upload?draft=try`. lib/try-topic.ts keeps `stydra-try-topic` for an hour (TRY_TOPIC_MAX_AGE_MS :44) and `tryTopicOnArrival` (:138) hands it to /upload when the draft mark is "try" and no notes were carried. So a visitor who pressed a topic on /try, signed up, opened the sample pack and then chose the NOTES path lands on /upload with the topic field open and prefilled. Session 54 (d)5 lists it.
Who: a new signup at the known activation wall (sample pack to first own pack) who has just said "I have notes". Few people today; the step is the one that matters.

## Fix
First read tryTopicOnArrival and how /upload treats `draft=try` (it also restores carried notes): decide between (a) `onClick={() => clearTryTopic()}` on the link, or (b) linking without the topic being eligible. Pick the one that still restores carried NOTES from /try if any exist. `clearTryTopic` is exported at lib/try-topic.ts:120. If the cleanest fix is a pure function ("notes link href / what to clear"), put it in lib/try-topic.ts so it is unit-testable.

## Owned files
components/TopicStart.tsx, lib/try-topic.ts (only if a helper is needed), tests/try-topic-carry.test.ts

## Reproduce before / measure after
Harness, signed-in owner of only the sample pack: set localStorage `stydra-try-topic` to a fresh entry, open the sample pack, press "I have notes to paste". Before: /upload opens on the topic field with the topic in it. After: the notes box is shown and focused as on a plain visit, the key is gone. Controls: the topic button on TopicStart still works; a stranger's topic press on /try followed by signup still arrives on /upload's topic field (Session 54 (a)8 behaviour); notes carried from /try still restore.

## Tests that must fail on main
A case in tests/try-topic-carry.test.ts for the notes link (source pin on the link plus the lib behaviour). Mutant: remove the clear.

## Do not change
app/upload/page.tsx, app/try/page.tsx, app/pack/[id]/page.tsx, copy, dictionaries.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
