/**
 * Text extraction from .docx and .pptx with no new dependency.
 *
 * Both formats are just ZIP archives of XML, and Node already ships the only
 * hard part (raw DEFLATE, via zlib). A parser for the bits of ZIP that Office
 * actually emits is ~60 lines, which is a better trade than adding mammoth or
 * jszip to the bundle for two file types.
 *
 * Scope on purpose: enough to get studiable text out of lecture slides and
 * essay handouts. Not a document renderer — no styles, images or layout.
 */
import { inflateRawSync } from "node:zlib";

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/**
 * Read a ZIP central directory and inflate the entries we ask for.
 * Returns a lazy map so a 200-slide deck doesn't get fully decompressed when we
 * only want the slide XML.
 */
function readZip(buf: Buffer): Map<string, () => Buffer> {
  // The End of Central Directory record sits at the tail, after a comment of up
  // to 64KB. Scan backwards for its signature.
  let eocd = -1;
  const floor = Math.max(0, buf.length - 66_000);
  for (let i = buf.length - 22; i >= floor; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a valid ZIP archive");

  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16); // start of central directory

  const entries = new Map<string, () => Buffer>();
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN_SIG) break;

    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);

    entries.set(name, () => {
      // Local header: sizes here can be zeroed when a data descriptor is used,
      // so only the variable-length fields are read from it — the sizes come
      // from the central directory, which is always populated.
      const lNameLen = buf.readUInt16LE(localOffset + 26);
      const lExtraLen = buf.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + lNameLen + lExtraLen;
      const raw = buf.subarray(start, start + compressedSize);
      if (method === 0) return Buffer.from(raw); // stored
      if (method === 8) return inflateRawSync(raw); // deflate
      throw new Error(`Unsupported ZIP compression method ${method}`);
    });

    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&"); // last, so "&amp;lt;" doesn't become "<"
}

/**
 * Flatten OOXML markup to text. Paragraph and line-break tags become newlines
 * before every other tag is stripped, which is what keeps bullet lists readable.
 */
function xmlToText(xml: string, paragraphTag: string): string {
  return decodeEntities(
    xml
      .replace(new RegExp(`</${paragraphTag}>`, "g"), "\n")
      .replace(/<(w|a):br\s*\/>/g, "\n")
      .replace(/<w:tab\s*\/>/g, "\t")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractDocx(buf: Buffer): string {
  const zip = readZip(buf);
  const doc = zip.get("word/document.xml");
  if (!doc) throw new Error("This .docx has no document body");
  return xmlToText(doc().toString("utf8"), "w:p");
}

export function extractPptx(buf: Buffer): string {
  const zip = readZip(buf);

  // slide10.xml must not sort before slide2.xml — order by the trailing number.
  const slides = [...zip.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => {
      const num = (s: string) => Number(s.match(/(\d+)\.xml$/)?.[1] ?? 0);
      return num(a) - num(b);
    });
  if (slides.length === 0) throw new Error("This .pptx has no slides");

  const out: string[] = [];
  slides.forEach((name, i) => {
    const text = xmlToText(zip.get(name)!().toString("utf8"), "a:p");
    if (!text) return;
    // Slide numbers give the model (and the student) structure to hang the
    // generated cards on.
    out.push(`Slide ${i + 1}\n${text}`);

    // Speaker notes are often where the actual explanation lives.
    const notesName = `ppt/notesSlides/notesSlide${name.match(/(\d+)\.xml$/)?.[1]}.xml`;
    const notes = zip.get(notesName);
    if (notes) {
      const notesText = xmlToText(notes().toString("utf8"), "a:p")
        // Strip the slide-number placeholder PowerPoint drops into notes.
        .replace(/^\s*\d+\s*$/gm, "")
        .trim();
      if (notesText) out.push(`Notes: ${notesText}`);
    }
  });

  return out.join("\n\n").trim();
}

/** Which extractor, if any, handles this file. Falls back to the extension. */
export function officeKind(mimeType: string, filename: string): "docx" | "pptx" | null {
  const lower = filename.toLowerCase();
  if (mimeType === DOCX_MIME || lower.endsWith(".docx")) return "docx";
  if (mimeType === PPTX_MIME || lower.endsWith(".pptx")) return "pptx";
  return null;
}
