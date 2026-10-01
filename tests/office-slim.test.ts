/**
 * A PowerPoint or Word file too big to upload is sent without its pictures.
 *
 * /upload measured an Office file whole against MAX_UPLOAD_BYTES — about
 * 4.2 MB, what a request can carry past Vercel's edge — and a deck with a
 * photograph on every other slide is over that almost by definition. It was
 * refused with "split it into smaller files", on the screen a student brings
 * their first lecture to, about a file whose text is a few hundred KB.
 *
 * lib/office-slim.ts repacks the archive in the browser with only its XML in
 * it and sends that. What this file holds is the one promise that makes that
 * safe: the server's parser — still the only reader — says exactly the same
 * thing about the slim file as it says about the original. Then the boundary:
 * which selections take this road, and what the ones that cannot are told.
 *
 * The archives are built here, as in tests/office-text.test.ts, and in the
 * shapes real writers produce: sizes in the local header, sizes in a data
 * descriptor after the data, extra fields, a comment on the end record.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { deflateRawSync, crc32 } from "node:zlib";

import { extractDocx, extractPptx } from "../lib/office-text";
import { OFFICE_ROUTE, officeKindOf, readOfficeSlimmed, slimOffice, type SendOffice } from "../lib/office-slim";
import { readPdfInBrowser } from "../lib/pdf-in-browser";
import { MAX_PDF_UPLOAD_BYTES, MAX_UPLOAD_BYTES, formatMb, overUploadLimit, readInBrowser } from "../lib/upload-limits";
import { apiErrorMessage } from "../lib/api-response";
import { translate } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const MB = 1024 * 1024;

type Entry = { name: string; data: Buffer; stored?: boolean };
type Shape = {
  /** Sizes and checksum after the data, zeroed in the local header (bit 3). */
  descriptor?: boolean;
  /** Bytes of extra field on every local header and directory entry. */
  extra?: number;
  /** A comment on the end record, which moves it away from the tail. */
  comment?: string;
  /** Flag bits set on every entry besides the descriptor's. */
  flags?: number;
};

/** A ZIP as Office writers actually emit them. */
function zip(entries: Entry[], shape: Shape = {}): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  const extra = Buffer.alloc(shape.extra ?? 0, 0x41);
  const flags = (shape.flags ?? 0) | (shape.descriptor ? 0x0008 : 0);
  let offset = 0;

  for (const { name, data, stored } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const body = stored ? data : deflateRawSync(data);
    const sum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(stored ? 0 : 8, 8);
    if (!shape.descriptor) {
      local.writeUInt32LE(sum, 14);
      local.writeUInt32LE(body.length, 18);
      local.writeUInt32LE(data.length, 22);
    }
    local.writeUInt16LE(nameBuf.length, 26);
    // A different length from the directory's, as it often is in the wild.
    const localExtra = Buffer.concat([extra, extra]);
    local.writeUInt16LE(localExtra.length, 28);
    const written = [local, nameBuf, localExtra, body];
    if (shape.descriptor) {
      const d = Buffer.alloc(16);
      d.writeUInt32LE(0x08074b50, 0);
      d.writeUInt32LE(sum, 4);
      d.writeUInt32LE(body.length, 8);
      d.writeUInt32LE(data.length, 12);
      written.push(d);
    }
    locals.push(...written);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(flags, 8);
    cen.writeUInt16LE(stored ? 0 : 8, 10);
    cen.writeUInt32LE(sum, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt16LE(extra.length, 30);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf, extra);

    offset += written.reduce((n, b) => n + b.length, 0);
  }

  const cd = Buffer.concat(central);
  const comment = Buffer.from(shape.comment ?? "", "utf8");
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(comment.length, 20);

  return Buffer.concat([...locals, cd, eocd, comment]);
}

const xml = (s: string) => Buffer.from(s, "utf8");
const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

type Rel = { id: string; type: string; target: string };
const relationships = (items: Rel[]) =>
  xml(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}">${items
    .map((r) => `<Relationship Id="${r.id}" Type="${OFFICE_REL}/${r.type}" Target="${r.target}"/>`)
    .join("")}</Relationships>`);

const slideXml = (lines: string[]) =>
  xml(`<p:sld><p:cSld><p:spTree>${lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join("")}</p:spTree></p:cSld></p:sld>`);

/** A photograph: bytes that do not compress, stored, the way a JPEG sits in a deck. */
const picture = (bytes: number) => ({ data: randomBytes(bytes), stored: true });

const topic = (n: number) => `Topic of slide ${n}: the light reactions, part ${n}`;
const spoken = (n: number) => `What the lecturer said about slide ${n}, which is on the exam.`;

/**
 * A deck the way PowerPoint leaves one after a term of editing: `count` slides
 * presented in reverse of the order their files are numbered in, notes on the
 * odd ones only — so notesSlide numbers and slide numbers disagree — and
 * `pictures` megabytes of images among them.
 *
 * `where` names the folders. PowerPoint's are a habit, not a rule: the parser
 * follows relationships, so a deck written by something else can keep its
 * slides and notes anywhere.
 */
function deck(
  count: number,
  pictures: number,
  where: { slides: string; notes: string } = { slides: "ppt/slides", notes: "ppt/notesSlides" },
): Entry[] {
  const entries: Entry[] = [
    { name: "[Content_Types].xml", data: xml("<Types/>") },
    { name: "_rels/.rels", data: relationships([{ id: "rId1", type: "officeDocument", target: "ppt/presentation.xml" }]) },
  ];
  const presented = Array.from({ length: count }, (_, i) => count - i);
  entries.push({
    name: "ppt/presentation.xml",
    data: xml(`<p:presentation><p:sldIdLst>${presented
      .map((n) => `<p:sldId id="${255 + n}" r:id="rId${n}"/>`)
      .join("")}</p:sldIdLst></p:presentation>`),
  });
  entries.push({
    name: "ppt/_rels/presentation.xml.rels",
    data: relationships(presented.map((n) => ({ id: `rId${n}`, type: "slide", target: `/${where.slides}/slide${n}.xml` }))),
  });
  let notesMade = 0;
  for (let n = 1; n <= count; n++) {
    entries.push({ name: `${where.slides}/slide${n}.xml`, data: slideXml([topic(n), "Chlorophyll absorbs red & blue light".replace("&", "&amp;")]) });
    const rels: Rel[] = [{ id: "rId1", type: "slideLayout", target: "../slideLayouts/slideLayout1.xml" }];
    if (n % 2 === 1) {
      notesMade++;
      const part = `${where.notes}/notesSlide${notesMade}.xml`;
      rels.push({ id: "rId2", type: "notesSlide", target: `/${part}` });
      entries.push({ name: part, data: slideXml([spoken(n)]) });
    }
    entries.push({ name: `${where.slides}/_rels/slide${n}.xml.rels`, data: relationships(rels) });
    // The pictures sit between the slides, as they do on disk.
    if (n <= pictures) entries.push({ name: `ppt/media/image${n}.jpeg`, ...picture(MB) });
  }
  entries.push({ name: "ppt/slideLayouts/slideLayout1.xml", data: xml("<p:sldLayout/>") });
  entries.push({ name: "ppt/embeddings/Microsoft_Excel_Sheet1.xlsx", ...picture(64 * 1024) });
  return entries;
}

const pptxFile = (bytes: Buffer, name = "week3.pptx") => new File([new Uint8Array(bytes)], name, { type: "" });
const bufferOf = async (b: Blob) => Buffer.from(await b.arrayBuffer());

/** Slim it and hand back both readings, the way the route would make them. */
async function bothReadings(bytes: Buffer, kind: "pptx" | "docx") {
  const read = kind === "pptx" ? extractPptx : extractDocx;
  const slim = await slimOffice(new Blob([new Uint8Array(bytes)]), kind);
  assert.ok(slim, "an ordinary archive could not be repacked");
  return { slim, before: read(bytes), after: read(await bufferOf(slim)) };
}

test("a 6 MB deck is sent as its text, and the route reads the same lecture from it", async () => {
  const original = zip(deck(8, 6));
  assert.ok(original.length > 6 * MB, "the fixture is not over the wire cap");

  const { slim, before, after } = await bothReadings(original, "pptx");
  assert.ok(slim.size <= MAX_UPLOAD_BYTES, `the slim deck is ${slim.size} bytes — still too big to send`);
  assert.ok(slim.size < 64 * 1024, `the pictures came along: the slim deck is ${slim.size} bytes`);
  assert.equal(after, before, "the route reads a different lecture from the slim deck");

  // And it is the lecture: presented order, each note under its own slide.
  assert.ok(before.startsWith(`Slide 1\n${topic(8)}`), "the fixture lost its running order");
  assert.ok(before.includes(`Slide 2\n${topic(7)}\nChlorophyll absorbs red & blue light\n\nNotes: ${spoken(7)}`));
  for (const n of [1, 3, 5, 7]) assert.ok(after.includes(spoken(n)), `the notes for slide ${n} were left behind`);
});

test("a deck whose sizes sit after the data is repacked with them up front", async () => {
  // PowerPoint for Mac, Keynote and Google Slides all stream their output:
  // the local header's sizes are zero and the real ones follow the data.
  const original = zip(deck(6, 5), { descriptor: true, extra: 12, comment: "exported", flags: 0x0800 });
  const { slim, before, after } = await bothReadings(original, "pptx");
  assert.equal(after, before, "a streamed deck reads differently once slimmed");
  assert.ok(slim.size < 64 * 1024);

  // What was written is an archive in its own right, not one that only this
  // parser forgives: every local header states its entry's real sizes and no
  // longer promises a descriptor that was left behind.
  const out = await bufferOf(slim);
  const eocd = out.length - 22;
  assert.equal(out.readUInt32LE(eocd), 0x06054b50, "the slim archive does not end in an end record");
  const count = out.readUInt16LE(eocd + 10);
  let p = out.readUInt32LE(eocd + 16);
  assert.equal(p + out.readUInt32LE(eocd + 12), eocd, "the directory's stated size is not its size");
  let expectedAt = 0;
  for (let i = 0; i < count; i++) {
    assert.equal(out.readUInt32LE(p), 0x02014b50);
    const at = out.readUInt32LE(p + 42);
    assert.equal(at, expectedAt, "an entry does not start where the one before it ends");
    assert.equal(out.readUInt32LE(at), 0x04034b50, "a directory entry points at something that is not a local header");
    assert.equal(out.readUInt16LE(at + 6), 0x0800, "the descriptor bit survived, or the UTF-8 bit did not");
    assert.equal(out.readUInt16LE(p + 8), 0x0800);
    for (const [local, central] of [[14, 16], [18, 20], [22, 24]]) {
      assert.equal(out.readUInt32LE(at + local), out.readUInt32LE(p + central), "a local header disagrees with the directory");
    }
    assert.notEqual(out.readUInt32LE(at + 18), 0, "a local header still leaves its size to a descriptor");
    const nameLen = out.readUInt16LE(p + 28);
    expectedAt = at + 30 + nameLen + out.readUInt32LE(p + 20);
    p += 46 + nameLen;
  }
  assert.equal(expectedAt, out.readUInt32LE(eocd + 16), "there are bytes between the last entry and the directory");
});

test("slides and notes are kept wherever the deck keeps them", async () => {
  // Nothing in the format says `ppt/slides/` or `ppt/notesSlides/`.
  const original = zip(deck(6, 5, { slides: "ppt/s", notes: "ppt/speaker" }));
  const { before, after } = await bothReadings(original, "pptx");
  assert.ok(before.includes(spoken(3)), "the fixture's notes are not reachable in the original");
  assert.equal(after, before, "a deck with its parts in other folders lost them");
});

test("a Word file with photographs in it is sent as its text", async () => {
  const body = Array.from({ length: 40 }, (_, i) => `<w:p><w:r><w:t>Paragraph ${i + 1} of the essay handout.</w:t></w:r></w:p>`).join("");
  const original = zip([
    { name: "[Content_Types].xml", data: xml("<Types/>") },
    { name: "word/media/image1.png", ...picture(3 * MB) },
    { name: "word/document.xml", data: xml(`<w:document><w:body>${body}</w:body></w:document>`) },
    { name: "word/media/image2.png", ...picture(3 * MB) },
    { name: "word/styles.xml", data: xml("<w:styles/>") },
  ], { descriptor: true });
  assert.ok(original.length > 6 * MB);
  const { slim, before, after } = await bothReadings(original, "docx");
  assert.equal(after, before);
  assert.ok(before.includes("Paragraph 40 of the essay handout."));
  assert.ok(slim.size < 16 * 1024, `the slim document is ${slim.size} bytes`);
});

const picked = (name: string, type: string, size: number) => ({ name, type, size }) as File;

test("one big Office file gets past the picker and off the ordinary road", () => {
  for (const name of ["week3.pptx", "essay.docx", "WEEK3.PPTX"]) {
    assert.equal(overUploadLimit([picked(name, "", 6 * MB)], "en"), null, `a 6 MB ${name} is still refused at the picker`);
    assert.equal(readInBrowser([picked(name, "", 6 * MB)]), true, `a 6 MB ${name} is accepted and then POSTed into the edge's 413`);
  }
  // A deck the wire can carry goes exactly as it always did.
  assert.equal(overUploadLimit([picked("week3.pptx", "", 4 * MB)], "en"), null);
  assert.equal(readInBrowser([picked("week3.pptx", "", 4 * MB)]), false, "a 4 MB deck is repacked for nothing");
  assert.equal(readInBrowser([picked("week3.pptx", "", MAX_UPLOAD_BYTES)]), false);
  assert.equal(readInBrowser([picked("week3.pptx", "", MAX_UPLOAD_BYTES + 1)]), true);

  // It has a ceiling, and the refusal names that one.
  assert.deepEqual(overUploadLimit([picked("week3.pptx", "", MAX_PDF_UPLOAD_BYTES + 1)], "en"), {
    kind: "total",
    size: formatMb("en", MAX_PDF_UPLOAD_BYTES + 1, "up"),
    limit: "40.0 MB",
  });

  // Two documents are never one selection, and photos have nothing to slim.
  const wire = formatMb("en", MAX_UPLOAD_BYTES, "down");
  for (const files of [
    [picked("a.pptx", "", 3 * MB), picked("b.pptx", "", 3 * MB)],
    [picked("IMG_1.jpg", "image/jpeg", 3 * MB), picked("IMG_2.jpg", "image/jpeg", 3 * MB)],
  ]) {
    assert.equal(overUploadLimit(files, "en")?.limit, wire);
    assert.equal(readInBrowser(files), false);
  }
});

const t = (key: string, vars?: Record<string, string | number>) => translate("en", key, vars);

/** The route, as far as this file is concerned: the parser run on what arrived. */
const route = (calls: File[]): SendOffice => async (slim) => {
  calls.push(slim);
  const bytes = await bufferOf(slim);
  return { ok: true, data: { text: officeKindOf(slim.name) === "docx" ? extractDocx(bytes) : extractPptx(bytes) } };
};

test("the slim file is what is sent, under the name the student picked", async () => {
  const original = zip(deck(8, 6));
  const calls: File[] = [];
  const r = await readOfficeSlimmed(pptxFile(original, "Week 3 — Photosynthesis.PPTX"), route(calls));
  assert.ok(r.ok, `a 6 MB deck was refused: ${JSON.stringify(r)}`);
  assert.equal(r.data.text, extractPptx(original));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "Week 3 — Photosynthesis.PPTX", "the route is told a different file name");
  assert.ok(calls[0].size <= MAX_UPLOAD_BYTES, "what was sent would not fit the wire");
});

test("the route's own refusal comes back as it was said", async () => {
  const refusal = { ok: false as const, status: 400, error: "no text", code: "doc_no_text", body: null };
  const r = await readOfficeSlimmed(pptxFile(zip(deck(2, 2))), async () => refusal);
  assert.deepEqual(r, refusal);
});

/** What every file this cannot send is told: its name and the wire cap. */
async function refused(file: File, why: string) {
  const calls: File[] = [];
  const r = await readOfficeSlimmed(file, route(calls));
  assert.equal(calls.length, 0, `${why}: something was sent anyway`);
  assert.equal(r.ok, false, `${why}: it was read`);
  if (r.ok) return;
  assert.equal(r.code, "file_too_large", why);
  assert.deepEqual(r.vars, { name: file.name, limit: 4.2 }, why);
  assert.equal(
    apiErrorMessage(r, t, "uploads.failed"),
    en.errors.fileTooLarge.replace("{name}", file.name).replace("{limit}", "4.2"),
  );
}

test("a file that cannot be repacked is refused on its size, with its name", async () => {
  // A renamed .ppt, or a password-protected deck: not a ZIP at all.
  await refused(pptxFile(randomBytes(64 * 1024), "old.pptx"), "not a ZIP");
  await refused(pptxFile(Buffer.alloc(8), "tiny.pptx"), "shorter than an end record");

  // Encrypted entries cannot be copied into something the parser can read.
  await refused(pptxFile(zip(deck(2, 1), { flags: 0x0001 }), "locked.pptx"), "encrypted");

  // ZIP64: the directory's place is in a record this does not read.
  const zip64 = zip(deck(2, 1));
  zip64.writeUInt32LE(0xffffffff, zip64.length - 22 + 16);
  await refused(pptxFile(zip64, "huge.pptx"), "ZIP64 directory offset");
  const zip64Count = zip(deck(2, 1));
  zip64Count.writeUInt16LE(0xffff, zip64Count.length - 22 + 10);
  await refused(pptxFile(zip64Count, "many.pptx"), "ZIP64 entry count");

  // A directory that points past the end of the file it is in.
  const cut = zip(deck(2, 0));
  const dirAt = cut.readUInt32LE(cut.length - 22 + 16);
  cut.writeUInt32LE(cut.length + 10, dirAt + 42);
  await refused(pptxFile(cut, "cut.pptx"), "an entry outside the file");

  // …or an entry that starts inside the file and claims to run past its end: a
  // download that stopped early, with the directory of the file it should
  // have been. Copied, it would be sent as a part that is shorter than it says.
  const short = zip(deck(2, 0));
  const first = short.readUInt32LE(short.length - 22 + 16);
  short.writeUInt32LE(short.length, first + 20);
  await refused(pptxFile(short, "short.pptx"), "an entry running past the end of the file");
});

test("a part the archive holds twice is the one the parser would read", async () => {
  // A file saved over itself by a tool that appends keeps both copies, and the
  // server's reader answers a repeated name with the last one.
  const body = (s: string) => xml(`<w:document><w:body><w:p><w:r><w:t>${s}</w:t></w:r></w:p></w:body></w:document>`);
  const original = zip([
    { name: "word/document.xml", data: body("The draft, before the corrections.") },
    { name: "word/media/image1.png", ...picture(5 * MB) },
    { name: "word/document.xml", data: body("The corrected handout.") },
  ]);
  const { before, after } = await bothReadings(original, "docx");
  assert.equal(before, "The corrected handout.");
  assert.equal(after, before, "the slim file carries the other copy of a repeated part");
});

test("a deck whose text alone is over the wire cap is still refused", async () => {
  // Five megabytes of slide XML that does not compress. Not a deck anyone has,
  // but the cap on what goes on the wire has to hold for it.
  const entries = deck(2, 0);
  entries.push({ name: "ppt/slides/slide99.xml", ...picture(5 * MB) });
  await refused(pptxFile(zip(entries), "dense.pptx"), "slim copy over the wire cap");
});

/**
 * The whole press, through the door /upload uses: `readPdfInBrowser`, the real
 * POST, and a stand-in for the route at the far end of `fetch`.
 */
test("/upload's one door for a big file sends a deck to the Office route", async () => {
  // lib/supabase.ts builds its client as it loads. Pointed at nothing: there is
  // no session here, so it never makes a request, and `fetch` below refuses
  // anything that is not the route.
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:9";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "test";

  const original = zip(deck(8, 6));
  const seen: { url: string; method?: string; file: File }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    assert.equal(url, OFFICE_ROUTE, `the press reached ${url}`);
    const file = (init?.body as FormData).get("file") as File;
    seen.push({ url, method: init?.method, file });
    return Response.json({ text: extractPptx(await bufferOf(file)) });
  }) as typeof fetch;
  try {
    const r = await readPdfInBrowser(pptxFile(original));
    assert.ok(r.ok, `a 6 MB deck was refused at the door: ${JSON.stringify(r)}`);
    assert.equal(r.data.text, extractPptx(original));
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(seen.length, 1);
  assert.equal(seen[0].method, "POST");
  assert.equal(seen[0].file.name, "week3.pptx");
  assert.ok(seen[0].file.size < 64 * 1024, "the pictures were uploaded");
});

test("the repack runs in a browser and posts where /upload posts", () => {
  const lib = withoutComments(src("lib/office-slim.ts"));
  // The parser is the server's: it needs node:zlib, and a client bundle that
  // reaches it does not build.
  assert.doesNotMatch(lib, /from "node:|office-text/, "lib/office-slim.ts reaches a server-only module");
  assert.doesNotMatch(lib, /\bBuffer\b/, "lib/office-slim.ts uses Buffer, which a browser does not have");
  // Loaded on the press, so importing this file builds no Supabase client.
  assert.match(lib, /await import\("\.\/supabase"\)/);
  assert.doesNotMatch(lib, /from "(\.|@\/lib)\/supabase"/);

  const page = withoutComments(src("app/upload/page.tsx"));
  assert.ok(page.includes(`if (kind === "office") return "${OFFICE_ROUTE}";`), "/upload sends a small Office file somewhere else");
  assert.match(
    withoutComments(src("lib/pdf-in-browser.ts")),
    /if \(uploadFileKind\(\[file\]\) === "office"\) return readOfficeSlimmed\(file\);/,
  );
});
