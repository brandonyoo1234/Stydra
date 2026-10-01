/**
 * The hostile archives for office-text-linear.test.ts, and the process that
 * reads one of them.
 *
 * It is a separate process because the thing under test is a function that,
 * when it regresses, does not return: the quadratic patterns these files are
 * built against took minutes at these sizes. A test that calls the extractor
 * in its own process can only fail by hanging the suite. Here the parent sets
 * a deadline, kills the child at it, and reports that — so a regression is a
 * red line after a few seconds rather than a CI job that times out with no
 * name attached.
 *
 * Run as `node --import tsx tests/office-text-linear.child.ts <case> <n>`; it
 * prints one line of JSON: how long the extraction alone took, and what came
 * back. Not a `*.test.ts`, so `npm test` does not pick it up as a suite.
 */
import { deflateRawSync, crc32 } from "node:zlib";
import { extractDocx, extractPptx } from "../lib/office-text";

export type Entry = { name: string; data: Buffer };

/** A ZIP with a real central directory — what readZip actually parses. */
export function zip(entries: Entry[]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const body = deflateRawSync(data);
    const sum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, body);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(8, 10);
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

export const docx = (body: string) =>
  zip([{ name: "word/document.xml", data: xml(`<w:document><w:body>${body}</w:body></w:document>`) }]);

export const slide = (text: string) => xml(`<p:sld><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sld>`);

const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const ONE_SLIDE_LIST = `<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`;

/**
 * One archive per pattern that used to be quadratic. `n` is the length of the
 * run; every one of these is a few kilobytes on the wire.
 */
export const CASES: Record<string, (n: number) => { kind: "docx" | "pptx"; file: Buffer }> = {
  // `[ \t]+\n` — a preserved run of spaces with no newline after it.
  spaces: (n) => ({
    kind: "docx",
    file: docx(`<w:p><w:r><w:t xml:space="preserve">${" ".repeat(n)}x</w:t></w:r></w:p>`),
  }),
  // `<[^>]+>` — `<` after the last `>` in the part, so none of them closes.
  unclosedTags: (n) => ({
    kind: "docx",
    file: zip([{ name: "word/document.xml", data: xml(`<w:document><w:p><w:t>x</w:t></w:p></w:document>${"<a ".repeat(n)}`) }]),
  }),
  // `^\s*\d+\s*$` with `m` — every carriage return is a line start, and `\s*`
  // reads the rest of the run from each.
  notesLineBreaks: (n) => ({
    kind: "pptx",
    file: zip([
      { name: "ppt/slides/slide1.xml", data: slide("x") },
      {
        name: "ppt/slides/_rels/slide1.xml.rels",
        data: xml(`<Relationships><Relationship Id="r1" Type="${REL}/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>`),
      },
      { name: "ppt/notesSlides/notesSlide1.xml", data: xml(`<p:notes><a:p><a:r><a:t>a${"\r".repeat(n)}b</a:t></a:r></a:p></p:notes>`) },
    ]),
  }),
  // `<Relationship\b[^>]*>` — opening tags that never close, in a slide's rels.
  slideRels: (n) => ({
    kind: "pptx",
    file: zip([
      { name: "ppt/slides/slide1.xml", data: slide("x") },
      { name: "ppt/slides/_rels/slide1.xml.rels", data: xml("<Relationship ".repeat(n)) },
    ]),
  }),
  // The same pattern, in the presentation's rels.
  presentationRels: (n) => ({
    kind: "pptx",
    file: zip([
      { name: "ppt/slides/slide1.xml", data: slide("x") },
      { name: "ppt/presentation.xml", data: xml(ONE_SLIDE_LIST) },
      { name: "ppt/_rels/presentation.xml.rels", data: xml("<Relationship ".repeat(n)) },
    ]),
  }),
  // `<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>` — lists that open and never close.
  slideListOpen: (n) => ({
    kind: "pptx",
    file: zip([
      { name: "ppt/slides/slide1.xml", data: slide("x") },
      { name: "ppt/presentation.xml", data: xml("<p:sldIdLst>".repeat(n)) },
      { name: "ppt/_rels/presentation.xml.rels", data: xml("<Relationships/>") },
    ]),
  }),
  // `<p:sldId\b[^>]*\sr:id="([^"]*)"` — entries with no r:id and no `>`.
  slideListEntries: (n) => ({
    kind: "pptx",
    file: zip([
      { name: "ppt/slides/slide1.xml", data: slide("x") },
      { name: "ppt/presentation.xml", data: xml(`<p:sldIdLst>${"<p:sldId ".repeat(n)}</p:sldIdLst>`) },
      { name: "ppt/_rels/presentation.xml.rels", data: xml("<Relationships/>") },
    ]),
  }),
  // `([^/]+)$` — a part name whose first segment is as long as a ZIP allows.
  // The name-length field is sixteen bits, so `n` is capped rather than obeyed.
  longPartName: (n) => {
    const name = `${"a".repeat(Math.min(n, 60_000))}/s.xml`;
    return {
      kind: "pptx",
      file: zip([
        { name, data: slide("x") },
        { name: "ppt/presentation.xml", data: xml(ONE_SLIDE_LIST) },
        {
          name: "ppt/_rels/presentation.xml.rels",
          data: xml(`<Relationships><Relationship Id="rId1" Type="${REL}/slide" Target="/${name}"/></Relationships>`),
        },
      ]),
    };
  },
};

if (process.argv[1]?.endsWith("office-text-linear.child.ts")) {
  const [, , name, size] = process.argv;
  const { kind, file } = CASES[name](Number(size));
  const started = performance.now();
  const text = kind === "docx" ? extractDocx(file) : extractPptx(file);
  const ms = performance.now() - started;
  process.stdout.write(JSON.stringify({ ms, text: text.length > 200 ? `${text.length} chars` : text }) + "\n");
}
