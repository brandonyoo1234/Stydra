/**
 * A lecture PDF too big to upload is read where it is, not refused.
 *
 * The picker on /upload measured every selection against MAX_UPLOAD_BYTES —
 * about 4.2 MB, what a request can carry past Vercel's edge — and a single PDF
 * was no exception. Slides exported to PDF with their images in are routinely
 * 10 or 20 MB, so the most ordinary thing a student brings to a study app was
 * turned away with advice to split it, when the text in it would have fitted in
 * a few hundred KB and /api/extract-pdf only ever wanted the text.
 *
 * The fix does not raise a cap the server holds. A single PDF over the wire cap
 * is kept off the wire: its text layer is read in the browser with the parser
 * the route uses, and the answer comes back in the route's shape so /upload
 * does the same four things with it. What this file holds is the boundary of
 * that — one PDF goes past 4.2 MB, a pile of photos or two documents still do
 * not — and that the browser read answers the way the route would, with the
 * route's floor, the route's codes and no `next/server` in the bundle.
 *
 * One Office file goes past it too, by its own road: it is repacked without
 * its pictures and the small copy is sent. tests/office-slim.test.ts is that.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  MAX_PDF_UPLOAD_BYTES,
  MAX_UPLOAD_BYTES,
  formatMb,
  overUploadLimit,
  readInBrowser,
} from "../lib/upload-limits";
import { MAX_PDF_UPLOAD_BYTES as ROUTE_PDF_CAP, MAX_EXTRACTED_CHARS as ROUTE_TEXT_CAP } from "../lib/input-limits";
import { MAX_EXTRACTED_CHARS } from "../lib/notes-limits";
import { readPdfInBrowser } from "../lib/pdf-in-browser";
import { apiErrorMessage } from "../lib/api-response";
import { translate } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import { block, blockEnd, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const MB = 1024 * 1024;
const WIRE = formatMb("en", MAX_UPLOAD_BYTES, "down");

/** What the picker hands over: a name, a type and a size, and nothing to read. */
const picked = (name: string, type: string, size: number) => ({ name, type, size }) as File;
const pdfOf = (size: number) => picked("lecture-07.pdf", "application/pdf", size);
const photoOf = (size: number) => picked("IMG_2041.jpg", "image/jpeg", size);
const deckOf = (size: number) => picked("week3.pptx", "", size);

test("one big PDF gets past the picker, and nothing else does", () => {
  // The case the fix is for: an ordinary slide export, three times the wire.
  assert.equal(overUploadLimit([pdfOf(12 * MB)], "en"), null, "a 12 MB lecture PDF is still refused at the picker");
  assert.equal(readInBrowser([pdfOf(12 * MB)]), true, "a 12 MB PDF is accepted and then POSTed into the edge's 413");
  // The type the OS reports is not what makes it a PDF — Windows sends "".
  assert.equal(readInBrowser([picked("notes.PDF", "", 12 * MB)]), true);

  // It still has a ceiling, and it is the route's own, named in the refusal.
  assert.equal(MAX_PDF_UPLOAD_BYTES, ROUTE_PDF_CAP, "the picker and /api/extract-pdf disagree about how big a PDF can be");
  assert.deepEqual(overUploadLimit([pdfOf(MAX_PDF_UPLOAD_BYTES + 1)], "en"), {
    kind: "total",
    size: formatMb("en", MAX_PDF_UPLOAD_BYTES + 1, "up"),
    limit: "40.0 MB",
  });

  // Everything that still goes over the wire is still held to the wire.
  for (const [what, files] of [
    ["two photos", [photoOf(3 * MB), photoOf(3 * MB)]],
    ["two Office decks", [deckOf(3 * MB), deckOf(3 * MB)]],
    ["two PDFs", [pdfOf(3 * MB), pdfOf(3 * MB)]],
  ] as const) {
    const refused = overUploadLimit([...files], "en");
    assert.equal(refused?.kind, "total", `${what} over the wire cap are let through the picker`);
    assert.equal(refused?.limit, WIRE, `${what} are refused against the wrong cap`);
    assert.equal(readInBrowser([...files]), false, `${what} would be read in the browser`);
  }

  // A PDF that fits still goes to the route, which is the only place a scan
  // can be read by the vision model.
  assert.equal(readInBrowser([pdfOf(MAX_UPLOAD_BYTES)]), false, "a PDF the wire can carry is kept off it");
  assert.equal(readInBrowser([pdfOf(MAX_UPLOAD_BYTES + 1)]), true);
});

/**
 * A PDF written out by hand: Helvetica, `lines` down each page, and `pages`
 * pages all sharing the one content stream. Small on disk however many
 * pages it has, which is what lets the ceiling below be reached in a test.
 */
function pdf(lines: string[], pages = 1): Uint8Array<ArrayBuffer> {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const content = ["BT", "/F1 10 Tf", "12 TL", "36 800 Td", ...lines.map((l) => `(${esc(l)}) '`), "ET"].join("\n");
  const kids = Array.from({ length: pages }, (_, i) => `${i + 5} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ...Array.from({ length: pages }, () =>
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>"),
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) out += `${String(at).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const LINE = "Photosynthesis turns light into chemical energy in the chloroplast.";
const fileOf = (bytes: Uint8Array<ArrayBuffer>, name = "lecture-07.pdf") => new File([bytes], name, { type: "application/pdf" });
const t = (key: string, vars?: Record<string, string | number>) => translate("en", key, vars);

test("the browser read hands back the text the route would", async () => {
  const r = await readPdfInBrowser(fileOf(pdf(Array(10).fill(LINE))));
  assert.ok(r.ok, `a PDF with a text layer was refused: ${JSON.stringify(r)}`);
  assert.ok(r.data.text.includes(LINE), "the text layer did not come back");
  assert.equal(r.data.truncated, undefined, "a whole read is reported as cut short");
});

test("a scan too big to send says so, in the route's own sentence", async () => {
  // A title and nothing else is what a scanned lecture's text layer looks like.
  const r = await readPdfInBrowser(fileOf(pdf(["Figure 1"])));
  assert.equal(r.ok, false, "a PDF with no text layer was handed to the notes box");
  if (r.ok) return;
  assert.equal(r.code, "pdf_scan_too_large");
  // The cap that actually stopped it: the wire's, because the vision path it
  // needed is on the far side of an upload.
  assert.deepEqual(r.vars, { limit: 4.2 });
  assert.equal(apiErrorMessage(r, t, "uploads.failed"), en.errors.pdfScanTooLarge.replace("{limit}", "4.2"));
});

/**
 * A real PDF whose page tree names a page that is not in the file: the parser
 * opens it, then gives up on the text layer with an error that is a verdict on
 * nothing. Offsets are the ones the two objects sit at.
 */
function brokenPageTree(): Uint8Array<ArrayBuffer> {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [9 0 R] /Count 1 >>"];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += "xref\n0 3\n0000000000 65535 f \n";
  for (const at of offsets) out += `${String(at).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size 3 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

test("a PDF this browser cannot parse is told about its size, not its contents", async () => {
  const r = await readPdfInBrowser(fileOf(brokenPageTree(), "slides.pdf"));
  assert.equal(r.ok, false, "a PDF with no pages in it read as notes");
  if (r.ok) return;
  assert.equal(r.code, "file_too_large", "a parse failure claims the file has no text in it");
  assert.deepEqual(r.vars, { name: "slides.pdf", limit: 4.2 });
  assert.equal(
    apiErrorMessage(r, t, "uploads.failed"),
    en.errors.fileTooLarge.replace("{name}", "slides.pdf").replace("{limit}", "4.2"),
  );
});

// MOVED 2026-10-10 (w54 pdf-locked). This used to be the case above: 512
// bytes of noise were "too large", along with every other throw. The parser
// says of these that they are not a PDF, which is true, is something the
// student can act on, and is what the route now says too — so that is the
// answer, and the size refusal is kept for failures that are not a verdict on
// the file. tests/extract-pdf-locked.test.ts has the locked case and the route.
test("bytes that are not a PDF are told so, not that they are too large", async () => {
  const r = await readPdfInBrowser(fileOf(new Uint8Array(512).fill(7), "slides.pdf"));
  assert.equal(r.ok, false, "garbage bytes read as a PDF");
  if (r.ok) return;
  assert.equal(r.code, "pdf_invalid");
  assert.deepEqual(r.vars, {});
  assert.equal(apiErrorMessage(r, t, "uploads.failed"), en.errors.pdfInvalid);
});

test("the read is held to the route's ceiling on extracted text", async () => {
  assert.equal(MAX_EXTRACTED_CHARS, ROUTE_TEXT_CAP, "the browser and the routes disagree about how much text one file can give");
  // Sixty lines a page, because pdf.js leaves out text drawn below the bottom
  // of the MediaBox and sixty fit above it — over enough pages to pass the
  // ceiling.
  const pages = Math.ceil(MAX_EXTRACTED_CHARS / (60 * LINE.length)) + 10;
  const r = await readPdfInBrowser(fileOf(pdf(Array(60).fill(LINE), pages)));
  assert.ok(r.ok, `an over-long PDF was refused rather than cut: ${JSON.stringify(r).slice(0, 200)}`);
  assert.equal(r.data.text.length, MAX_EXTRACTED_CHARS, "more text reached the notes box than a route would ever return");
  assert.equal(r.data.truncated, true, "the cut is silent, so the screen never says pages are missing");
});

const PAGE = withoutComments(src("app/upload/page.tsx"));
const LIB = withoutComments(src("lib/pdf-in-browser.ts"));

test("/upload reads a big PDF itself and sends everything else", () => {
  const at = PAGE.indexOf("async function runExtractFromFiles(");
  assert.ok(at > 0, "runExtractFromFiles moved");
  const fn = block(PAGE, PAGE.indexOf("{", at));
  assert.match(
    fn,
    /if \(readInBrowser\(docFiles\)\) \{\s*r = await readPdfInBrowser\(docFiles\[0\]\);\s*\} else \{[\s\S]*fetchWithDeadline\(routeFor\(docFiles\[0\]\)/,
    "the press no longer keeps a big PDF off the wire",
  );
  // The picker is what lets the file through to the press at all.
  assert.match(PAGE, /overUploadLimit\(chosen, locale\)/);
});

test("pdf.js is loaded on the press, not with the page", () => {
  assert.match(LIB, /await import\("unpdf"\)/, "the browser read no longer loads its parser");
  assert.doesNotMatch(LIB, /from "unpdf"|import "unpdf"/, "unpdf is in /upload's first download for every student");
});

/**
 * Loading on the press makes the load a fetch, and a fetch can fail: a dropped
 * connection, or a deploy that retired the chunk while the tab was open. The
 * import sat above the try, so that failure left readPdfInBrowser as a throw
 * and /upload printed "couldn't read that file" about a file nothing had read.
 * A parser that never arrived is this browser being unable to read the file,
 * which the catch already answers with the size refusal — so the load has to
 * be inside the try that catch belongs to. This reads the shape because a
 * failed dynamic import cannot be staged here: the other tests have already
 * loaded unpdf into this process, and a second import is answered from cache.
 */
test("a parser that fails to download is refused on the file's size, not thrown", () => {
  const fnAt = LIB.indexOf("export async function readPdfInBrowser(");
  assert.ok(fnAt >= 0, "readPdfInBrowser moved");
  const fn = block(LIB, LIB.indexOf("{", fnAt));
  const load = fn.indexOf('await import("unpdf")');
  assert.ok(load >= 0, "the browser read no longer loads its parser");

  // The innermost try around the load — the last one opened before it that is
  // still open at it — because that is the catch a failed load lands in.
  let open = -1;
  for (const m of fn.matchAll(/\btry\s*\{/g)) {
    const at = m.index + m[0].length - 1;
    if (at < load && blockEnd(fn, at) > load) open = at;
  }
  assert.ok(open >= 0, "a parser that fails to download escapes readPdfInBrowser as a throw");

  const rest = fn.slice(blockEnd(fn, open));
  const head = rest.match(/^\s*catch\s*(?:\([^)]*\)\s*)?\{/);
  assert.ok(head, "the try around the parser's load has no catch");
  const handler = block(rest, head[0].length - 1);
  assert.match(
    handler,
    /return \{[^}]*code: "file_too_large", vars: \{ name: file\.name, limit: wire \}/,
    "a parser that never arrived is answered with something other than the size refusal",
  );
  assert.doesNotMatch(handler, /\bthrow\b/, "the catch around the parser's load throws some failures on to /upload");
});

test("the browser read reaches nothing server-only", () => {
  const seen = new Set<string>();
  const stack = ["lib/pdf-in-browser.ts"];
  while (stack.length) {
    const rel = stack.pop()!;
    if (seen.has(rel)) continue;
    seen.add(rel);
    const code = src(rel);
    assert.doesNotMatch(code, /from "next\/server"/, `${rel} is server-only, and /upload's PDF read reaches it`);
    for (const m of code.matchAll(/from "([^"]+)"/g)) {
      const spec = m[1];
      const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? join(dirname(rel), spec) : null;
      if (!base) continue;
      const hit = [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((c) => existsSync(join(ROOT, c)));
      if (hit) stack.push(hit);
    }
  }
  assert.equal(seen.has("lib/input-limits.ts"), false, "the browser read imports lib/input-limits.ts");
  assert.ok(seen.has("lib/notes-limits.ts"), "the text ceiling is no longer read from the leaf module");
});

test("the browser's floor for a scan is the route's", () => {
  const floor = (code: string, where: string) => {
    const m = code.match(/const MIN_USEFUL_CHARS = (\d+);/);
    assert.ok(m, `${where} no longer names its floor`);
    return Number(m[1]);
  };
  assert.equal(
    floor(LIB, "lib/pdf-in-browser.ts"),
    floor(withoutComments(src("app/api/extract-pdf/route.ts")), "/api/extract-pdf"),
    "a PDF the route would call a scan is read in the browser as notes, or the other way round",
  );
  assert.match(LIB, /materialChars\(text\) < MIN_USEFUL_CHARS/);
});
