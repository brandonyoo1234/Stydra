# scanned-pdf-status — a scan the provider refuses for the file itself is told to paste, not to retry (S)

## Problem (read on main; Session 66 (c) lists it as a w56 regression)
lib/vision-extract.ts:108-112 throws `new VisionError(msg, mayHaveBilled(res))` for every non-2xx; the
class (:53-60) carries only `billed`, no status. app/api/extract-pdf/route.ts:57-59 `answeredUnusable()` is
true only for a billed 2xx with an unreadable body (message prefix "unreadable "), so the catch at
:155-182 answers every provider 4xx/5xx with 502 `ai_unavailable` "We couldn't read that PDF just now. Try
again in a moment." That includes a 413 request_too_large and a 400 for a PDF over the provider's page
limit. The route pre-checks bytes only (MAX_PDF_BYTES, `scannable`), not pages, so a long low-resolution
scan under the cap reaches the model and is refused every time.

## Who and cost
A student whose lecture is a 100+ page scan retries a request that cannot succeed (each try refunded, so
nothing stops the loop) and never gets the one instruction that works. Scans are common for the exam-cram
audience; this is the first pack for them.

## Fix
- lib/vision-extract.ts: `readonly status?: number` on VisionError; pass `res.status` at the non-2xx throw.
  The 2xx-unreadable throw keeps its "unreadable " prefix and no status, so tests/vision-void.test.ts and
  other callers are unchanged. Constructor stays backward compatible (third optional argument).
- app/api/extract-pdf/route.ts catch: fork on status first.
  - 413, or 400 whose provider message does not mention credit/billing → the existing `pdf_unreadable`
    body ("…couldn't read it as images. Please try again, or paste the text directly."), refund/void
    exactly as today. Prefer status 400 or 413 over 502 if the client treats them the same; check how
    /upload reads `pdf_unreadable` before choosing, and keep 502 if anything keys on it.
  - 529 / overloaded → `ai_busy` 503 (in CODE_KEYS, lib/api-response.ts:114).
  - a timeout → `ai_timeout` (CODE_KEYS :130) only if the thrown error can be told apart reliably;
    otherwise leave it `ai_unavailable`.
  - a credit 400, 401, 403, other 5xx, a refused connection → `ai_unavailable` as now.
  Nothing the provider wrote goes into any response body. The credit test reads the message server-side
  only.

## Owned files
lib/vision-extract.ts · app/api/extract-pdf/route.ts · tests/extract-pdf-outage.test.ts

## Reproduce before / measure after (provider stubbed in the test; no live call)
Tests that must fail on main (add to tests/extract-pdf-outage.test.ts):
- 413 → `pdf_unreadable`, usage row refunded (main: `ai_unavailable`).
- 400 "A maximum of 100 PDF pages may be provided" → `pdf_unreadable` (main: `ai_unavailable`).
- 529 → `ai_busy` 503 (main: `ai_unavailable`).
Must still hold: 400 "Your credit balance is too low" → `ai_unavailable`; 500 and a refused connection →
`ai_unavailable`; no body contains provider text (the leak suite).
Then one curl of a blank scanned PDF at the local route with the provider unreachable: still 502
`ai_unavailable`, row voided/refunded as Session 66 (a) saw.
Mutant: delete the status fork → the three new cases go red.
Run: npx tsx --test tests/extract-pdf-outage.test.ts tests/vision-void.test.ts
tests/vision-truncated.test.ts tests/extract-pdf-locked.test.ts; tsc; eslint silent.

## Do not change
visionBilled / mayHaveBilled and which failures are voided vs refunded; MAX_PDF_BYTES; the text-layer
path; lib/pdf-refusal.ts; app/api/extract-image; dictionaries (both sentences and codes exist);
lib/api-response.ts (no new code). lib/rate-limit.ts belongs to `day-budget-prices`.
