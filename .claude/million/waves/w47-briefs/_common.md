# Common to every w47 brief
Repo /Users/brandon/memora, main 6728a457. Work in your own worktree; never push.
Read AGENTS.md first (this Next.js differs from training data; read node_modules/next/dist/docs before touching framework APIs).
Iterate with `npx tsc --noEmit`, `npx eslint <your files>` (baseline is silence) and `npx tsx --test tests/<file>.test.ts`.
Also run the whole-tree guards a lean wave skips (seconds): tests/ime-enter, strip-comments, decorative-emoji, i18n, docs.
(Read CSS in tests through the suite's comment stripper; ask lib/keyboard which keys press a button; no literal decorative symbols in source, use escapes.)
New i18n key = all ten dictionaries in lib/i18n/dictionaries (en is the source of truth), placeholders identical, no em dashes in new copy.
Harness: production build against a FAKE Supabase on 127.0.0.1, kill switch before Chrome starts, headless installed Chrome with its own --user-data-dir,
every /api route answered in-page, no model call, no production page in a browser, no production write. Never print env values.
Mutation tests: shasum the file, mutate, see the test fail, restore byte-for-byte.
Touch only the files your brief owns (dictionaries and brand-new test files excepted).
