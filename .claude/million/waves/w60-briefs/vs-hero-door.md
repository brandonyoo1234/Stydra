# vs-hero-door — the four /vs comparison pages get the Try button under the hero, not 7 to 16 screens down

## Problem (auditor measured a local production build; planner verified the markup)
/vs/quizlet at 390x844: the nav's "Try it free" is at y=6 in a static nav and scrolls away on the first swipe; the next link to /try is at y=7456 of 8057 px (~9 screens). At 320x568: y=8778 of 9551 (~16 screens). /vs/anki: 5702 of 6283 at 390. The hero (app/vs/quizlet/page.tsx:168-185: label, h1, one lead paragraph) has no button; the only in-body door is the closing pair at :299-307 (`<Link href="/try" className="btn-glow inline-flex items-center justify-center gap-2 px-5 py-3 text-base no-underline">Try the free demo` + arrowRight icon, and `<Link href="/#pricing" className="btn-ghost …">See pricing`). Same shape in anki (:157, :283-288), solvely (:162, :289-294), turbolearn (:173, :300-305). /pdf-to-flashcards, for contrast, has two hero buttons at y=479 and 536 on the same phone.

## Who and cost
A visitor who lands on a comparison page already looking for an alternative and wants to try after the first screen has no button in view until the end. Traffic to these pages is small today; the fix is four pasted blocks, plainly right, no measurement needed.

## Fix
In each of the four pages, repeat the existing closing pair (same Links, classes, words and icon) in a `<div className="mt-8 flex flex-wrap gap-3">` directly under the hero's lead paragraph, inside the hero wrapper. No new copy, no new component, no dictionary. If the four heroes are identical enough that a tiny shared server component is cleaner, do not: these pages are deliberately standalone static text and four pasted blocks keep the diff reviewable.

## Owned files
app/vs/quizlet/page.tsx, app/vs/anki/page.tsx, app/vs/solvely/page.tsx, app/vs/turbolearn/page.tsx, tests/vs-hero-door.test.ts (new). tests/vs-pages-listed.test.ts and tests/comparison.test.ts only if a pin there counts /try links.

## Before / after (local production build, headless Chrome; public static pages, no Supabase needed but keep the kill switch)
Before: `[...document.querySelectorAll('main a[href="/try"]')].map(a => a.getBoundingClientRect().top + scrollY)` gives one value (~7456 on quizlet at 390). After, for all four pages at 390x844, 320x568 and 1366x768: two values, the first inside the first screen at 390 and 1366; at 320x568 report where it lands (the lead paragraph is long; below 568 is still a gain from 8778, but say the number). Both hero buttons >= 44 px tall, documentElement.scrollWidth equals the viewport width at 320, the closing pair unchanged, build still 87/87 static pages, no client JS added to these routes (they must stay server components: no "use client").

## Tests that must fail on main
For each of the four sources: exactly two `href="/try"` Links inside <main>, the first before the first `<section`, with the btn-glow classes and the words "Try the free demo"; the pricing link beside it. Mutation: delete one hero block, red.

## Do not change
The comparison text, dates, JSON-LD, metadata, the disclaimer paragraphs, MarketingNav, the h1 classes.

## Rules for every w60 implementer
- Work only in your worktree; never push. Iterate with `npx tsc --noEmit`, `npx eslint` on your files and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the whole gate.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and fails every non-local request before Chrome starts. Never call /api/generate or /api/try for real (intercept), never load a production page in a browser, no live Anthropic call, no mail/push/cron, no Lemon Squeezy/Meta/Vercel/DDL.
- Mutation-test your new tests: shasum the file, mutate, see red, restore byte for byte.
- Read `node_modules/next/dist/docs/` before using a Next API you have not just seen used in this repo. ESLint baseline is silence.
