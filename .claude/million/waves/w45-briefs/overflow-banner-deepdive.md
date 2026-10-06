# overflow-banner-deepdive: the load-failed sentence stays inside its red box, and the deep-dive footer buttons stop crushing their words

## Problem (verified in source on ad9affb0; measurements are the auditor's run on a production build, headless Chrome)
- components/LoadFailed.tsx:46 `<span className="flex-1 min-w-[12rem]">{t("common.loadFailed")}</span>` inside a `flex flex-wrap items-center gap-3 rounded-xl px-4 py-3` row. 12rem at a 120% root font is 230 px; inside the home hero card on a 320 px phone the row's content box is about 170 px, so the sentence stands 33 px past the banner's right border (si, ko, de). LoadFailed is on 17 screens; the narrow nested placements overflow.
- app/deepdive/page.tsx:544 `<div className="mt-8 flex gap-3">` holds Regenerate (btn-ghost, :549-552) and Study flashcards (btn-glow link, :558-561) with no flex-wrap. In German at 320 px with 120% text, "Karteikarten lernen →" runs 26 px out of its green button and "Neu generieren" breaks across four lines.
Who: a student on a small phone with enlarged text, at the moment a load failed (the screen asking them to retry) or at the only link from a finished article back to studying. Rare; it is exactly the "text protrudes out of its box" the owner asked to remove, and both fixes are one class.

## Fix
- LoadFailed: `min-w-[min(12rem,100%)]` (keeps the intent that Retry drops to the next line rather than squeezing the sentence, but the sentence can never be wider than the row). Confirm the built CSS contains the rule (Lightning CSS has silently dropped declarations before: grep the compiled stylesheet for the `min(` value).
- Deepdive row: `mt-8 flex flex-wrap gap-3`; add `text-center` / `justify-center` on the link only if the wrapped case needs it. Both controls stay at least 44 px tall on touch.
While in the harness, sweep the other LoadFailed placements you can reach (home, dashboard, review, settings, upgrade) at 320 px / 120% in si, ko, de and report any that still overflow; fix only inside the owned files.

## Owned files
components/LoadFailed.tsx, app/deepdive/page.tsx, tests/mobile-overflow-app.test.ts, tests/deepdive-overflow.test.ts (new)

## Measure
- Signed-in home with the profile/packs read failing, 320 px, `document.documentElement.style.fontSize='120%'`, si/ko/de: before, span right edge ~33 px past the alert; after, inside it. At 390 px / 100% the Retry button sits beside the sentence on wide rows (/settings) and below it in the home hero card, as on main.
- /deepdive with a saved article, ?lang=de, 320 px / 120%: before, label Range right edge ~26 px past the link's border box and the ghost button four lines tall; after, each label on one line inside its button, buttons stacked; at 390 px / 100% still side by side in en, de, ko. scrollWidth == clientWidth throughout.

## Tests that must fail on main
tests/mobile-overflow-app.test.ts: components/LoadFailed.tsx holds no bare `min-w-[12rem]`. tests/deepdive-overflow.test.ts: the footer row carries `flex-wrap`. Mutant: restore each class.

## Do not change
app/pack/[id]/page.tsx (its copy of the banner at :3314 is fixed by the pack-study-finish item), the deep-dive article renderer and lib/article-blocks.ts (another item), copy, dictionaries, the Retry behaviour.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
