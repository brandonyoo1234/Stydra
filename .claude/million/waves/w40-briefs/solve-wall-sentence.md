# solve-wall-sentence — the /solve free wall reads "Upgrade to Pro for 40 a month" like a $40 price

Size S. Stage: upgrade wall on /solve (drawn on arrival for every free account at 5/5 since w38).

## Problem (verified)
- lib/i18n/dictionaries/en.ts:987-988 errors.quotaSolveFree: "You've used all {quota} free problem solves this month. Upgrade to Pro for {pro} a month — ..."
  with {pro} = PLAN_SOLVE_QUOTA.pro = 40. lib/rate-limit.ts:933 sends the same English with vars {pro: 40}.
- On screen it sits above UpgradePrompt's "Upgrade to Pro — $13.99 first month" and the $19.99/month trust line: "for 40 a month" is how English
  writes a price, so it reads as a third, higher price (above Max's $39.99).
- si.ts:713 "මසකට {pro}ක් සඳහා Pro වෙත..." ('for {pro} per month') has the same construction. hi.ts:704 "हर महीने {pro} पाएँ" has no noun
  either — have a careful look and fix if it can read as money. de/es/fr/pt/ja/ko/zh carry a noun or counter and read fine; leave them.

## Fix
- en: "You've used all {quota} free problem solves this month. Pro gives you {pro} solves a month — your packs and progress stay exactly as they are."
  (or "Upgrade to Pro for {pro} solves a month — ..."). si (and hi if needed): put the noun (විසඳුම් / हल) next to {pro}.
- lib/rate-limit.ts enforceSolveQuota: the English `error` sentence matches the new en wording. Keep `vars: { pro }` and the code.
- Keep `{pro}` in every locale (tests/plan-quota.test.ts:408 guard).

## Owned files
lib/rate-limit.ts, tests/plan-quota.test.ts, en.ts / si.ts / hi.ts (shared dictionaries).

## Tests (must fail on main)
In tests/plan-quota.test.ts: tEn/translate("errors.quotaSolveFree", {quota:5, pro:40}) contains "40 solves" (en) and matches no
/for 40 a month/; for si, the rendered sentence has the solve noun adjacent to 40; the route's English sentence equals the en dictionary's
rendered sentence (or at least contains "40 solves").

## Verify
`npx tsx --test tests/plan-quota.test.ts tests/solve-wall-on-arrival.test.ts tests/api-response.test.ts tests/i18n.test.ts` green;
optionally a local build with a fake Supabase (free profile, 5 solve rows) shows the new sentence above the button on /solve.
Mutant: revert en.ts's sentence -> the new test fails.

## Do not change
Quota numbers, codes, the other quota sentences, components/UpgradePrompt. Four AGENTS.md checks; heavy steps behind the flock.
