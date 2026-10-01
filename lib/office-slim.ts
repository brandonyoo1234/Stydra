/**
 * A PowerPoint or Word file too big to send, sent without its pictures.
 *
 * A .pptx and a .docx are ZIP archives, and what makes one big is never the
 * words. A lecture deck with a photograph on every other slide is 6 or 20 MB;
 * the slide XML inside it — everything lib/office-text.ts reads — is a few
 * hundred KB. /upload measured the whole file against MAX_UPLOAD_BYTES, about
 * 4.2 MB, and answered "split it into smaller files", which is not something
 * anyone can do to a PowerPoint on a phone.
 *
 * So the file is repacked where it already is. This reads the archive's central
 * directory — the index at its tail, a few KB — and writes a new archive
 * holding only the XML parts, each one's compressed bytes copied as they stand.
 * Nothing is inflated, so nothing here needs a decompressor, and the pictures
 * are never read at all: the copy is a `Blob` made of slices of the original
 * `File`, which the browser streams from disk when the upload starts. A 40 MB
 * deck costs this the directory and thirty bytes per part it keeps.
 *
 * The small archive then goes to /api/extract-doc exactly as a small file
 * would. The server's parser stays the only reader of Office text; this file
 * decides which bytes it is shown and nothing about what they say.
 * tests/office-slim.test.ts holds the two to the same answer — the text the
 * route extracts from the slim file is the text it extracts from the original.
 *
 * Which selections come here is `readInBrowser` in lib/upload-limits.ts.
 */
import { readApi, type ApiResult } from "./api-response";
import { UPLOAD_DEADLINE_MS, fetchWithDeadline } from "./fetch-deadline";
import type { ExtractedText } from "./pdf-in-browser";
import { MAX_UPLOAD_BYTES, megabytes } from "./upload-limits";

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

/** The End of Central Directory record with no comment after it. */
const EOCD_BYTES = 22;

/**
 * How far back from the end the directory's end record can sit: its 22 bytes
 * behind a comment of up to 64 KB. The same window lib/office-text.ts scans,
 * so the two find the same record in the same file.
 */
const EOCD_WINDOW = 66_000;

/**
 * The most directory this will read into memory. A real deck's is a few KB —
 * about a hundred bytes per part — so this is two orders of magnitude of room,
 * and a file claiming more is not a document.
 */
const MAX_DIRECTORY_BYTES = 8 * 1024 * 1024;

/** What a 32-bit ZIP field holds when the real value is in a ZIP64 record. */
const ZIP64 = 0xffffffff;

/** Bit 0: the entry's bytes are encrypted. */
const FLAG_ENCRYPTED = 0x0001;
/** Bit 3: sizes follow the data in a descriptor instead of sitting in the header. */
const FLAG_DESCRIPTOR = 0x0008;

/** Where the slim archive goes — the route /upload sends every Office file to. */
export const OFFICE_ROUTE = "/api/extract-doc";

export type OfficeKind = "docx" | "pptx";

/**
 * Which of the two this is, from its name — the only thing /upload's own rule
 * (lib/upload-file-kind.ts) recognises an Office file by.
 */
export function officeKindOf(name: string): OfficeKind {
  return /\.docx$/i.test(name) ? "docx" : "pptx";
}

/**
 * Whether the server's parser could ever read this part.
 *
 * A Word file is one part: `extractDocx` reads `word/document.xml` and nothing
 * else. The two package parts ride along so what is sent is still a package.
 *
 * A deck is every XML and relationship part, not a list of folders. The parser
 * finds slides through `ppt/_rels/presentation.xml.rels` and each slide's notes
 * through that slide's own relationships, and a relationship can name any path
 * in the archive — `ppt/slides/` and `ppt/notesSlides/` are a habit of
 * PowerPoint's, not a rule of the format. Those targets are compressed, so they
 * cannot be followed here without inflating; keeping every part that could be
 * one is what makes the copy safe for a deck written by something else. It
 * costs the layouts and themes, which are tens of KB. What is left behind is
 * everything that is not XML: the pictures, video, fonts and embedded
 * spreadsheets that were the megabytes.
 */
function parserReads(kind: OfficeKind, name: string): boolean {
  if (kind === "docx") {
    return name === "word/document.xml" || name === "[Content_Types].xml" || name === "_rels/.rels";
  }
  return /\.(xml|rels)$/i.test(name);
}

type Part = {
  /** The entry's 46 fixed bytes in the central directory, as the file has them. */
  fixed: Uint8Array<ArrayBuffer>;
  nameBytes: Uint8Array<ArrayBuffer>;
  flags: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
};

async function bytesOf(file: Blob, from: number, to: number): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await file.slice(from, to).arrayBuffer());
}

const view = (b: Uint8Array<ArrayBuffer>) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/**
 * The parts to keep, read from the central directory, or null when this is not
 * an archive this can repack.
 *
 * Walked the way lib/office-text.ts walks it — the last end record in the
 * window, the entry count it states, stop at the first thing that is not an
 * entry, a repeated name answered by its last entry — because the copy has to
 * hold what that parser would have found, not what a stricter reader would.
 */
async function partsToKeep(file: Blob, kind: OfficeKind): Promise<Part[] | null> {
  if (file.size < EOCD_BYTES) return null;
  const tailAt = Math.max(0, file.size - EOCD_WINDOW);
  const tail = await bytesOf(file, tailAt, file.size);
  const tv = view(tail);
  let eocd = -1;
  for (let i = tail.length - EOCD_BYTES; i >= 0; i--) {
    if (tv.getUint32(i, true) === EOCD_SIG) { eocd = i; break; }
  }
  // No end record: not a ZIP. A password-protected Office file lands here too
  // — it is an OLE container with the package encrypted inside it.
  if (eocd < 0) return null;

  const count = tv.getUint16(eocd + 10, true);
  const dirAt = tv.getUint32(eocd + 16, true);
  const dirEnd = tailAt + eocd;
  // ZIP64 keeps the real numbers in records this does not read. Office writes
  // them only past 4 GB or 65,535 parts, neither of which is a document.
  if (count === 0xffff || dirAt === ZIP64) return null;
  if (dirAt > dirEnd || dirEnd - dirAt > MAX_DIRECTORY_BYTES) return null;

  const dir = await bytesOf(file, dirAt, dirEnd);
  const dv = view(dir);
  const names = new TextDecoder();
  const found = new Map<string, Part>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > dir.length || dv.getUint32(p, true) !== CEN_SIG) break;
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    if (p + 46 + nameLen > dir.length) break;
    const nameBytes = dir.slice(p + 46, p + 46 + nameLen);
    found.set(names.decode(nameBytes), {
      fixed: dir.slice(p, p + 46),
      nameBytes,
      flags: dv.getUint16(p + 8, true),
      compressedSize: dv.getUint32(p + 20, true),
      uncompressedSize: dv.getUint32(p + 24, true),
      localOffset: dv.getUint32(p + 42, true),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }

  const keep: Part[] = [];
  for (const [name, part] of found) {
    if (!parserReads(kind, name)) continue;
    // Bytes that cannot be copied as they stand: encrypted ones mean nothing to
    // the parser, and a ZIP64 entry's size and place are not in these fields.
    if (part.flags & FLAG_ENCRYPTED) return null;
    if (part.compressedSize === ZIP64 || part.uncompressedSize === ZIP64 || part.localOffset === ZIP64) return null;
    keep.push(part);
  }
  return keep;
}

/**
 * The same document with only its XML in it, or null when it cannot be made.
 *
 * Null is "this is not an archive this can repack" — not a ZIP, ZIP64,
 * encrypted, or cut short — and the caller answers it with the size refusal
 * the file would have met anyway. A file that cannot be read at all throws,
 * as `File.arrayBuffer()` does, and takes the screen's "couldn't read that
 * file".
 *
 * Each kept entry is written with a fresh local header carrying the sizes and
 * checksum from the central directory. PowerPoint on a Mac and most exporters
 * that stream their output leave those fields zero in the local header and put
 * the real ones in a descriptor after the data (flag bit 3); the directory
 * always has them, so the copy states them up front, clears the bit, and leaves
 * the descriptor behind with the pictures.
 */
export async function slimOffice(file: Blob, kind: OfficeKind): Promise<Blob | null> {
  const keep = await partsToKeep(file, kind);
  if (keep === null) return null;

  // Where each part's bytes start is only in its local header: the name and
  // extra field there are their own lengths, not the directory's.
  const heads = await Promise.all(keep.map((part) => bytesOf(file, part.localOffset, part.localOffset + 30)));

  const out: BlobPart[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  for (const [i, part] of keep.entries()) {
    const head = heads[i];
    if (head.length < 30 || view(head).getUint32(0, true) !== LOCAL_SIG) return null;
    const dataAt = part.localOffset + 30 + view(head).getUint16(26, true) + view(head).getUint16(28, true);
    if (dataAt + part.compressedSize > file.size) return null;

    const flags = part.flags & ~FLAG_DESCRIPTOR;
    const local = new Uint8Array(30);
    const lv = view(local);
    lv.setUint32(0, LOCAL_SIG, true);
    // Version, method, time, date, checksum and both sizes sit in the same
    // order in both headers: directory bytes 6–29 are local bytes 4–27.
    local.set(part.fixed.subarray(6, 30), 4);
    lv.setUint16(6, flags, true);
    lv.setUint16(28, 0, true); // no extra field
    out.push(local, part.nameBytes, file.slice(dataAt, dataAt + part.compressedSize));

    const entry = part.fixed.slice();
    const ev = view(entry);
    ev.setUint16(8, flags, true);
    ev.setUint16(30, 0, true); // no extra field
    ev.setUint16(32, 0, true); // no comment
    ev.setUint16(34, 0, true); // one disk
    ev.setUint32(42, at, true);
    directory.push(entry, part.nameBytes);

    at += 30 + part.nameBytes.length + part.compressedSize;
  }

  const directoryBytes = directory.reduce((n, b) => n + b.length, 0);
  const end = new Uint8Array(EOCD_BYTES);
  const nv = view(end);
  nv.setUint32(0, EOCD_SIG, true);
  nv.setUint16(8, keep.length, true);
  nv.setUint16(10, keep.length, true);
  nv.setUint32(12, directoryBytes, true);
  nv.setUint32(16, at, true);

  return new Blob([...out, ...directory, end], { type: file.type });
}

/** How the slim file reaches the route. Swapped out by the tests. */
export type SendOffice = (slim: File) => Promise<ApiResult<ExtractedText>>;

/**
 * The POST /upload makes for a small Office file, made for the slim one.
 *
 * `./supabase` is loaded on the press: it builds the browser's Supabase client
 * as it loads, and lib/pdf-in-browser.ts — which imports this file — is also
 * read by tests that have no project to build one for. On /upload the module is
 * already in memory, so the import costs nothing there.
 */
const postToRoute: SendOffice = async (slim) => {
  const { getAuthHeaders } = await import("./supabase");
  const body = new FormData();
  body.append("file", slim);
  const res = await fetchWithDeadline(
    OFFICE_ROUTE,
    { method: "POST", headers: await getAuthHeaders(), body },
    { ms: UPLOAD_DEADLINE_MS },
  );
  return readApi<ExtractedText>(res);
};

/**
 * The text of an Office file too big to send, or the refusal it has earned.
 *
 * The route's answer comes back untouched — its text, or its own sentence for
 * a deck with no text in it or a file it cannot parse — so /upload does with it
 * exactly what it does for a file that was small to begin with.
 *
 * Two files still cannot go: one this cannot repack, and one whose XML alone
 * is over the wire cap. Both get the refusal that names the file and the cap,
 * which is a true sentence about each of them.
 */
export async function readOfficeSlimmed(
  file: File,
  send: SendOffice = postToRoute,
): Promise<ApiResult<ExtractedText>> {
  const slim = await slimOffice(file, officeKindOf(file.name));
  if (slim === null || slim.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      status: 413,
      error: null,
      code: "file_too_large",
      vars: { name: file.name, limit: megabytes(MAX_UPLOAD_BYTES, "down") },
      body: null,
    };
  }
  // Under its own name, because the route tells a deck from a document by it
  // and quotes it back in a refusal.
  return send(new File([slim], file.name, { type: file.type }));
}
