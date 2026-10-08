# Common to every w48 brief
Repo /Users/brandon/memora, main 9e8bc41e (code = de6606a2). Work in your own worktree; never push.
Read AGENTS.md first (this Next.js differs from training data; read node_modules/next/dist/docs before touching framework APIs).
Iterate with `npx tsc --noEmit`, `npx eslint <your files>` (baseline is silence) and `npx tsx --test tests/<file>.test.ts`.
Also run the whole-tree guards (seconds): tests/ime-enter, strip-comments, decorative-emoji, i18n, docs.
(Read CSS in tests through the suite's comment stripper; no literal decorative symbols in source, use escapes.)
New i18n key = all ten dictionaries in lib/i18n/dictionaries (en es fr pt de hi zh ja ko si; en is the source of truth),
placeholders identical, no em dashes in new copy, and in ko no "은(는)/(으)로" particle pairs after a placeholder.
Put a new key directly after the existing key your brief names, so two items never add on adjacent lines.
tests/docs.test.ts pins the key count quoted in HANDOFF-CONVERSION.md (line ~2237, "1,646/1,646"). If you add N keys,
raise that number by N in a SEPARATE commit touching only that file; the integrator rewrites it once for the wave.
Harness: production build against a FAKE Supabase on 127.0.0.1, kill switch before Chrome starts, headless installed
Chrome with its own --user-data-dir, every /api route answered in-page or canned, no model call, no production page in a
browser, no production write. Never print env values. Build with NODE_OPTIONS=--max-old-space-size=3072.
Mutation tests: shasum the file, mutate, see the test fail, restore byte-for-byte.
Touch only the files your brief owns (dictionaries, the HANDOFF count line and brand-new test files excepted).
Report: before/after numbers, what you could not verify, and anything you chose not to do.
