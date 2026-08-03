/**
 * .docx / .pptx text extraction, including the decompression bound.
 *
 * The archives are built here rather than checked in: one of them is a zip
 * bomb, and a 2 GB expansion is not something to leave lying in a repo. Both go
 * through the same minimal ZIP writer, so the tests exercise the real central
 * directory parsing rather than a fixture someone's Word install produced once.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync, crc32 } from "node:zlib";
import { extractDocx, extractPptx, officeKind, ArchiveTooLargeError, DOCX_MIME, PPTX_MIME } from "../lib/office-text";

type Entry = { name: string; data: Buffer; stored?: boolean };

/** A ZIP with a real central directory — what readZip actually parses. */
function zip(entries: Entry[]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;

  for (const { name, data, stored } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const body = stored ? data : deflateRawSync(data);
    const sum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(stored ? 0 : 8, 8); // method
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, body);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4); // version made by
    cen.writeUInt16LE(20, 6); // version needed
    cen.writeUInt16LE(stored ? 0 : 8, 10);
    cen.writeUInt32LE(sum, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }

  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, cd, eocd]);
}

const xml = (s: string) => Buffer.from(s, "utf8");

const DOCUMENT = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>Cell Respiration &amp; ATP</w:t></w:r></w:p>
<w:p><w:r><w:t>Glycolysis happens in the cytoplasm.</w:t></w:r><w:r><w:t xml:space="preserve"> Net yield: 2 ATP.</w:t></w:r></w:p>
<w:p><w:r><w:t>Krebs cycle &lt;mitochondria&gt;</w:t></w:r><w:r><w:br/></w:r><w:r><w:t>Produces NADH.</w:t></w:r></w:p>
<w:p/>
<w:p><w:r><w:tab/><w:t>Caf&#233; test &#x2192; ok</w:t></w:r></w:p>
</w:body></w:document>`;

function slide(lines: string[]): Buffer {
  const paras = lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join("");
  return xml(
    `<?xml version="1.0"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody>${paras}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
  );
}

test("a .docx reads back as plain text", () => {
  const text = extractDocx(
    zip([
      { name: "[Content_Types].xml", data: xml("<Types/>") },
      { name: "word/document.xml", data: xml(DOCUMENT) },
      // A stored entry, to exercise compression method 0.
      { name: "docProps/app.xml", data: xml("<Properties/>"), stored: true },
    ])
  );

  assert.match(text, /Cell Respiration & ATP/, "&amp; should decode");
  assert.match(text, /Krebs cycle <mitochondria>/, "&lt;/&gt; should decode");
  assert.match(text, /Café test → ok/, "numeric and hex entities should decode");
  assert.match(text, /cytoplasm\. Net yield: 2 ATP\./, "runs in one paragraph stay on one line");
  assert.match(text, /<w:br\/>|Krebs cycle <mitochondria>\nProduces NADH/, "a line break becomes a newline");
  assert.ok(!text.includes("<w:"), "no markup should survive");
  assert.ok(!/\n{3,}/.test(text), "empty paragraphs shouldn't stack up blank lines");
});

/**
 * An entity naming no character costs the character, not the upload.
 *
 * `String.fromCodePoint` throws a RangeError past 0x10FFFF, and `&#99999999;`
 * is four keystrokes in a converter whose arithmetic went wrong. Uncaught, the
 * throw unwound the whole extraction — and /api/extract-doc turns any parse
 * throw into one message, so a student whose handout came out of that converter
 * is told their .docx is a renamed .doc and loses the upload, over a single
 * character every other reader on their machine draws as nothing.
 *
 * Left as written rather than dropped or replaced, which is what Word does with
 * it too: the document still says what it said, with `&#99999999;` sitting
 * where the character would have been.
 */
test("an out-of-range character reference costs a character, not the document", () => {
  const lines = [
    "In range: &#65; &#x1F600; &#x10FFFF;",
    "Past the last code point: &#1114112; &#x110000;",
    "Overflowed outright: &#99999999; &#xFFFFFFFF;",
    "Zero: &#0; &#x0;",
  ];
  const body = lines.map((l) => `<w:p><w:r><w:t>${l}</w:t></w:r></w:p>`).join("");

  // A throw here is the bug itself, not a broken test: it is what the route
  // above turns into "we couldn't read that file".
  const text = extractDocx(
    zip([{ name: "word/document.xml", data: xml(`<w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`) }])
  );

  assert.match(text, /In range: A \u{1F600} \u{10FFFF}/u, "a code point at the top of the range is still one");
  // 0x110000 is one past the last, written both ways, and the two overflows are
  // the shape a bad converter's output actually takes.
  for (const raw of ["&#1114112;", "&#x110000;", "&#99999999;", "&#xFFFFFFFF;"]) {
    assert.ok(text.includes(raw), `${raw} should survive as its own text, got: ${text}`);
  }
  // Zero is the one that doesn't throw: `fromCodePoint(0)` returns a NUL byte,
  // which XML has no character for and Postgres refuses in a text column. Same
  // answer as the rest, for a failure that would have landed further away.
  assert.ok(!text.includes("\0"), "a NUL byte reached the extracted text");
  assert.ok(text.includes("&#0;") && text.includes("&#x0;"), `zero decoded: ${text}`);
});

test("a .docx with no document body is rejected clearly", () => {
  assert.throws(
    () => extractDocx(zip([{ name: "[Content_Types].xml", data: xml("<Types/>") }])),
    /no document body/
  );
});

test("slides come out in slide order, not string order", () => {
  const text = extractPptx(
    zip([
      { name: "[Content_Types].xml", data: xml("<Types/>") },
      { name: "ppt/slides/slide10.xml", data: slide(["Slide ten title"]) },
      { name: "ppt/slides/slide2.xml", data: slide(["Second slide"]) },
      { name: "ppt/slides/slide1.xml", data: slide(["Intro to Photosynthesis"]) },
      // Layouts are boilerplate — "Click to edit Master title style" is not
      // study material.
      { name: "ppt/slideLayouts/slideLayout1.xml", data: slide(["Click to edit Master title style"]) },
    ])
  );

  const order = ["Intro to Photosynthesis", "Second slide", "Slide ten title"].map((s) => text.indexOf(s));
  assert.ok(order.every((i) => i >= 0), `a slide is missing from: ${text}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "slide10 must not sort before slide2");
  assert.ok(!text.includes("Master title style"), "layout boilerplate should be skipped");
});

test("a zip bomb is refused instead of inflated", () => {
  // 512 MB of zeros in an archive of a few hundred KB.
  const bomb = zip([
    { name: "[Content_Types].xml", data: xml("<Types/>") },
    { name: "word/document.xml", data: Buffer.alloc(512 * 1024 * 1024) },
  ]);
  assert.ok(bomb.length < 2 * 1024 * 1024, `the bomb should be small on disk, was ${bomb.length}`);

  const before = process.memoryUsage().rss;
  assert.throws(() => extractDocx(bomb), ArchiveTooLargeError);
  const grew = (process.memoryUsage().rss - before) / 1024 / 1024;
  assert.ok(grew < 256, `inflated ${grew.toFixed(0)} MB before giving up`);
});

test("the budget is shared across entries, so splitting the bomb doesn't help", () => {
  // Eight slides of 16 MB each: every one is under the limit on its own.
  const chunk = Buffer.alloc(16 * 1024 * 1024);
  const entries: Entry[] = [{ name: "[Content_Types].xml", data: xml("<Types/>") }];
  for (let i = 1; i <= 8; i++) entries.push({ name: `ppt/slides/slide${i}.xml`, data: chunk });

  assert.throws(() => extractPptx(zip(entries)), ArchiveTooLargeError);
});

test("something that isn't a ZIP is rejected before anything is parsed", () => {
  assert.throws(() => extractDocx(Buffer.from("this is a plain text file, renamed")), /valid ZIP/);
});

test("the file kind comes from the MIME type, falling back to the extension", () => {
  assert.equal(officeKind(DOCX_MIME, "notes.docx"), "docx");
  assert.equal(officeKind(PPTX_MIME, "deck.pptx"), "pptx");
  // Browsers send an empty or generic type for these often enough to matter.
  assert.equal(officeKind("", "lecture-3.docx"), "docx");
  assert.equal(officeKind("application/octet-stream", "LECTURE.PPTX"), "pptx");
  assert.equal(officeKind("application/pdf", "paper.pdf"), null);
  assert.equal(officeKind("", "notes.txt"), null);
});
