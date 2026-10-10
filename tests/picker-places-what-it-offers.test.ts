/**
 * A picker is a promise. Everything /upload's file dialog offers, /upload has
 * to be able to take.
 *
 * The offer and the answer were kept in two different files. `app/upload/page
 * .tsx` built its `accept` string by hand — `".pdf"`, then the Office
 * extensions, then the image media types — while `lib/upload-file-kind.ts`, the
 * one thing asked what a selection actually is, had never heard of `.pdf` at
 * all. It recognised a PDF by `file.type === "application/pdf"` and by nothing
 * else, though the very same file already matched the Office formats on their
 * extension, with a comment above it saying why: browsers are inconsistent
 * about the type they report, and Windows often reports none.
 *
 * `file.type` is not the file. It is whatever the operating system's type
 * database volunteered — empty on a machine with no PDF reader registered,
 * empty for a drag out of an application that supplies no type, and
 * `application/octet-stream` from a good deal of software that knows it is
 * handing over bytes and nothing more. A student in that position picked
 * `lecture-3.pdf` out of a dialog that had just offered them `.pdf`, and
 * `acceptFiles` sorted it into neither documents nor photos and refused it:
 * "Unsupported file — use JPG, PNG, GIF or WebP". The screen named after PDFs
 * turned one away and then recommended photo formats to a student holding a
 * lecture handout.
 *
 * So the rule, and not the one file that tripped it: every token the picker
 * offers is a file this screen can place — an extension whatever the browser
 * says the type is, a media type when the browser says that type — and the list
 * that is offered is the list that is recognised, because it is now one list.
 *
 * The corpus is put on trial before it is trusted: the old media-type-only
 * detector is reimplemented below, and the sweep fails unless it is caught
 * refusing an offered extension under every type it did not recognise.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { IMAGE_MIME, normalizeImageMime } from "../lib/image-mime";
import {
  DOC_EXTS,
  OFFICE_EXTS,
  PDF_MIME,
  TEXT_EXTS,
  UPLOAD_ACCEPT,
  isDoc,
  isTextNotes,
  uploadFileKind,
  type PickedFile,
  type UploadFileKind,
} from "../lib/upload-file-kind";
import { NOTES_FILE_READ_BYTES, sortPicked, textNotesIn } from "../lib/picked-files";
import { MAX_NOTES_CHARS } from "../lib/notes-limits";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

/** The offer, split back into the things a file dialog matches on. */
const TOKENS = UPLOAD_ACCEPT.split(",");
const EXT_TOKENS = TOKENS.filter((tok) => tok.startsWith("."));
const MIME_TOKENS = TOKENS.filter((tok) => tok.includes("/"));

/**
 * What a browser that recognises the format would report for each extension.
 *
 * Written here rather than read from the app, because these are facts about
 * the world's type registry and not lists this product owns — and because a
 * future extension offered with no entry here should stop the suite rather
 * than quietly go unchecked. The keys are checked against `DOC_EXTS` below.
 */
const REALISTIC: Readonly<Record<string, string>> = {
  pdf: PDF_MIME,
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
};

/** Every extension the picker offers: the documents, then the notes files (w40). */
const ALL_EXTS = [...DOC_EXTS, ...TEXT_EXTS];
const isTextToken = (token: string) => (TEXT_EXTS as readonly string[]).includes(token.slice(1));

/**
 * What a browser that recognises nothing reports. Every one of these is
 * ordinary: "" is Windows with no handler registered and is also what a drag
 * out of an application that supplies no type gives, and the octet-stream
 * spellings are what software that knows it has bytes and no more says.
 */
const UNKNOWN_TYPES = ["", "application/octet-stream", "binary/octet-stream", "application/unknown"];

/** A selection the picker can hand over, and the picker's reason for offering it. */
type Offered = { file: PickedFile; token: string; why: string };

const OFFERED: Offered[] = [
  ...EXT_TOKENS.flatMap((token) => {
    const ext = token.slice(1);
    const types = [...UNKNOWN_TYPES, REALISTIC[ext]].filter((t) => t !== undefined);
    // Both cases of the name. A file dialog matches `accept` case-insensitively
    // and Windows has handed out shouted extensions since it had eight
    // characters to say it in, so LECTURE-3.PDF is a file a student really
    // picks — and it is the same file.
    const names = [`lecture-3${token}`, `LECTURE-3${token.toUpperCase()}`];
    return names.flatMap((name) => types.map((type) => ({
      file: { name, type },
      token,
      why: `offered as ${token}, named "${name}", reported as ${type || "no type at all"}`,
    })));
  }),
  // No extension, because that is the case the media-type half of the offer
  // exists for: a camera roll hands over `IMG_0001` and the type is all there
  // is to go on.
  ...MIME_TOKENS.map((token) => ({
    file: { name: "IMG_0001", type: token },
    token,
    why: `offered as ${token}, reported as ${token}`,
  })),
];

/**
 * The gate on /upload, which is what actually turns a file away: `acceptFiles`
 * sorts a selection into documents and photos and refuses anything in neither.
 * Reimplemented here so the sweep can be run on a plain object, and pinned to
 * the page's own two lines by the tree scan at the bottom — a proxy nobody
 * checks is a proxy that stops being the thing it stands for.
 */
const placed = (f: PickedFile) => textNotesIn([f]) !== null || isDoc(f) || normalizeImageMime(f.type) !== null;

/**
 * How a PDF was recognised before: by what the browser said, and only that.
 * Here so the corpus can be made to prove it still tells the two apart.
 */
function kindByMediaTypeOnly(f: PickedFile): UploadFileKind | null {
  const office = new RegExp(`\\.(${OFFICE_EXTS.join("|")})$`, "i");
  if (f.type === PDF_MIME) return "pdf";
  if (office.test(f.name)) return "office";
  return normalizeImageMime(f.type) !== null ? "photos" : null;
}

test("the offer is a list of real tokens, and the corpus is built from all of them", () => {
  // A sweep over an empty corpus passes in silence, and so does one whose
  // tokens all turned out to be unparseable and were quietly dropped.
  assert.equal(EXT_TOKENS.length + MIME_TOKENS.length, TOKENS.length, `"${UPLOAD_ACCEPT}" holds a token that is neither an extension nor a media type`);
  assert.ok(EXT_TOKENS.length >= 3, `only ${EXT_TOKENS.length} extensions offered — the document half of the picker went missing`);
  assert.ok(MIME_TOKENS.length >= 4, `only ${MIME_TOKENS.length} media types offered — the photo half of the picker went missing`);
  assert.deepEqual(EXT_TOKENS, ALL_EXTS.map((e) => `.${e}`), "the picker offers documents or notes files the kind detector does not list");
  assert.deepEqual(MIME_TOKENS, [...IMAGE_MIME], "the picker offers photo formats the vision API does not take");

  // Every offered extension is exercised under a type a browser would really
  // report for it, as well as under the ones that report nothing.
  for (const ext of ALL_EXTS) {
    assert.ok(REALISTIC[ext], `.${ext} is offered and this test has no idea what a browser calls it`);
    for (const type of [...UNKNOWN_TYPES, REALISTIC[ext]]) {
      assert.ok(
        OFFERED.some((o) => o.file.name.endsWith(`.${ext}`) && o.file.type === type),
        `.${ext} is never tried as "${type || "no type"}"`,
      );
    }
  }
  assert.ok(OFFERED.length >= EXT_TOKENS.length * 5 + MIME_TOKENS.length, `only ${OFFERED.length} offered selections built`);
});

test("the corpus still catches the detector that read a PDF off its media type", () => {
  // The half that matters: this test is worth running only while it can still
  // tell the answer it is checking from the answer it replaced.
  const refused = OFFERED.filter((o) => kindByMediaTypeOnly(o.file) === null);
  assert.ok(
    refused.length >= UNKNOWN_TYPES.length,
    `the old media-type-only detector refused only ${refused.length} of ${OFFERED.length} offered files — ` +
      "the corpus has drifted to selections both answers agree about and is checking nothing",
  );
  for (const type of UNKNOWN_TYPES) {
    assert.ok(
      refused.some((o) => o.file.type === type),
      `nothing in the corpus is an offered file reported as "${type || "no type"}" that the old detector turned away`,
    );
  }
  // And it is not simply refusing everything: a corpus the old answer failed
  // wholesale would satisfy the count above without discriminating either.
  assert.ok(
    OFFERED.length > refused.length,
    "the old detector refused every offered file — the corpus is not telling the two answers apart",
  );
});

test("every file the picker offers is a file the screen takes", () => {
  for (const { file, why } of OFFERED) {
    assert.ok(
      placed(file),
      `"${file.name}" (${why}) is offered by /upload's own file dialog and then refused as unsupported`,
    );
  }
});

test("every file the picker offers is a file the screen can name", () => {
  for (const { file, token, why } of OFFERED) {
    const kind = uploadFileKind([file]);
    // A notes file is not an upload: it is read into the box and posted
    // nowhere, so it has no route kind, and it has to be the box's.
    if (isTextToken(token)) {
      assert.equal(kind, null, `"${file.name}" (${why}) is a notes file and was given the upload kind ${kind}`);
      assert.equal(isTextNotes(file), true, `"${file.name}" (${why}) is offered as notes and not read as notes`);
      continue;
    }
    assert.notEqual(kind, null, `"${file.name}" (${why}) is accepted and then has no kind — a spinner with no sentence beside it`);
    assert.equal(isTextNotes(file), false, `"${file.name}" (${why}) would be read into the notes box as text`);
    // And named as the thing it was offered as, not as some other thing: the
    // kind chooses the extraction route as well as the sentence, so a .pdf
    // read as photos is a PDF posted to the vision API.
    if (token === ".pdf") assert.equal(kind, "pdf", `"${file.name}" (${why}) is offered as a PDF and read as ${kind}`);
    else if (token.startsWith(".")) assert.equal(kind, "office", `"${file.name}" (${why}) is offered as a document and read as ${kind}`);
    else assert.equal(kind, "photos", `"${file.name}" (${why}) is offered as a photo and read as ${kind}`);
  }
});

test("isDoc and uploadFileKind cannot disagree about a selection", () => {
  // They did, and the disagreement was the bug: `acceptFiles` sorts with
  // `isDoc` and the screen speaks with `uploadFileKind`, so a file one of them
  // claimed and the other did not was a file with nowhere to go.
  for (const { file, why } of OFFERED) {
    const kind = uploadFileKind([file]);
    assert.equal(isDoc(file), kind === "pdf" || kind === "office", `"${file.name}" (${why}): isDoc and the kind disagree`);
  }
  // Including for things the picker does not offer, where the two also have to
  // agree — that there is no answer. `notes.pdf.zip` is the near miss the
  // extension test has to survive: it contains every offered extension and is
  // none of them, and a name matched anywhere rather than at its end would
  // post a zip archive to the PDF reader.
  for (const f of [
    { name: "scan.bin", type: "" },
    { name: "IMG_0001", type: "application/octet-stream" },
    { name: "notes.pdf.zip", type: "application/zip" },
    { name: "slides.pptx.gz", type: "" },
  ]) {
    assert.equal(isDoc(f), false, `"${f.name}" is not a document`);
    assert.equal(uploadFileKind([f]), null, `"${f.name}" is nothing this screen handles`);
  }
});

/** The `if (kind === "x") return "/api/y"` pairs in a routeFor body, plus its fallthrough. */
function routesIn(body: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const m of body.matchAll(/kind === "(\w+)"\)\s*return\s*"([^"]+)"/g)) found.set(m[1], m[2]);
  const last = /\n\s*return\s*"([^"]+)";\s*$/m.exec(body.trimEnd());
  if (last) found.set("*", last[1]);
  return found;
}

test("the route parser reads a mapping where there is one and none where there isn't", () => {
  // On known text, because a parser that found nothing anywhere would let the
  // scan below pass over a page that had stopped routing files at all.
  const sample = 'const kind = k(f);\n  if (kind === "pdf") return "/api/extract-pdf";\n  return "/api/extract-image";\n';
  assert.deepEqual([...routesIn(sample)], [["pdf", "/api/extract-pdf"], ["*", "/api/extract-image"]]);
  assert.deepEqual([...routesIn('if (mode === "pdf") setTab("pdf");\n')], [], "a tab switch is not a route");
});

test("every kind the picker can produce is posted to a route that exists", () => {
  const page = withoutComments(src("app/upload/page.tsx"));

  // The gate the sweep above stands in for. If /upload sorts a selection some
  // other way, `placed` is no longer the thing that turns files away and the
  // sweep is checking a rule the screen has stopped following.
  //
  // Two halves, because the gate is no longer written out on this screen: the
  // page has to still be handing its selection to the sort (source), and the
  // sort has to still turn away exactly what `placed` turns away (asked, not
  // matched — a gate checked by the text it is spelled in stops being checked
  // the day someone renames a variable).
  assert.match(page, /sortPicked\(picked,\s*MAX_PHOTOS\)/, "/upload no longer sorts its selection with sortPicked — `placed` above has stopped being the gate");
  // Notes files are taken before the sort ever sees them (the branch is
  // pinned in the next test); everything else is the sort's.
  assert.ok(page.indexOf("textNotesIn(picked)") >= 0 && page.indexOf("textNotesIn(picked)") < page.indexOf("sortPicked(picked, MAX_PHOTOS)"),
    "/upload no longer takes a notes file before it sorts the selection");
  for (const { file, why } of OFFERED) {
    if (textNotesIn([file]) !== null) continue;
    const one = sortPicked([file], 5);
    assert.ok(one !== null && one.ok, `"${file.name}" (${why}) is offered by the picker and the sort turns it away`);
  }
  for (const f of [
    { name: "syllabus.pages", type: "" },
    { name: "clip.mp4", type: "video/mp4" },
  ]) {
    assert.equal(placed(f), false, `"${f.name}" is not something this screen places`);
    const one = sortPicked([f], 5);
    assert.ok(one !== null && !one.ok && one.reason === "unsupported", `"${f.name}" is not refused as unsupported — /upload no longer has the refusal this rule is about`);
  }

  const body = /function routeFor\([\s\S]*?\n\}/.exec(page)?.[0] ?? "";
  const routes = routesIn(body);
  assert.ok(routes.size >= 3, `routeFor maps only ${routes.size} kinds — the extraction routes stopped being read off the kind`);

  const kinds = new Set(OFFERED.filter((o) => !isTextNotes(o.file)).map((o) => uploadFileKind([o.file])));
  assert.deepEqual([...kinds].sort(), ["office", "pdf", "photos"], "the picker cannot produce one of the three kinds");
  for (const kind of kinds) {
    const route = routes.get(String(kind)) ?? routes.get("*");
    assert.ok(route, `nothing routes a ${kind} upload anywhere`);
    assert.ok(
      existsSync(join(ROOT, "app", route, "route.ts")),
      `a ${kind} the picker offers is posted to ${route}, which does not exist`,
    );
  }
});

test("a notes file is read into the box, not refused and not posted", () => {
  // The near misses first: a name with a notes extension inside it, a document
  // that arrived claiming to be text, and the name-less text a share sheet hands
  // over.
  assert.equal(isTextNotes({ name: "notes.txt.zip", type: "application/zip" }), false, "a zip with .txt in its name read as notes");
  assert.equal(isTextNotes({ name: "lecture.pdf", type: "text/plain" }), false, "a PDF reported as text/plain read as notes");
  assert.equal(isTextNotes({ name: "slides.pptx", type: "text/markdown" }), false);
  assert.equal(isTextNotes({ name: "IMG_0001.jpg", type: "image/jpeg" }), false);
  assert.equal(isTextNotes({ name: "README", type: "text/plain; charset=utf-8" }), true, "text with no extension is still notes");
  assert.equal(isTextNotes({ name: "Cells.MD", type: "" }), true, "a shouted .MD with no type is notes");

  // Only a selection that is notes and nothing else is read; the first of them.
  const a = { name: "a.md", type: "" }, b = { name: "b.txt", type: "text/plain" };
  assert.equal(textNotesIn([a, b]), a);
  assert.equal(textNotesIn([]), null);
  assert.equal(textNotesIn([a, { name: "p.jpg", type: "image/jpeg" }]), null);
  // Beside photos or a document, one kind too many: refused, not a silent drop
  // and not "unsupported" — with its own reason since w43, not "mixed", whose
  // sentence is about photos.
  for (const other of [{ name: "p.jpg", type: "image/jpeg" }, { name: "deck.pptx", type: "" }, { name: "x.pdf", type: PDF_MIME }]) {
    const sorted = sortPicked([a, other], 5);
    assert.ok(sorted !== null && !sorted.ok && sorted.reason === "textWithFile", `a notes file with ${other.name} is not refused as notes beside a file`);
  }
  assert.ok(NOTES_FILE_READ_BYTES >= MAX_NOTES_CHARS * 4, "the read stops short of the box's ceiling in a four-byte script");

  // The page: the branch reads the file, fills the box, opens the notes tab and
  // returns before the sort, the size check or any route.
  const page = withoutComments(src("app/upload/page.tsx"));
  const from = page.indexOf("async function acceptFiles(");
  const to = page.indexOf("sortPicked(picked, MAX_PHOTOS)", from);
  assert.ok(from >= 0 && to > from, "acceptFiles moved");
  const head = page.slice(from, to);
  assert.ok(head.includes("const notesFile = textNotesIn(picked);"), "acceptFiles does not look for a notes file");
  const branch = head.slice(head.indexOf("const notesFile = textNotesIn(picked);"));
  // As bytes since w54: `.text()` is UTF-8 only (tests/notes-file-decode.test.ts).
  assert.match(branch, /notesFile\.slice\(0, NOTES_FILE_READ_BYTES\)\.arrayBuffer\(\)/, "the notes file is not read, or not with a bound");
  assert.match(branch, /if \(seq !== pickSeq\.current\) return false;/, "a later pick can be overwritten by this read");
  assert.match(branch, /setNotes\(/, "the notes file never reaches the box");
  assert.match(branch, /setMode\("text"\);\s*setTopicOpen\(false\);\s*return false;\s*\}/, "the box is not shown, the branch falls through to the sort, or a page drop is told the file tab holds it");
  assert.doesNotMatch(branch, /fetch|setDocFiles|\/api\//, "a notes file is posted or held as an upload");
});
