# cjk-dashes-kept — the dash rule must leave Chinese, Japanese and Korean dashes as typed

## Problem (verified on main afa9f4d5 by the planner, tsx on the lib)
w59's dash reader rewrites CJK dashes to an ASCII comma and space:
- "光合作用——植物将光能转化为化学能的过程——发生在叶绿体中。" -> "光合作用, 植物将光能转化为化学能的过程, 发生在叶绿体中。"
- "光合成—植物が光を使う過程—は葉緑体で起こる。" -> "光合成, 植物が光を使う過程, は葉緑体で起こる。"
- "세포 호흡 — 포도당을 분해하는 과정 — 은 미토콘드리아에서 일어난다." -> "세포 호흡, 포도당을 분해하는 과정, 은 …" (particle detached)
- "ATP 合成酶——链中最后一个酶——利用梯度。" -> "ATP 合成酶, 链中最后一个酶, 利用梯度。"
Both `proseEmDashes` and `proseDashes` do it. Cause: lib/prose-dashes.ts:81 `DASH` matches `—+`; :83-84 BEFORE/AFTER_A_PROSE_DASH accept any \p{L}; `read()` (:349-371) ends on `return ", "`. Reached from lib/markdown-inline.ts (cards incl. /try, tutor, /solve, deep dive), lib/study-plan-text.ts and lib/model-json.ts.

## Who and cost
Every zh/ja/ko reader (three of ten LOCALES) on the first /try deck and every pack: half-width Latin punctuation where correct native punctuation was written. Session 69 (d) 4 lists it as a reviewer note not acted on.

## Fix
In `read()`, before the BEFORE/AFTER checks, return `whole` when `left` or `right` is Han, Hiragana, Katakana or Hangul (one `/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u` test). Leave the text byte for byte; do not substitute a full-width comma. Decide and state what happens when only ONE side is CJK ("ATP — 合成酶"): the rule above keeps it, which is the safe reading. Check CJK full-width punctuation neighbours too (e.g. "」——" / "——「"): they must also come back as typed (they may already, via the \p{Pe}/\p{Ps} path writing a comma: test it and guard if so).

## Owned files
lib/prose-dashes.ts, tests/prose-dashes.test.ts, tests/plainprose-dash-cases.test.ts

## Before / after
Before: the four strings above come back with ", " (run them through both exports with tsx). After: all four byte for byte from both exports and through `replyLines`/the card path if a test already drives those; "ATP synthase — the last enzyme — uses the gradient." still reads "ATP synthase, the last enzyme, uses the gradient."; every existing case in both test files unchanged.

## Tests that must fail on main
The four CJK strings + one mixed Latin/Han line + one Korean line with a spaced dash, asserted identical in and out, for both exports. One Latin line still getting commas (passes on main, guards over-reach). Mutation: delete the guard, the CJK cases go red.

## Do not change
The Latin behaviour, the en dash and `--` rules, the long-line timing tests (the guard must be O(1) per match), the chatter list, lib/markdown-inline.ts. /try's first-load budget is 256,200 with ~1,350 bytes of room: a one-regex guard is fine, a table is not.

## Rules for every w60 implementer
- Work only in your worktree; never push. Iterate with `npx tsc --noEmit`, `npx eslint` on your files and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the whole gate.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and fails every non-local request before Chrome starts. Never call /api/generate or /api/try for real (intercept), never load a production page in a browser, no live Anthropic call, no mail/push/cron, no Lemon Squeezy/Meta/Vercel/DDL.
- Mutation-test your new tests: shasum the file, mutate, see red, restore byte for byte.
- Read `node_modules/next/dist/docs/` before using a Next API you have not just seen used in this repo. ESLint baseline is silence.
