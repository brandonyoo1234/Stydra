# got-it-grows — "Got it" keeps growing past 7 days (14, then 21)

## Problem (verified)
lib/spaced-repetition.ts:70-73: `medium` is 1, 3, then 7 days for every rung >= 2; `easy` is 3, 7, 14, 30. `medium` is the middle button, "Got it" — the default success. Through the real gradeCard, a card reviewed on the day it falls due and always rated Got it for 120 days gets 19 reviews at 1,3,7,7,7,…; Easy x4 then one Got it goes 3,7,14,30,7. tests/spaced-repetition.test.ts:148 pins `[1, 3, 7, 7]`, so the plateau is currently asserted.

## Who / cost
Every steady student who presses the default button: steady-state load is library/7 reviews a day forever (300 known cards ≈ 43 a day), all of it on cards recalled many times. The most loyal users get the most busywork, and nothing they own is ever more than a week out, which is what makes a returner's pile the whole library.

## Fix
In getNextReviewDate's medium branch only: rung 0 → 1, rung 1 → 3, rung 2 → 7, rung 3 → 14, rung >= 4 → 21. Stays under Easy's 30, so Easy is never earlier than Got it at any rung. clampToExam, the early-review hold in gradeCard, Forgot (tomorrow) and Easy are untouched. Update the comment to say why the ladder keeps climbing. This does not remove the Easy→Got-it step down (30 → 21 instead of 30 → 7); removing it needs the previous interval and is not proposed.

## Owned files
lib/spaced-repetition.ts · tests/spaced-repetition.test.ts. Other test files that pin a medium interval at rung >= 3 may be corrected (grep tests for `"medium"` with review counts >= 3, and for next-review / finish / reminder fixtures that assume 7 days); change only the pinned number and say which files in your report. If any PRODUCT file states "7 days" or "a week" for Got it (grep lib/i18n/dictionaries/en.ts, components/ReviewSession.tsx, lib/next-review*), stop and report instead of editing — that file is not yours.

## Tests that must fail on main
- `replay(["medium","medium","medium","medium","medium","medium"])` deep-equals [1, 3, 7, 14, 21, 21].
- 120-day simulation through gradeCard, each review on its due day, always Got it: intervals 1,3,7,14,21,21,21,21 (8 reviews; main: 19).
- Easy x4 then Got it → 21 days (main: 7).
- Property sweep (rungs 0..12 × three eases × exam none / 3 / 10 / 40 days out × TZ=Asia/Seoul, America/Los_Angeles, America/Santiago via separate runs): Easy >= Got it >= Forgot in days, never today or the past, never beyond a set exam. 0 violations.
- tests/spaced-repetition.test.ts:290 (rung 2, stays 7) must stay green untouched.
- Mutant: restore `else daysUntilReview = 7` → red.

## Measure after
Test output only: the simulation counts before/after. No harness walk needed; the rating buttons show whatever the function returns.

## Do not change
Not the queue (lib/review-queue.ts belongs to another item), not NEW_CARDS_PER_SESSION, no cap on due cards, no stored-row migration: existing rows keep their dates and climb from their current rung at the next rating. Flag in your report that this is a scheduler change the owner should see in SESSIONS.md.

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
