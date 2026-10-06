# pack-study-finish: the pack's study session ends with the same moment as the daily review, the card stops moving 1 px on every flip, and the history banner's sentence stays in its box

## Problem (verified in source on ad9affb0; measurements are the auditors')
- app/pack/[id]/page.tsx has no Confetti import. The flashcard summary (:776) shows only `Icon name={passDone ? "burst" : "clock"}` with study-fx-land; the recall-mode summary (~:1226-1282) likewise. components/ReviewSession.tsx:359 `if (next.finished) setConfetti(true)` and :644 render components/Confetti.tsx; a perfect quiz celebrates too. Measured: 6 cards all "Got it" on the pack page ends with no canvas, against one at the /review finish.
- Rating buttons :941/:944/:947 `relative tap tap-y rounded-lg px-5 py-2.5 flex-1 text-sm font-semibold` are 42 px; Prev/Next in the same slot are 44 px. Every flip moves the card 1 px (layout shift 0.0011). ReviewSession's ratings carry min-h-11.
- :3314 `<span className="flex-1 min-w-[12rem]">{t("pack.historyFailed")}</span>`: at 320 px with text enlarged 120% the 12rem minimum is wider than the row and the sentence stands past the red box (same defect measured at +33 px on the shared LoadFailed banner).
Who: pack study is the first session every new account has (sample pack to Study; the one paid signup who studied rated 15/16 cards here), and 25 of 37 pack-makers never came back after one pack. The end of the first session is the screen that matters most, and it is the only study surface that ends flat.

## Fix
- On the live transition to `passDone` in the rating handler (not on a restored or reloaded summary, not on a paused summary with the clock icon, not when 0 cards were rated), set a flag and render `<Confetti fire onDone>` once, as ReviewSession does. Same for the recall-mode finish. Confetti declines under prefers-reduced-motion and is a fixed canvas: confirm zero layout shift and that it does not sit above the upgrade offer's links (:882-887) in a way that eats a tap.
- Add `min-h-11` (plus inline-flex centring if needed) to the three rating buttons so the row is 44 px in both states.
- :3314 `min-w-[12rem]` becomes `min-w-[min(12rem,100%)]`.
No new strings, no dependency.

## Owned files
app/pack/[id]/page.tsx, tests/pack-study-finish.test.ts (new)

## Measure (harness, sample-pack owner, 390x844 and 375x667)
Before/after: canvas present after the last rating 0 then 1 with motion allowed, 0 under reduced motion; reload on the summary does not replay; a pass ending with cards still due does not fire; Exit mid-session does not fire. Rating buttons 44 px, card Y unchanged and no layout-shift entry across 6 flips. With the history read failing at 320 px and root font 120% in en, ko, si: the sentence's right edge inside the banner; at 390 px the Retry button placement as on main. Rating writes at the fake identical to main.

## Tests that must fail on main
tests/pack-study-finish.test.ts: source pins that the page renders Confetti from a flag set only on the live passDone transition, that each rating button carries min-h-11, and that no bare `min-w-[12rem]` remains in the file. If the "fires or not" decision can be a pure function, put it in the page-local helpers already used for the summary and unit-test it. Mutant: drop one class; fire on restore.

## Do not change
components/Confetti.tsx, components/ReviewSession.tsx, components/LoadFailed.tsx, lib/study-fx.ts, components/study-fx/* (other items own them; no streak badge here this wave), StudyPlanText, the deck dealing, rating and outbox logic, the upgrade offer, dictionaries. This file is ~4,000 lines: touch only the three places.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
