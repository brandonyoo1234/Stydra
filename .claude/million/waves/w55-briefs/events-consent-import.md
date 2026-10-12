# events-consent-import

## Problem (verified on main 037d7473)
app/api/events/route.ts:323-337 defines a private `function requestConsent(request)` whose body is
the same as lib/request-consent.ts:25-40. The lib's comment says the route "carries a private copy
of this function that predates the file". /api/try already imports the lib. The route's gate is at
:369 (`if (requestConsent(request) !== "granted") return NOTED();`).
tests/try-refusal-consent.test.ts (~:366-371) holds the two together by source comparison and
already accepts the import shape. Session 64 (d) 5 asks for exactly this.

## Who and cost
No student sees it. The cost is drift: the next consent change (a region, a GPC nuance) made in one
copy leaves /api/events storing rows for visitors /api/try refuses, or the reverse: a GDPR exposure
on the one table the funnel is read from, and a silent hole in the counts.

## Fix
- app/api/events/route.ts: delete the private function and its doc block; add
  `import { requestConsent } from "@/lib/request-consent";`. From the route's lib/funnel import
  (lines 3-10) drop CONSENT_COOKIE, consentFrom, consentRequiredIn, REGION_CONSENT_REQUIRED ONLY if
  nothing else in the route uses them (grep each; ESLint's baseline is silence, an unused import
  fails the gate, and a removed-but-used one fails tsc).
- lib/request-consent.ts: update the comment that says the route carries a private copy.
- tests/try-refusal-consent.test.ts: reduce the word-for-word branch to the import assertion; keep
  the 84-combination agreement between /api/try and /api/events.

## Owned files
app/api/events/route.ts, lib/request-consent.ts, tests/try-refusal-consent.test.ts.

## Tests
There is no behaviour change, so nothing behavioural fails on main. Add one assertion that DOES fail
on main: the events route source contains no `function requestConsent` and imports it from
"@/lib/request-consent". Mutant (shasum backup, restore): re-add a local function with a different
rule -> that assertion red.

## Measure
`grep -c 'function requestConsent' app/api/events/route.ts` -> 0. npx tsc --noEmit 0;
`npx eslint app lib tests` prints nothing; `npx tsx --test tests/try-refusal-consent.test.ts` and
every tests/*events*.test.ts and tests/*consent*.test.ts 0 fail. If any test reads the route's
source for the removed names (grep tests for `consentRequiredIn` near "events/route"), list it in
the handoff rather than weakening it.

## Do not change
The consent rule itself, lib/funnel.ts, app/api/try, the 204-for-everything contract (NOTED), the
events fallback shipped in w54.
