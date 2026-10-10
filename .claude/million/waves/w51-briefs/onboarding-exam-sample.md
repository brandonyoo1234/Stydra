# onboarding-exam-sample — the exam date typed on onboarding survives the ready-made-pack door

## Problem (verified on main)
app/onboarding/page.tsx:406 and :514 call `if (examInput) saveExamIntent(userId, examInput)`
for the topic door and the notes door; :586 renders `<DemoPackOffer userId={userId} />` with no
way to pass the date. components/DemoPackOffer.tsx:40-90 inserts the sample and routes to
/pack/<id>?study=1&sample=1 without touching it. lib/exam-intent.ts says the intent lands on the
first pack the account saves; app/upload/page.tsx (~:2281) is the only reader. Auditor at
360x740: date set, sample door pressed -> no stydra-exam-intent key, zero exam_dates writes, and
the pack page asks "Set exam date" again. Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51/onb/shots/onb4-*.png.

## Who / cost
Every new student who answers the only question onboarding asks and takes the no-notes door
(the component's own comment: half of all accounts arrive through this button). No countdown,
no study plan, no exam reminder on the real pack they build later.

## Fix
Give DemoPackOffer an optional `onOpen?: () => void`, called at the start of runOpenDemoPack
(after the !userId return, inside a try so a throwing callback cannot block the open). In
onboarding pass one that does `if (examInput) saveExamIntent(userId, examInput)`. Do NOT write
the date onto the sample pack. The two /upload callers (app/upload/page.tsx:2437, :2593) pass
nothing and are unchanged. Check the /upload reader does not consume the intent when the pack
being saved/opened is the sample (insertDemoPack from /upload's sample-notes press): if it
does, say so in your report rather than editing app/upload/page.tsx (not yours).

## Owned files
components/DemoPackOffer.tsx, app/onboarding/page.tsx, tests/exam-intent.test.ts

## Reproduce before / measure after
Harness (signed-in-only screen: fake PostgREST branching on the query string, full CORS +
OPTIONS, all outbound writes killed). Before: date on step 2 + sample door -> no
stydra-exam-intent::<uid> key. After: key present with that date; leaving the date empty
stores nothing; a failed sample insert still leaves the key (harmless) and shows the failure.

## Tests that must fail on main
tests/exam-intent.test.ts: source pins that DemoPackOffer accepts and calls onOpen before the
insert, and that onboarding's DemoPackOffer passes a callback that calls saveExamIntent.
Mutation: remove the call -> red.

## Do not change
insertDemoPack / lib/open-demo-pack.ts and lib/demo-packs/* (owned by sample-title-es-fr),
app/upload/page.tsx, the route the sample opens on.

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
