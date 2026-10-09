# auth-login-tap — "Already have an account? Log in" on the page both ads land on is a short text line with no tap area

Size S. One class change and its proof.

## Problem (verified in source)
app/auth/page.tsx:1041-1051: the mode-switch button under the signup form is a bare text button with neither `tap` nor `tap-tall` (app/globals.css .tap :596, .tap-tall :628, the classes every other small control got in w32/w35/w37). Its box is the line height, well under 44 px, and it sits directly under the submit button. Both live ads land on /auth?mode=signup; a returning student who taps it on a phone misses or hits the neighbour.

## Fix
Add `relative tap-tall` (or `tap` if that is what the sibling small links on this page use; match them) to that button, and to its twin in login mode ("No account? Sign up") if it is a separate element with the same gap. The visible layout must not move: the classes extend the hit area with a pseudo-element only. Make sure the enlarged area does not overlap the submit button or the Google button (if it would, shrink the extension on that side rather than move anything).

## Owned files
app/auth/page.tsx. Tests: extend tests/tap-target.test.ts only if it has a per-page list this button belongs in; otherwise add tests/auth-login-tap.test.ts (new).

## Before / after (harness: next start, signed out, installed Chrome 390x844 and 320x568, en and ko, both modes)
document.elementFromPoint 12 px above and 12 px below the text's vertical centre: before, not the button; after, the button, with an effective height >= 44. The centre of the submit button still returns the submit button. Screenshots before/after pixel-identical. First-paint checks unchanged: STYDRA_GATE=1 npx tsx --test tests/auth-first-paint.test.ts after the build.

## Tests that must fail on main
A source-tied check that the mode-switch button(s) carry the tap class. Mutant: remove it -> red.
Run tests/tap-target.test.ts, tests/auth-*.test.ts.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
