# upload-text-mixed — a .txt/.md beside a PDF gets a sentence about photos; "Not read" still omits .txt/.md

## Problem (verified on main c0345c2)
- lib/picked-files.ts:100 returns reason "mixed" for any .txt/.md picked with a document or photo.
  app/upload/page.tsx:1383 then shows `uploads.mixedTypes` = en.ts:2001 "Upload one document, or
  photos — not both at once." — about photos the student never picked.
- `uploads.ignoredKind` (en.ts:2003 and all nine others) still says "This screen takes a PDF, .pptx,
  .docx or a photo.", while d61ced2 (w42 upload-text-formats) made dropFile/browseHint/unsupported
  (en.ts:1993-2006) name .txt/.md. Session 52 (d)5 lists it as the ten-locale follow-up.
- Who: students dragging a notes folder (PDF + notes.md) onto /upload, at the step that makes the
  first pack. They get a wrong reason and must guess the text file goes alone.

## Fix
- lib/picked-files.ts: add a refusal reason for text-with-file (e.g. "textWithFile") at :100, keeping
  the docs+photos "mixed" check first. Update the `Refusal` type.
- app/upload/page.tsx ~1382: map it to a new key `uploads.textAlone`, e.g. "A .txt or .md file is
  read on its own — add it separately from the document or photos." in all ten dictionaries.
- Reword `uploads.ignoredKind` in all ten to name .txt/.md (keep `{names}`).
- Follow w42's register for each locale (see d61ced2's wording); si keeps its own "or" if possible.

## Owned files
lib/picked-files.ts, app/upload/page.tsx, tests/picked-files-are-all-accounted-for.test.ts,
the ten dictionaries (shared-exempt).

## Reproduce before / measure after
- Node: sortPicked([notes.md, deck.pdf]) -> today "mixed"; after "textWithFile". [deck.pdf, a.png]
  still "mixed"; [notes.md, x.rtf] still unsupported/ignored as today (check textNotesIn first).
- Browser (fake-Supabase build, kill switch): drop notes.txt + lecture.pdf on /upload -> the new
  sentence; drop lecture.pdf + data.xlsx -> "Not read" line naming .txt/.md. en and si at 320 px: no
  horizontal overflow, at most one extra line.

## Tests that must fail on main
- The new sortPicked case; a pin that the page maps the new reason to `uploads.textAlone`; an
  assertion that every locale's ignoredKind mentions ".txt" and ".md".
- tests/i18n.test.ts parity/placeholders cover the new key.

## Do not change
- The totality property of sortPicked (chosen + ignored == picked on ok); textNotesIn; the rest of
  /upload (w42's phone header). Heavy steps only under flock heavy.lock; the four AGENTS.md checks.
