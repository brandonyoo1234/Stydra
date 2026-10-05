# solve-wall-answer — a spent month with last visit's answer on screen still shows a live photo picker

## Problem (auditor ran the function; code verified)
- lib/solve-wall.ts:57 `const atArrival = screen.arrival !== null && !screen.photo && !screen.answer;`
  solveWall({refused:null, arrival:"free", photo:false, answer:true}) -> null.
- app/solve/page.tsx ~:249-262 restores the last answer from localStorage on every arrival (lib/solve-store.ts keeps it
  7 days); :602 draws the drop zone and camera button whenever `!image && !wall?.replacesPicker`.
- A successful solve always stores its answer, so after the 5th free solve nearly every return within a week has
  answer=true: picker live, the student photographs a problem, the phone uploads it, the route answers 403, and only
  then does the wall appear. A new photo also wipes the stored answer (~:394-396).
- The exemption is deliberate and pinned (tests/solve-wall-on-arrival.test.ts:57-62; comment at lib/solve-wall.ts:45-50),
  but it defeats what w38's wall-on-arrival was for (lib/solve-wall.ts:4-10). Session 48 (d)4 lists it as a hole.

## Who / cost
Free accounts at 5/5 solves (and Pro at 40) returning within 7 days: a wasted upload, a refusal, a lost answer, and the
Pro offer only afterwards. One of four upgrade walls. Small numbers; no funnel claim.

## Fix
- lib/solve-wall.ts: `atArrival = arrival !== null && !photo` (drop `!answer`), so the wall box replaces the picker
  while the restored answer panel stays drawn beneath it untouched. Rewrite the comment.
- app/solve/page.tsx: make sure the wall block (~:715) renders with a restored answer and no image (it must sit
  outside any `image && !hint` block), the answer panel (~:732-) still renders with a wall, arrival focus stays where
  it is today (the answer keeps it), "Try another problem" (reset) leaves the wall up, and the stored answer is NOT
  cleared by the wall. `upgrade_shown` for this wall is counted once per arrival, not once per render.
- Check the tutor wall in app/ai-tutor-chrome.tsx for the same exemption; fix only if it is the same one-line shape,
  otherwise report it.

## Owned files
lib/solve-wall.ts, app/solve/page.tsx, tests/solve-wall-on-arrival.test.ts, app/ai-tutor-chrome.tsx (only if needed)

## Before / after (harness)
Faked Supabase: profile plan=free, api_usage solve count 5/5; a stored solve seeded in localStorage under the scoped
key. Before: `#solve-photo` and the camera button are in the DOM above the answer, no wall. After: neither is in the
DOM, the amber wall and its Pro link (and the yearly alternative where the wall already offers it) are, and the
stored hint/answer is still on screen; 390x844 and 320x568, en and si: nothing overflows. With 4/5: picker as on main.
Pro at 40/40: the Max wall. No request to any /api route in the harness.

## Tests that must fail on main
tests/solve-wall-on-arrival.test.ts :57-62 rewritten: answer:true -> {kind:"free", replacesPicker:true}; a source pin
that the answer panel is drawn regardless of the wall. Mutant: restore `&& !screen.answer` -> red.

## Do not change
The wall's sentences (w40/w41 "40 solves" wording in all ten), the route, quotas, solve-store's 7 days.

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
