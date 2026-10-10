# nudge-dismiss-on-top — the upgrade nudge's X is painted over by its own content

## Problem (verified on main dd54b93a)
components/UpgradeNudge.tsx:182-186: the dismiss button is `absolute top-3 right-3 rounded-lg p-1.5`
and is followed in the DOM by `<div className="relative flex items-start gap-4">` (:188), which is
positioned and later, so it paints on top of the button. Audit on a production build (free plan, 32
packs, headless Chrome): the button is 27x36; `document.elementFromPoint` at its centre returns
`div.flex-1.min-w-0.pr-6`; 105 of 234 sample points belong to the button at 390x844 and 145 of 234 at
1280x720; a real touch and a real mouse press at the centre leave the nudge up. Keyboard Enter works.
Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-a11y/shots/nudge-390.png, nudge-390-after.png, nudge-1280.png.

## Who and cost
Every free student shown the upgrade nudge on the home screen who aims at the X. The one card that
asks for money looks broken at the moment it is read.

## Fix
Put the button above the content row: add `z-10` to the button (or move the button after the content
row). While there, give it a 44 px tap area without moving the glyph (the repo's `relative tap`
pattern or min-h-11 min-w-11 with the icon centred; see how other close buttons do it) — only if it
does not push the heading; the content keeps `pr-6` or gets the room it needs.

## Owned files
components/UpgradeNudge.tsx, new tests/upgrade-nudge-dismiss.test.ts

## Reproduce before / measure after
Harness (production build, fake Supabase, kill switch, headless Chrome own profile), free plan with
enough packs for the nudge, /dashboard at 390x844 and 1280x720, en and ko:
- Before: elementFromPoint at the centre of `button[aria-label="Dismiss"]` is the content div.
- After: it is the button or its child at every point of a 5x5 grid inside the button's box; a CDP
  touch (390) and mouse press (1280) at the centre remove the nudge; "Maybe later" and the upgrade
  button still work and the heading does not run under the X at 320 in ko and si.

## Tests that must fail on main
Source test: the dismiss button carries a stacking class above the content row, or comes after the
`relative` row in the JSX. Mutation: drop the class -> red.

## Do not change
The dismiss logic and its storage, the copy, the prices, when the nudge shows.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
