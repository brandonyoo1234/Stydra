# pdf-locked — a password-protected, damaged or empty PDF is named as such, and never sent to the vision model

## Problem (verified)
- app/api/extract-pdf/route.ts:69-75: `try { extractText(...) } catch { text = "" }` swallows unpdf's PasswordException and InvalidPDFException. The file then falls into the scanned-PDF branch: `enforceRateLimit(req, user.id, "extract")` (:99) spends a slot and `transcribeScannedPdf` (:105, a paid vision call) runs on a file that cannot be read, ending in `pdf_unreadable` 502: "This PDF has no selectable text and we couldn't read it as images. Please try again…". Trying again can never work. Auditor reproduced with fx/locked.pdf, fx/renamed-zip.pdf and fx/empty.pdf (0 bytes) through the local route; fixtures and generator at /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w54up/fx and /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w54up/src/mk.py.
- lib/pdf-in-browser.ts:78-84 (PDFs too big for the wire, read on the device): any throw, a password included, is reported as `file_too_large`. The same catch also covers a failed download of the unpdf chunk, which must keep its current answer.

## Who / cost
Locked PDFs are routine for publisher textbooks and LMS exports. The student is told to try again or that the file is too large, with no hint that printing to a new PDF fixes it; each attempt also costs us a vision call and them a rate-limit slot.

## Fix
- Route: in the catch, keep the error and classify by `err?.name` (confirm the real names by running unpdf's extractText on the fixtures in a test — PasswordException / InvalidPDFException / possibly FormatError): password → 400 `{ error, code: "pdf_locked" }`; invalid, or `file.size === 0` (check before reading the buffer) → 400 `{ error, code: "pdf_invalid" }`. Both return BEFORE enforceRateLimit and the vision fallback, so nothing is metered and nothing needs refunding. Any other throw keeps today's path (vision may still read a file with a broken text layer).
- lib/pdf-in-browser.ts: put the dynamic `import("unpdf")` failure and the extractText failure in distinguishable branches; password → `pdf_locked`, invalid → `pdf_invalid` (status 400, vars {}), chunk failure and everything else → today's `file_too_large` answer.
- lib/api-response.ts CODE_KEYS: `pdf_locked: "errors.pdfLocked"`, `pdf_invalid: "errors.pdfInvalid"` beside pdf_unreadable (:166); tests/i18n.test.ts SENT_VARS: both with `[]` (:398).
- Ten dictionaries, two keys directly after `pdfUnreadable` in the `errors` block. en: pdfLocked "This PDF is password-protected. Open it, print or export it to a new PDF without the password, and upload that." · pdfInvalid "This file isn't a readable PDF. It may be empty or damaged. Download or export it again, then upload it." No em dashes, no placeholders; use each locale's existing words for PDF/upload.
- Check /upload shows a coded 400 from this route through `apiErrorMessage` like the other pdf_* codes (it should, with no page change). If it needs a page change, stop and report: app/upload/page.tsx belongs to upload-file-pick.

## Owned files
app/api/extract-pdf/route.ts · lib/pdf-in-browser.ts · lib/api-response.ts · tests/extract-pdf-locked.test.ts (new) · tests/big-pdf-read-in-browser.test.ts (pins that move) · tests/i18n.test.ts (the two SENT_VARS rows only) · ten dictionaries (the two keys only).

## Tests that must fail on main
tests/extract-pdf-locked.test.ts, driving the real POST handler with auth, the rate limiter and `transcribeScannedPdf` stubbed the way the existing extract tests do (grep tests for "extract-pdf"): a minimal /Encrypt PDF built in the test, a zip header named .pdf, and a 0-byte file → 400 with pdf_locked / pdf_invalid / pdf_invalid; the vision stub is never called and no rate-limit row is written (main: all three reach the fallback). A real scanned-style PDF (valid, no text layer) still reaches the vision stub. `readPdfInBrowser` on the locked bytes → code pdf_locked; with the unpdf import failing → still file_too_large. Mutants: classify after enforceRateLimit → red; treat every throw as invalid → the scanned case red.

## Measure after
Test output; optional harness walk on a local build (fake Supabase, kill switch, model key blank): pick fx/locked.pdf in en 390 and ko 320 → the locked sentence in the alert, scrollWidth == viewport.

## Do not change
The vision billing/refund logic (billed/void/refund) for files that do reach it; MAX_* caps; extract-image; app/upload/page.tsx.

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
