/**
 * A refused file whose name says what it is gets the way out, not a list.
 *
 * A .hwp — the default document in a Korean school — a HEIC off an iPhone, an
 * old .ppt and a spreadsheet were all answered with the one "Unsupported file"
 * sentence and the formats that would have worked. Each has a known way to
 * become one of those formats, and the refusal now says it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { unsupportedHintFor, unsupportedHintKey } from "../lib/unsupported-file-hint";
import { LOCALES } from "../lib/i18n/config";
import { isDictionaryLoaded, loadDictionary, translate } from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const KEYS = ["unsupportedHwp", "unsupportedHeic", "unsupportedOldOffice", "unsupportedExportPdf"] as const;

test("the hint is chosen by what the file's name says it is", () => {
  const want: [string, string | null][] = [
    ["report.hwp", "uploads.unsupportedHwp"],
    ["report.hwpx", "uploads.unsupportedHwp"],
    ["IMG_1.HEIC", "uploads.unsupportedHeic"],
    ["IMG_2.heif", "uploads.unsupportedHeic"],
    ["deck.ppt", "uploads.unsupportedOldOffice"],
    ["essay.DOC", "uploads.unsupportedOldOffice"],
    ["sheet.xlsx", "uploads.unsupportedExportPdf"],
    ["sheet.xls", "uploads.unsupportedExportPdf"],
    ["marks.csv", "uploads.unsupportedExportPdf"],
    ["notes.pages", "uploads.unsupportedExportPdf"],
    ["talk.key", "uploads.unsupportedExportPdf"],
    ["budget.numbers", "uploads.unsupportedExportPdf"],
    ["essay.odt", "uploads.unsupportedExportPdf"],
    ["talk.odp", "uploads.unsupportedExportPdf"],
    // The last extension is the one that counts.
    ["lecture.pdf.hwp", "uploads.unsupportedHwp"],
    // Nothing particular to say: the general line stands.
    ["x.bin", null],
    ["notes", null],
    ["hwp", null],
    ["archive.zip", null],
    ["report.hwp.zip", null],
    ["", null],
    // Not answered off Object.prototype.
    ["x.constructor", null],
    ["x.toString", null],
  ];
  for (const [name, key] of want) assert.equal(unsupportedHintKey(name), key, name);
});

test("a selection is answered with the first file that has a way forward", () => {
  assert.equal(unsupportedHintFor([{ name: "x.bin" }, { name: "photo.heic" }, { name: "report.hwp" }]), "uploads.unsupportedHeic");
  assert.equal(unsupportedHintFor([{ name: "x.bin" }, { name: "y.zip" }]), null);
  assert.equal(unsupportedHintFor([]), null);
});

test("each hint is written in all ten languages, and says how", async () => {
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    assert.ok(isDictionaryLoaded(locale), `${locale} did not load`);
    const uploads = Object.fromEntries(KEYS.map((key) => [key, translate(locale, `uploads.${key}`)])) as Record<(typeof KEYS)[number], string>;
    for (const key of KEYS) {
      const line = uploads[key];
      assert.notEqual(line, `uploads.${key}`, `${locale} has no uploads.${key}`);
      assert.ok(line.trim().length > 20, `${locale} uploads.${key} is not a sentence`);
      assert.doesNotMatch(line, /\{/, `${locale} uploads.${key} has a placeholder nothing fills`);
      // `translate` falls back to English for a key a locale lacks.
      if (locale !== "en") assert.notEqual(line, translate("en", `uploads.${key}`), `${locale} uploads.${key} is the English`);
    }
    // What the student is told to make is named as they will see it written.
    assert.match(uploads.unsupportedHwp, /\.hwp/, `${locale}: the Hangul line does not name the file`);
    assert.match(uploads.unsupportedHwp, /PDF/, `${locale}: the Hangul line does not say PDF`);
    assert.match(uploads.unsupportedHeic, /HEIC/, `${locale}: the HEIC line does not name the file`);
    // One format named is read as the whole list of them (tests/image-formats.test.ts),
    // so the way out is the one every phone has: a screenshot.
    assert.doesNotMatch(uploads.unsupportedHeic, /JPG|PNG|GIF|WebP/i, `${locale}: the HEIC line names a format and not the rest`);
    assert.match(uploads.unsupportedOldOffice, /\.pptx.*\.docx.*PDF/, `${locale}: the old-Office line does not say what to save as`);
    assert.match(uploads.unsupportedExportPdf, /PDF/, `${locale}: the export line does not say PDF`);
  }
});

test("/upload says the hint where it refuses the file, and under a file it left behind", () => {
  const page = withoutComments(src("app/upload/page.tsx"));
  // The refusal: only for "unsupported", and the general line when there is no hint.
  assert.match(page, /const hint = sorted\.reason === "unsupported" \? unsupportedHintFor\(picked\) : null;/, "the refusal does not look for a hint");
  assert.match(
    page,
    /: hint \? t\(hint\)\s*: t\("uploads\.unsupported", \{ formats: imageFormats\(locale\) \}\),/,
    "the refusal does not say the hint, or lost the general line",
  );
  // The amber notice: a .hwp picked beside a PDF is left behind with the same way out.
  assert.match(page, /const hint = why === "kind" \? unsupportedHintFor\(ignoredFor\(ignored, why\)\) : null;/, "a file left behind for its kind gets no hint");
  assert.match(page, /\{hint && <span className="block mt-1">\{t\(hint\)\}<\/span>\}/, "the notice does not show the hint");
});
