/**
 * A picked file's size is a number the student can believe.
 *
 * The line under the file's name was `formatMb`, which rounds to a tenth of a
 * megabyte: a one-page PDF of 25 KB, a 610-byte .docx and most phone
 * screenshots were all labelled "0.0 MB", in every language — a file that
 * looks empty, on the screen where the student decides whether it was the
 * right one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatFileSize, formatMb } from "../lib/upload-limits";
import { LOCALES } from "../lib/i18n/config";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const MB = 1024 * 1024;

test("a small file is labelled in KB, a large one as before", () => {
  assert.equal(formatFileSize("en", 610), "<1 KB");
  assert.equal(formatFileSize("en", 0), "<1 KB");
  assert.equal(formatFileSize("en", 1023), "<1 KB");
  assert.equal(formatFileSize("en", 1024), "1 KB");
  assert.equal(formatFileSize("en", 25_600), "25 KB");
  assert.equal(formatFileSize("en", 25_541), "25 KB");
  assert.equal(formatFileSize("en", 4_400_000), formatMb("en", 4_400_000));
  assert.equal(formatFileSize("en", 4_400_000), "4.2 MB");
  // The seam: the last whole-KB label, then the first size formatMb can show
  // as something other than nothing.
  assert.equal(formatFileSize("en", Math.floor(0.1 * MB) - 1), "102 KB");
  assert.equal(formatFileSize("en", Math.ceil(0.1 * MB)), formatMb("en", Math.ceil(0.1 * MB)));
  assert.equal(formatFileSize("en", Math.ceil(0.1 * MB)), "0.1 MB");
});

test("no size at all is labelled as nothing, in any language", () => {
  for (const locale of LOCALES) {
    for (const bytes of [0, 1, 610, 1023, 1024, 25_541, 51_200, 104_000, 104_857, 104_858, 157_000, 4_400_000, 31 * MB]) {
      const label = formatFileSize(locale, bytes);
      assert.doesNotMatch(label, /^[0０٠०][.,٫]?[0０٠०]*\s*(MB|KB)/, `${locale}: ${bytes} bytes is labelled ${label}`);
      assert.match(label, /(KB|MB)$/, `${locale}: ${bytes} bytes has no unit: ${label}`);
      if (bytes >= 0.1 * MB) assert.equal(label, formatMb(locale, bytes), `${locale}: ${bytes} bytes is not what formatMb prints`);
    }
  }
});

test("each language keeps its own digits and decimal mark", () => {
  assert.equal(formatFileSize("de", 4_400_000), "4,2 MB");
  assert.equal(formatFileSize("fr", 4_400_000), formatMb("fr", 4_400_000));
  assert.equal(formatFileSize("de", 25_600), "25 KB");
  assert.equal(formatFileSize("de", 610), "<1 KB");
});

test("/upload labels a picked file with it, and still refuses by formatMb", () => {
  const page = withoutComments(src("app/upload/page.tsx"));
  assert.match(page, /\{formatFileSize\(locale, docFiles\[0\]\.size\)\}/, "one picked file is not labelled with formatFileSize");
  assert.match(page, /\{formatFileSize\(locale, docFiles\.reduce\(\(sum, f\) => sum \+ f\.size, 0\)\)\}/, "several picked files are not labelled with formatFileSize");
  assert.doesNotMatch(page, /formatMb\(/, "a size on /upload is still rounded to a tenth of a megabyte");
  // A refusal compares a size with a limit, and both have to be in one unit.
  const limits = withoutComments(src("lib/upload-limits.ts"));
  assert.match(limits, /size: formatMb\(locale, total, "up"\),\s*limit: formatMb\(locale, cap, "down"\),/, "the over-limit sentence changed its units");
});
