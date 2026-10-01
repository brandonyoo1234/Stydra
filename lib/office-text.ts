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

/**
 * Ceiling on what one archive may inflate to, in total across every entry we
 * touch.
 *
 * DEFLATE routinely hits 1000:1 on repetitive XML, so the route's 25 MB upload
 * cap says nothing about how much memory this costs — a hand-built .docx whose
 * document.xml is one long run of the same character expands to tens of
 * gigabytes, and `inflateRawSync` would take the whole function down with it,
 * synchronously, before anything got a chance to time out.
 *
 * 64 MB is far past any real document: the biggest lecture deck we've seen
 * inflates to under 8 MB of XML, and the text that survives extraction has to
 * fit MAX_NOTES_CHARS (80k) to be usable at all.
 */
const MAX_INFLATED_BYTES = 64 * 1024 * 1024;

/**
 * Raised when an archive tries to inflate past that ceiling. Distinct from a
 * parse failure so the route doesn't tell someone with a genuinely enormous
 * document to re-save it from PowerPoint, which wouldn't help them at all.
 */
export class ArchiveTooLargeError extends Error {
  constructor() {
    super(`Archive inflates past the ${MAX_INFLATED_BYTES / 1024 / 1024} MB extraction limit`);
    this.name = "ArchiveTooLargeError";
  }
}

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/**
 * Read a ZIP central directory and inflate the entries we ask for.
 * Returns a lazy map so a 200-slide deck doesn't get fully decompressed when we
 * only want the slide XML.
 */
function readZip(buf: Buffer): Map<string, () => Buffer> {
  // Shared across every entry in this archive, not per entry: a bomb split over
  // 200 slides is the same attack as one big slide.
  let budget = MAX_INFLATED_BYTES;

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
      // Spent budget is the same answer as a bomb, and it has to be checked
      // before zlib sees it: maxOutputLength rejects 0 with a RangeError, which
      // would surface as an unexplained 500 instead of "this file is too large".
      if (budget <= 0) throw new ArchiveTooLargeError();
      let out: Buffer;
      if (method === 0) {
        // Stored can't exceed the file itself, but it still spends the budget,
        // so it can't be allowed to overdraw it either.
        if (raw.length > budget) throw new ArchiveTooLargeError();
        out = Buffer.from(raw);
      } else if (method === 8) {
        // zlib throws ERR_BUFFER_TOO_LARGE the moment output passes the limit,
        // so a bomb costs `budget` bytes rather than everything it wanted.
        try {
          out = inflateRawSync(raw, { maxOutputLength: budget });
        } catch (err) {
          if ((err as NodeJS.ErrnoException)?.code === "ERR_BUFFER_TOO_LARGE") {
            throw new ArchiveTooLargeError();
          }
          throw err;
        }
      } else {
        throw new Error(`Unsupported ZIP compression method ${method}`);
      }
      budget -= out.length;
      return out;
    });

    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/**
 * A numeric character reference, or the text of one that names no character.
 *
 * `String.fromCodePoint` throws a RangeError above 0x10FFFF, and `&#99999999;`
 * is four keystrokes. Uncaught here it unwinds the whole extraction, and the
 * route above catches everything the parse throws and answers with one
 * message — so a student whose deck came out of a converter that emits a bad
 * entity is told their .docx is a renamed .doc and loses the upload, over one
 * character every other reader on their machine renders as nothing.
 *
 * Left as written when it can't be read, rather than dropped or replaced. The
 * document still says what it said; `&#99999999;` sits in the text where the
 * character would have been, which is what Word does with it too.
 *
 * Zero is out with the rest. `fromCodePoint(0)` doesn't throw — it returns a
 * NUL byte, which XML has no character for and which Postgres refuses in a
 * text column, so it is the one value here that fails somewhere further away
 * than this file.
 */
function codePoint(digits: string, radix: number, raw: string): string {
  const n = parseInt(digits, radix);
  return n >= 1 && n <= 0x10ffff ? String.fromCodePoint(n) : raw;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (raw, d: string) => codePoint(d, 10, raw))
    .replace(/&#x([0-9a-fA-F]+);/g, (raw, h: string) => codePoint(h, 16, raw))
    .replace(/&amp;/g, "&"); // last, so "&amp;lt;" doesn't become "<"
}

/*
 * The scans below replace regular expressions that were correct and quadratic.
 *
 * A pattern such as `[ \t]+\n` is tried from every position in turn, and from
 * each one it reads to the end of the run before finding out there is no
 * newline there. On a run of N spaces that is N²/2 steps: 80,000 spaces in one
 * `<w:t>` — a few hundred bytes zipped — held this function for minutes, on a
 * route any signed-in account can post to, where the platform's timeout is the
 * only thing that ends it. The same shape was in the tag strip (a part ending
 * in `<` that never closes), the slide-number strip in speaker notes (a run of
 * line breaks), the relationship reader and both slide-list patterns.
 *
 * Each scan gives exactly the string its pattern gave, on every input, and
 * moves forward only. tests/office-text-linear.test.ts keeps the old patterns
 * as the oracle and compares the two on a table of edge cases and on generated
 * strings, so a change here that alters one character of output goes red.
 */

/** `s.replace(/[ \t]+\n/g, "\n")`: blanks that sit directly before a newline. */
export function stripBlanksBeforeNewlines(s: string): string {
  const out: string[] = [];
  let from = 0;
  for (let nl = s.indexOf("\n"); nl !== -1; nl = s.indexOf("\n", nl + 1)) {
    let end = nl;
    while (end > from) {
      const c = s.charCodeAt(end - 1);
      if (c !== 0x20 && c !== 0x09) break;
      end--;
    }
    out.push(s.slice(from, end));
    from = nl;
  }
  out.push(s.slice(from));
  return out.join("");
}

/** `s.replace(/<[^>]+>/g, "")`: every tag, and nothing that isn't closed. */
export function stripTags(s: string): string {
  const out: string[] = [];
  let from = 0;
  let lt = s.indexOf("<");
  while (lt !== -1) {
    const gt = s.indexOf(">", lt + 1);
    // No `>` left anywhere: nothing from here on is a tag, however many `<`.
    if (gt === -1) break;
    if (gt === lt + 1) {
      // `<>` has nothing between the brackets, and the pattern asks for one
      // character at least, so both stay as text.
      lt = s.indexOf("<", lt + 1);
      continue;
    }
    out.push(s.slice(from, lt));
    from = gt + 1;
    lt = s.indexOf("<", from);
  }
  out.push(s.slice(from));
  return out.join("");
}

/** What `\s` matches, by code unit. */
function isSpace(c: number): boolean {
  return (
    (c >= 0x09 && c <= 0x0d) ||
    c === 0x20 ||
    c === 0xa0 ||
    c === 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 ||
    c === 0x2029 ||
    c === 0x202f ||
    c === 0x205f ||
    c === 0x3000 ||
    c === 0xfeff
  );
}

/** Where `^` and `$` see a line end under the `m` flag. */
function isLineEnd(c: number): boolean {
  return c === 0x0a || c === 0x0d || c === 0x2028 || c === 0x2029;
}

function isDigit(c: number): boolean {
  return c >= 0x30 && c <= 0x39;
}

/** What `\w` matches — the other side of a `\b` after a tag name. */
function isWord(c: number): boolean {
  return (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || c === 0x5f;
}

/**
 * `s.replace(/^\s*\d+\s*$/gm, "")`: a line holding a number and nothing else.
 *
 * `\s` includes the line breaks, so the pattern's match is not one line: it
 * starts at a line start, takes whatever whitespace follows (blank lines
 * included), the digits, and then whitespace up to the last line end it can
 * stop in front of. That is reproduced here rather than tidied.
 */
export function dropNumberOnlyLines(s: string): string {
  const n = s.length;
  const out: string[] = [];
  let from = 0;
  let p = 0; // a line start
  while (p < n) {
    let q = p;
    while (q < n && isSpace(s.charCodeAt(q))) q++;
    let d = q;
    while (d < n && isDigit(s.charCodeAt(d))) d++;
    let end = -1;
    if (d > q) {
      let r = d;
      while (r < n && isSpace(s.charCodeAt(r))) r++;
      if (r === n) end = n;
      else {
        let e = r - 1;
        while (e >= d && !isLineEnd(s.charCodeAt(e))) e--;
        if (e >= d) end = e;
      }
    }
    if (end !== -1) {
      out.push(s.slice(from, p));
      from = end;
      if (end >= n) break;
      // The match stopped in front of a line end. That position is itself a
      // line start when the character before it is one too.
      p = isLineEnd(s.charCodeAt(end - 1)) ? end : end + 1;
      continue;
    }
    // No match from this line start, and none from any line start inside the
    // whitespace just read — each would read the same whitespace to the same
    // place. The next candidate is the line after the one `q` is on.
    let t = q;
    while (t < n && !isLineEnd(s.charCodeAt(t))) t++;
    p = t + 1;
  }
  out.push(s.slice(from));
  return out.join("");
}

/** Every match of `/<Relationship\b[^>]*>/g`, in order. */
export function relationshipTags(xml: string): string[] {
  const NAME = "<Relationship";
  const tags: string[] = [];
  let i = xml.indexOf(NAME);
  while (i !== -1) {
    const after = i + NAME.length;
    if (after < xml.length && isWord(xml.charCodeAt(after))) {
      // `<Relationships`, the wrapper.
      i = xml.indexOf(NAME, i + 1);
      continue;
    }
    const gt = xml.indexOf(">", after);
    if (gt === -1) break;
    tags.push(xml.slice(i, gt + 1));
    i = xml.indexOf(NAME, gt + 1);
  }
  return tags;
}

/** Group 1 of `/<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>/`, or undefined. */
export function slideIdList(xml: string): string | undefined {
  const NAME = "<p:sldIdLst";
  let i = xml.indexOf(NAME);
  while (i !== -1) {
    const after = i + NAME.length;
    if (after < xml.length && isWord(xml.charCodeAt(after))) {
      i = xml.indexOf(NAME, i + 1);
      continue;
    }
    // If either end is missing for this opening tag it is missing for every
    // later one as well, so there is nothing to go back and retry.
    const gt = xml.indexOf(">", after);
    if (gt === -1) return undefined;
    const close = xml.indexOf("</p:sldIdLst>", gt + 1);
    return close === -1 ? undefined : xml.slice(gt + 1, close);
  }
  return undefined;
}

/**
 * Group 1 of every match of `/<p:sldId\b[^>]*\sr:id="([^"]*)"/g`, in order.
 *
 * The pattern is greedy, so inside one tag it takes the *last* `r:id="` that
 * has whitespace before it and a closing quote somewhere after it.
 */
export function slideRelIds(list: string): string[] {
  const NAME = "<p:sldId";
  const ATTR = 'r:id="';
  const ids: string[] = [];
  let i = list.indexOf(NAME);
  while (i !== -1) {
    const after = i + NAME.length;
    if (after < list.length && isWord(list.charCodeAt(after))) {
      i = list.indexOf(NAME, i + 1);
      continue;
    }
    const gt = list.indexOf(">", after);
    const bound = gt === -1 ? list.length : gt;
    const inside = list.slice(after, bound);

    let matchEnd = -1;
    for (let a = inside.lastIndexOf(ATTR); a > 0; a = inside.lastIndexOf(ATTR, a - 1)) {
      if (!isSpace(inside.charCodeAt(a - 1))) continue;
      const valueStart = after + a + ATTR.length;
      const quote = list.indexOf('"', valueStart);
      // No closing quote for this one. An earlier `r:id="` still closes — on
      // this one's own quote — so keep looking backwards.
      if (quote === -1) continue;
      ids.push(list.slice(valueStart, quote));
      matchEnd = quote + 1;
      break;
    }

    if (matchEnd !== -1) i = list.indexOf(NAME, matchEnd);
    // Nothing in this tag, so nothing for any `<p:sldId` nested inside it:
    // each of those would search a part of the stretch just searched.
    else i = gt === -1 ? -1 : list.indexOf(NAME, gt + 1);
  }
  return ids;
}

/** `name.replace(/([^/]+)$/, "_rels/$1.rels")`: the part's relationships part. */
export function relsPartOf(name: string): string {
  const cut = name.lastIndexOf("/") + 1;
  // A name ending in `/` (or an empty one) has no last segment to rewrite.
  if (cut === name.length) return name;
  return `${name.slice(0, cut)}_rels/${name.slice(cut)}.rels`;
}

/**
 * Flatten OOXML markup to text. Paragraph and line-break tags become newlines
 * before every other tag is stripped, which is what keeps bullet lists readable.
 */
function xmlToText(xml: string, paragraphTag: string): string {
  const text = decodeEntities(
    stripTags(
      xml
        .replace(new RegExp(`</${paragraphTag}>`, "g"), "\n")
        .replace(/<(w|a):br\s*\/>/g, "\n")
        .replace(/<w:tab\s*\/>/g, "\t"),
    ),
  );
  return stripBlanksBeforeNewlines(text)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Where a relationship's `Target` points, as a path into the archive.
 *
 * A Target is resolved against the folder the *declaring* part lives in, so a
 * slide's notes are written `../notesSlides/notesSlide7.xml` and a package can
 * also write it rooted, as `/ppt/notesSlides/notesSlide7.xml`. Both are ordinary
 * OOXML; neither is a string that can be compared to a ZIP entry name until the
 * `..` segments have been walked.
 */
function resolvePart(fromPart: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const segs = fromPart.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") segs.pop();
    else segs.push(seg);
  }
  return segs.join("/");
}

const NOTES_REL = "/notesSlide";

/**
 * The notes part belonging to a slide — the one the slide itself points at.
 *
 * This used to be `notesSlide${n}.xml` for `slide${n}.xml`, and that convention
 * is not one PowerPoint keeps. Notes parts are numbered in the order they are
 * *created*, slides in the order they are added, and the two diverge the moment
 * a deck has notes on some slides and not others: type notes on slide 8 first
 * and they are written to `notesSlide1.xml`. The mapping is carried in
 * `ppt/slides/_rels/slideN.xml.rels`, which is the only place it exists.
 *
 * What the guess cost is not a missing note. It is a note printed under the
 * wrong heading: "Slide 3 … Notes: <the lecturer's explanation of slide 8>",
 * handed to the model as the explanation of slide 3, and turned into flashcards
 * that attach a real sentence from the lecture to the wrong material. A student
 * revising from those cards has no way to see it — every word is genuinely from
 * their deck — and the slides that owned those notes came out bare.
 *
 * No relationship means no notes. A slide part always has a rels part (it has
 * to name its layout), so "the rels don't mention a notesSlide" is the package
 * saying this slide has none, and is worth more than a filename that happens to
 * match.
 */
function notesPartFor(zip: Map<string, () => Buffer>, slideName: string): string | null {
  const rels = zip.get(relsPartOf(slideName));
  if (!rels) return null;
  for (const tag of relationshipTags(rels().toString("utf8"))) {
    const type = /\bType="([^"]*)"/.exec(tag)?.[1];
    const target = /\bTarget="([^"]*)"/.exec(tag)?.[1];
    if (!type || !target || !type.endsWith(NOTES_REL)) continue;
    // An external target is a URL, not a part in this archive.
    if (/\bTargetMode="External"/.test(tag)) continue;
    return resolvePart(slideName, decodeEntities(target));
  }
  return null;
}

export function extractDocx(buf: Buffer): string {
  const zip = readZip(buf);
  const doc = zip.get("word/document.xml");
  if (!doc) throw new Error("This .docx has no document body");
  return xmlToText(doc().toString("utf8"), "w:p");
}

const SLIDE_REL = "/slide";

/**
 * The slides of the deck, in the order the deck presents them.
 *
 * `ppt/presentation.xml` carries a `<p:sldIdLst>` — the running order — and
 * each entry names a slide part by relationship id rather than by file name.
 * That indirection is the whole point: part names are assigned when a slide is
 * *created* and never reassigned, so dragging slide 9 to the front in the
 * thumbnail pane, or building a deck with Reuse Slides, leaves the archive
 * holding `slide9.xml` at position 1. Ordering by the trailing number replays
 * the order the slides were authored in, which is not the order anyone is
 * taught in.
 *
 * A part the list does not name is not in the deck. PowerPoint usually removes
 * a deleted slide's part, but a file that has been through a converter, a
 * repair, or a merge can keep one, and reading it would put a slide in front of
 * a student that their deck does not contain.
 *
 * Returns null when the presentation part or its relationships are missing —
 * some exporters write neither — so the caller can fall back to the file names,
 * which is a guess, but the only one left.
 */
function slidesInPresentedOrder(zip: Map<string, () => Buffer>): string[] | null {
  const pres = zip.get("ppt/presentation.xml");
  const rels = zip.get("ppt/_rels/presentation.xml.rels");
  if (!pres || !rels) return null;

  const list = slideIdList(pres().toString("utf8"));
  if (!list) return null;

  const partOfId = new Map<string, string>();
  for (const tag of relationshipTags(rels().toString("utf8"))) {
    const id = /\bId="([^"]*)"/.exec(tag)?.[1];
    const type = /\bType="([^"]*)"/.exec(tag)?.[1];
    const target = /\bTarget="([^"]*)"/.exec(tag)?.[1];
    // `/slide` and not `/slideLayout`, `/slideMaster` or `/notesSlide`.
    if (!id || !type || !target || !type.endsWith(SLIDE_REL)) continue;
    // An external target is a URL, not a part in this archive.
    if (/\bTargetMode="External"/.test(tag)) continue;
    partOfId.set(id, resolvePart("ppt/presentation.xml", decodeEntities(target)));
  }

  const ordered: string[] = [];
  for (const rid of slideRelIds(list)) {
    const part = partOfId.get(decodeEntities(rid));
    // A listed slide whose part is missing from the archive is a hole in the
    // file, not a slide — and counting it would shift every number after it.
    if (part !== undefined && zip.has(part) && !ordered.includes(part)) ordered.push(part);
  }
  return ordered.length > 0 ? ordered : null;
}

export function extractPptx(buf: Buffer): string {
  const zip = readZip(buf);

  // slide10.xml must not sort before slide2.xml — order by the trailing number.
  const byFileName = [...zip.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => {
      const num = (s: string) => Number(s.match(/(\d+)\.xml$/)?.[1] ?? 0);
      return num(a) - num(b);
    });
  // …but the file names are only the fallback. See `slidesInPresentedOrder`.
  const slides = slidesInPresentedOrder(zip) ?? byFileName;
  if (slides.length === 0) throw new Error("This .pptx has no slides");

  const out: string[] = [];
  slides.forEach((name, i) => {
    const text = xmlToText(zip.get(name)!().toString("utf8"), "a:p");

    // Speaker notes are often where the actual explanation lives — so which
    // slide they belong to is read from the slide's own relationships rather
    // than guessed from the file number. See `notesPartFor`.
    const notesName = notesPartFor(zip, name);
    const notes = notesName ? zip.get(notesName) : undefined;
    const notesText = notes
      ? // Strip the slide-number placeholder PowerPoint drops into notes.
        dropNumberOnlyLines(xmlToText(notes().toString("utf8"), "a:p")).trim()
      : "";

    // Read both before deciding to drop the slide. A slide can be a diagram, a
    // photograph, a chart pasted from a paper — nothing on it that renders as
    // text — while the lecturer's whole account of it sits underneath in the
    // notes. Skipping the slide for having no body took those words out of the
    // upload too, and nothing downstream can tell the difference between a deck
    // whose author said nothing about a slide and one whose explanation was
    // dropped on the way in: the cards simply come back without it, and the
    // student revises from a deck missing the part that was explained to them.
    if (!text && !notesText) return;

    // Slide numbers give the model (and the student) structure to hang the
    // generated cards on.
    out.push(text ? `Slide ${i + 1}\n${text}` : `Slide ${i + 1}`);
    if (notesText) out.push(`Notes: ${notesText}`);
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
