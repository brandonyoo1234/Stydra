# scanned-pdf-outage — a scanned PDF uploaded during an AI outage is told the file is the problem

## Problem (verified on main)
app/api/extract-pdf/route.ts:126-148: when the vision fallback for a PDF with no
selectable text throws (`transcribeScannedPdf`, lib/vision-extract.ts), which is
what an out-of-credit 400, a 5xx, a 529 or a transport failure does, the route
answers 502 `pdf_unreadable`: "This PDF has no selectable text and we couldn't
read it as images. Please try again, or paste the text directly." The sibling
app/api/extract-image/route.ts:112-121 answers `ai_unavailable` for the same
upstream failure. Production's credit is out today, so this is the live answer.

## Who and cost
Students with scanned slides or handwritten-note PDFs (common on phones) are
told during an outage that their file cannot be read and to retype it. Some
conclude the product cannot take their material at all.

## Fix
In that catch, tell a provider/transport failure apart from a read that
genuinely produced nothing:
- If the thrown error is an upstream failure (provider non-2xx, timeout,
  network, client hang-up; use whatever lib/vision-extract.ts and lib/ai-error.ts
  already expose to classify it, and add a small exported predicate in the route's
  own imports only if one exists there; do not invent a new error class in a file
  you do not own), answer with the route family's existing upstream response:
  `ai_busy` for an overloaded/529-shaped failure where lib/ai-error.ts already
  distinguishes it, else `ai_unavailable`, 502/503 as that helper gives.
- Keep `pdf_unreadable` for a call that succeeded and came back with nothing
  usable, and for the `materialChars(vision.text) < 40` branch below.
- The refund/void decision (`visionBilled(err)` -> void or refund) is unchanged
  and runs before either answer.
- No provider text in the body, ever (tests/ai-error.test.ts family holds that).

## Owned files
- app/api/extract-pdf/route.ts
- tests/extract-pdf-outage.test.ts (new)

## Must not change
- lib/vision-extract.ts, lib/ai-error.ts, lib/ai-billed.ts, lib/rate-limit.ts,
  app/api/extract-image/route.ts, lib/api-response.ts (both codes are already in
  CODE_KEYS; no new code, no dictionary key).
- The locked/empty/fake-PDF answers w54 added, the size caps, the metering order.
If classifying needs an edit to lib/vision-extract.ts, stop and say so in your
report rather than editing it.

## Tests that must fail on main (stubbed provider fetch and stub PostgREST; no live call)
- A text-less PDF fixture (reuse the one the existing extract-pdf tests build)
  with the provider answering 400 "Your credit balance is too low": main answers
  `pdf_unreadable`; after, `ai_unavailable`, body carries no "credit" and no
  provider sentence, and the caller's extract row is refunded (one DELETE).
- Provider 529: an AI-side code, not pdf_unreadable. Fetch rejecting (network):
  `ai_unavailable`, row voided or refunded exactly as `visionBilled` says.
- Provider 200 with empty text: still `pdf_unreadable`.
Mutation: revert the branch; the first assertion fails. shasum backup, restore.

## Reproduce before / measure after
Unit level only; do not walk /upload against a server that could reach a model.
Run: tsc, `npx tsx --test tests/extract-pdf-outage.test.ts tests/ai-error.test.ts` plus any tests/*extract* and tests/*pdf* files and tests/i18n.test.ts, eslint.
