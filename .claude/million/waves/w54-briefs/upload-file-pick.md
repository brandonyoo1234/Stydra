# upload-file-pick — a legacy-encoded .txt is read as text, a refused file says what to do, and a small file is not "0.0 MB"

Three small faults at the moment a student picks a file on /upload; one item because all three meet in app/upload/page.tsx. Auditor fixtures and walks: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w54up/ (fx/, shots/, walk-*.jsonl).

## Problems (verified)
1. app/upload/page.tsx:1474 `read = (await notesFile.slice(0, NOTES_FILE_READ_BYTES).text())` — Blob.text() is UTF-8 only. An EUC-KR/CP949 file (Korean Notepad ANSI, HWP "save as text"), Shift-JIS, GBK or windows-1252 fills the notes box with U+FFFD (fx/euckr.txt: 456 chars, 312 U+FFFD), no alert, Generate enabled — one press spends a free pack and a model call on garbage.
2. :1505 `t("uploads.unsupported", { formats })` (en.ts:2079) is the only line for every unrecognised type: .hwp (the default document format in Korean schools), HEIC (what an iPhone hands over via Files/AirDrop), old .ppt/.doc, .xlsx/.pages/.key all get "Unsupported file" with no way forward.
3. :3024 and :3030 print `formatMb(locale, size)` (lib/upload-limits.ts ~:145, one decimal MB): a 25 KB one-page PDF, a 610-byte .docx and a 28 KB photo all read "0.0 MB" under the file name, which looks like an empty pick.

## Fix
1. New pure lib/notes-file-decode.ts: `decodeNotesBytes(bytes: Uint8Array, locale): { ok: true, text } | { ok: false }`. Honour a BOM (UTF-8, UTF-16LE/BE). Else try `new TextDecoder("utf-8", { fatal: true })` — but the slice at NOTES_FILE_READ_BYTES can cut a multi-byte character, so a truncated tail must not count as invalid (retry with up to 3 trailing bytes dropped, or decode with `stream: true`). On failure decode with a short candidate list ordered by the reader's locale (ko: euc-kr first; ja: shift_jis; zh: gbk; others: windows-1252; then the rest) and keep the one with the fewest U+FFFD; note windows-1252 never fails, so prefer a CJK candidate that decodes with zero replacements over it. If the best is still > 5% U+FFFD (or the bytes hold NULs like a binary), return `{ ok: false }` and the page shows its existing unreadable-file line instead of filling the box. Call it at :1474 with `.arrayBuffer()`; keep the existing BOM strip and everything after it.
2. New pure lib/unsupported-file-hint.ts: `unsupportedHintKey(fileName): "uploads.unsupportedHwp" | "uploads.unsupportedHeic" | "uploads.unsupportedOldOffice" | "uploads.unsupportedExportPdf" | null` — hwp/hwpx; heic/heif; ppt/doc; xls/xlsx/csv/pages/key/numbers/odt/odp. Use it at the :1505 refusal site (fall back to the generic line), and in the amber "Not read: <name>" notice only if that is one call. Four new keys directly after `unsupported:` in the `uploads` block of all ten dictionaries. en: "Hangul (.hwp) files can't be read here. In Hangul, choose File > Save as PDF and upload the PDF." · "HEIC photos can't be read here. Take a screenshot of it, or export it as JPG, and upload that." · "Older .ppt and .doc files can't be read here. Save it as .pptx, .docx or PDF and upload that." · "This kind of file can't be read here. Export it as a PDF and upload the PDF." Translate plainly into each locale using that file's existing words for file/upload/photo (ko: 한글 … PDF로 저장하기). No placeholders.
3. `formatFileSize(locale, bytes)` beside formatMb in lib/upload-limits.ts: under 1024 bytes "<1 KB"; under 0.1 MB whole "25 KB"; else exactly formatMb's output. Use it only at the two label sites (:3024, :3030). Limits and refusal messages stay on formatMb. "KB" is not translated.

## Owned files
app/upload/page.tsx · lib/notes-file-decode.ts (new) · lib/unsupported-file-hint.ts (new) · lib/upload-limits.ts · lib/picked-files.ts (only if the read needs it) · tests/notes-file-decode.test.ts, tests/unsupported-file-hint.test.ts, tests/file-size-label.test.ts (new) · tests/upload-text-formats.test.ts (pins of the `.text()` line, if any) · ten dictionaries (the four keys only).

## Tests that must fail on main
- decode: hard-coded byte arrays of a Korean sentence in EUC-KR, a Japanese one in Shift-JIS, a Chinese one in GBK, "café résumé" in windows-1252, UTF-16LE with BOM, plain UTF-8, and UTF-8 cut mid-character at the end → each decodes to the original (the cut one minus its last character) with zero U+FFFD; 2 KB of random bytes with NULs → `{ ok: false }`.
- hint: "report.hwp", "IMG_1.HEIC", "deck.ppt", "sheet.xlsx", "x.bin", "notes" → the four keys / null; every key resolves in all ten locales (tests/i18n parity covers it).
- size: 610 → "<1 KB"; 25_600 → "25 KB"; 4_400_000 → what formatMb prints; de keeps its comma decimal.
- Source pin: the page no longer calls `.text()` on the notes slice. Mutants: skip the truncated-tail tolerance → red; always pick windows-1252 → red.

## Reproduce before / measure after (harness; ko 320x568 and en 390x844)
Pick fx/euckr.txt, sjis.txt, latin1.txt → before: U+FFFD in #upload-notes; after: readable text, 0 U+FFFD. Pick fx/report.hwp, photo.heic → the specific line in a [role=alert], inside the viewport (scrollWidth == viewport) in ko and si at 320. Pick fx/one.pdf → no "0.0 MB".

## Do not change
The waitForOtherTab/unsaved-pack code, the YouTube tab, the notes minimum-characters rule, the Generate path, PDF routes (pdf-locked owns them), lib/api-response.ts.

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
