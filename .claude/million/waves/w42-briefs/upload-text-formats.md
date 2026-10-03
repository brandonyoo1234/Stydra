# upload-text-formats: /upload's drop zone, browse hint and unsupported-file error name .txt and .md

## Problem (verified in code)
w40 made .txt/.md readable: lib/upload-file-kind.ts:58 TEXT_EXTS = ["txt","md","markdown"], :83
UPLOAD_ACCEPT includes them, and app/upload/page.tsx reads them into the notes box. But the copy
was never updated (w40 review non-blocking note, SESSIONS.md Session 50 (d)4):
- lib/i18n/dictionaries/en.ts:1988 uploads.dropFile "Drop a PDF, slides or photos here"
- :1989 uploads.browseHint "PDF, PowerPoint, Word, or photos of your notes — handwriting works"
- :2001 uploads.unsupported "Unsupported file. Upload a PDF, .pptx, .docx, or a photo ({formats})."
Rendered at app/upload/page.tsx:2727-2728 and :1371.

## Who / cost
Students whose notes are text exports (Obsidian/Notion Markdown, .txt) never learn they can drop
the file, and after a wrong pick the error lists formats that leave theirs out. Small, plainly right.

## Fix
Copy only. Mention text notes in all three strings in all ten dictionaries (en es fr pt de hi si
ko ja zh), keeping `{formats}` in unsupported and every other placeholder. Keep dropFile short
(it is a one-line heading in the drop zone at 320 px). Suggested en: dropFile "Drop a PDF, slides,
photos or a text file here"; browseHint "PDF, PowerPoint, Word, .txt/.md, or photos of your notes —
handwriting works"; unsupported "Unsupported file. Upload a PDF, .pptx, .docx, .txt, .md, or a
photo ({formats})." Translate naturally; file extensions stay Latin.

## Owned files
The ten dictionaries' three uploads.* strings only; new tests/upload-text-formats.test.ts.
Do NOT edit app/upload/page.tsx (the upload-phone-header item owns it) or any upload.heading /
headingSub / tab / photoHint / topicHint string (that item may measure them).

## Reproduce / measure
npm test (i18n parity + placeholder checks). Optional harness (fake Supabase, kill switch, under
flock): /upload, Photo/file tab, en and si at 320x568: the drop zone's text includes ".txt" or the
locale's text-file word, and the zone's height grows by at most one line versus main.

## Tests that must fail on main
For every locale, uploads.browseHint and uploads.unsupported mention "txt" and "md" (or the test
derives the list from TEXT_EXTS minus "markdown"); dropFile mentions text in a locale-aware way or
is left to the review. Mutation: revert en -> test fails.

## Must not change
Any other dictionary key, lib/upload-file-kind.ts, imageFormats().
