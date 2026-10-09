/**
 * The photograph a phone takes, and the one this app sends.
 *
 * Every route that reads an image caps it at MAX_IMAGE_BYTES — 3.5 MB, the
 * vision API's ceiling rather than ours — and a phone writes four to eight
 * megabytes per shot. So the ordinary photo of an ordinary page was over the
 * cap before it was framed, and the three screens that take one answered that
 * three different ways:
 *
 *   /solve  redrew it through a canvas at 1600px and sent about 300 KB.
 *   /upload measured the picked file and refused the whole selection. Five
 *           photos of five pages is twenty megabytes against a four-megabyte
 *           wire budget, which is to say its own multi-photo offer could not be
 *           taken up with photos.
 *   /try    sent the file whole — the one screen a bought click lands on, and
 *           the one the advert's "use a photo instead" button belongs to. A
 *           minute of a visitor's upstream to earn a 413 about cropping.
 *
 * lib/photo-downscale.ts is the one redraw. What is pinned here is the
 * arithmetic (which has an edge that rounds a panorama to nothing), the two
 * orderings that make the redraw count for anything — measured after, sent
 * after — and the rule that a redraw which came out *heavier* than the file it
 * replaced is not one. That last is not hypothetical: a 900 KB PNG screenshot
 * re-encodes at 1600px to five megabytes of PNG, and the sentence a student
 * then reads tells them to crop a photo that was never too big.
 *
 * The canvas itself cannot run here — there is no DOM in this suite — so the
 * browser half is read off the source. tests/image-mime.test.ts holds the rules
 * about what the canvas is asked for and what it says it produced.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { MAX_DIMENSION, extensionFor, fitWithin } from "../lib/photo-downscale";
import { IMAGE_MIME, type ImageMime } from "../lib/image-mime";
import { src, sources, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

const LIB = withoutComments(src("lib/photo-downscale.ts"));
const TRY = withoutComments(src("app/try/page.tsx"));
const UPLOAD = withoutComments(src("app/upload/page.tsx"));
const SOLVE = withoutComments(src("app/solve/page.tsx"));

/**
 * A named function's body, braces included.
 *
 * The first brace that opens a line, rather than the first brace: one of these
 * functions returns `Promise<{ base64: string; mimeType: string }>`, and an
 * annotation is not a body — read as one it yields six words of type and every
 * assertion below passes vacuously.
 */
function body(source: string, name: string): string {
  const at = source.indexOf(name);
  assert.notEqual(at, -1, `${name} is gone`);
  const open = /\{\s*\n/.exec(source.slice(at));
  assert.ok(open, `${name} has no body`);
  return block(source, at + open.index);
}

/** Deterministic, so a failure is a failure again tomorrow. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

// ── The arithmetic ─────────────────────────────────────────────────────────

test("nothing is ever enlarged, and nothing under the ceiling is touched", () => {
  // A 900x600 screenshot redrawn at 1600px is a bigger file than the one that
  // arrived, made of pixels that were invented. The only reason to redraw at
  // all is to make something smaller.
  const rand = rng(20260921);
  for (let i = 0; i < 500; i++) {
    const w = 1 + Math.floor(rand() * MAX_DIMENSION);
    const h = 1 + Math.floor(rand() * MAX_DIMENSION);
    assert.deepEqual(fitWithin(w, h), { width: w, height: h }, `${w}x${h} was resized`);
  }
  // And above it, never up on either axis.
  for (let i = 0; i < 500; i++) {
    const w = 1 + Math.floor(rand() * 12000);
    const h = 1 + Math.floor(rand() * 12000);
    const out = fitWithin(w, h);
    assert.ok(out.width <= w && out.height <= h, `${w}x${h} grew to ${out.width}x${out.height}`);
  }
});

test("the long side lands exactly on the ceiling and the short one keeps the shape", () => {
  const rand = rng(20260922);
  const sizes: Array<[number, number]> = [
    [4032, 3024], [3024, 4032], [MAX_DIMENSION + 1, MAX_DIMENSION + 1], [8000, 8000],
  ];
  for (let i = 0; i < 300; i++) {
    sizes.push([MAX_DIMENSION + 1 + Math.floor(rand() * 10000), 1 + Math.floor(rand() * 10000)]);
    sizes.push([1 + Math.floor(rand() * 10000), MAX_DIMENSION + 1 + Math.floor(rand() * 10000)]);
  }
  for (const [w, h] of sizes) {
    const out = fitWithin(w, h);
    assert.equal(Math.max(out.width, out.height), MAX_DIMENSION, `${w}x${h} -> ${out.width}x${out.height}`);
    // Within half a pixel of the source ratio, which is all rounding allows.
    const want = out.width >= out.height ? (h / w) * MAX_DIMENSION : (w / h) * MAX_DIMENSION;
    const got = Math.min(out.width, out.height);
    assert.ok(Math.abs(got - Math.max(1, want)) <= 0.5, `${w}x${h} came back ${out.width}x${out.height}`);
  }
});

test("a panorama does not round away to nothing", () => {
  // The edge the inline arithmetic this replaced had in it: a canvas with a
  // zero dimension encodes to `data:,` — an empty upload, from a file that was
  // perfectly readable.
  for (const [w, h] of [[4000, 2], [2, 4000], [100000, 1], [1, 100000], [3999, 1]]) {
    const out = fitWithin(w, h);
    assert.ok(out.width >= 1 && out.height >= 1, `${w}x${h} came back ${out.width}x${out.height}`);
  }
  // An image with no pixels is the one case that answers zero, because there is
  // nothing to draw and the caller has to stop rather than upload a blank.
  for (const [w, h] of [[0, 0], [0, 100], [100, 0], [-1, 5], [Number.NaN, 5]]) {
    assert.deepEqual(fitWithin(w, h), { width: 0, height: 0 }, `${w}x${h} became a canvas`);
  }
});

test("a re-encoded file is renamed for what it now is", () => {
  // The one that matters: a HEIC the canvas encoded as JPEG keeps `.heic` if
  // nothing renames it, and /upload recognises a file by its extension before
  // anything reads its bytes.
  assert.equal(extensionFor("image/jpeg"), "jpg", "the one the world does not spell after its subtype");
  for (const mime of ["image/png", "image/gif", "image/webp"]) {
    assert.equal(extensionFor(mime as ImageMime), mime.slice("image/".length));
  }
  // Every format lib takes has an answer here, including the ones added after
  // this was written — which is the point of deriving it instead of listing it.
  for (const mime of IMAGE_MIME) {
    const ext = extensionFor(mime);
    assert.match(ext, /^[a-z0-9]+$/, `${mime} spells an extension no file system wants`);
  }
});

test("the ceiling has one home", () => {
  // It was `const MAX_DIMENSION = 1600` inside app/solve/page.tsx, which is
  // exactly why the other two screens never had it.
  const others: string[] = [];
  for (const [rel, raw] of sources()) {
    if (rel === "lib/photo-downscale.ts" || rel.startsWith("tests/")) continue;
    if (/\bMAX_DIMENSION\s*=/.test(withoutComments(raw))) others.push(rel);
  }
  assert.deepEqual(others, [], `${others.join(", ")} sets its own long-side ceiling`);
  assert.equal(MAX_DIMENSION, 1600);
});

// ── It hands the file back rather than failing ─────────────────────────────

test("a browser that cannot redraw gets today's behaviour, not an error", () => {
  const fn = body(LIB, "export async function downscalePhoto(");
  // Four ways a browser answers no — a file it cannot decode, a context it
  // will not give, a `toBlob` that calls back with nothing, and a format it
  // produced that the routes do not take. All four send what was picked.
  const backs = fn.match(/return file;/g) ?? [];
  assert.ok(backs.length >= 3, `only ${backs.length} paths hand the picked file back`);
  assert.doesNotMatch(fn, /\bthrow\b/, "a redraw that didn't work now stops the upload");
  // And every exit is a File: the caller appends this straight to a FormData.
  for (const ret of fn.match(/return [^;]+;/g) ?? []) {
    assert.ok(/return (file|new File\()/.test(ret), `downscalePhoto returns something else: ${ret}`);
  }
  // Same for the decode it rests on: a format the canvas can't read is a fact
  // about the file, not an exception for a caller to hold.
  assert.doesNotMatch(body(LIB, "function decode("), /reject\(/, "decode() rejects again");
});

test("a redraw that came out heavier than the file is not sent", () => {
  // Both paths, because both had the same trapdoor and only one of them is a
  // photograph. `>=` and not `>`: a tie is the original, which needs no
  // re-encode to be exactly as good.
  assert.match(
    body(LIB, "export async function downscalePhoto("),
    /if \(sendable && blob\.size >= file\.size\) return file;/,
    "the file path keeps a re-encode that made the upload bigger",
  );
  assert.match(
    body(SOLVE, "async function prepareImage("),
    /if \(redrawn && base64Bytes\(redrawn\.base64\) <= file\.size\) return redrawn;/,
    "/solve keeps a re-encode that made the upload bigger",
  );
  // The comparison is against the picked file's own bytes. Comparing the redraw
  // against the cap instead would keep a five-megabyte PNG whenever the cap
  // happened to be larger, which is the same bug with a different threshold.
  assert.doesNotMatch(LIB, /MAX_IMAGE_BYTES/, "the redraw has grown a cap of its own");
});

// ── Order: redrawn before it is measured, and before it is sent ────────────

test("/try sends the redrawn photo, not the one the visitor picked", () => {
  const fn = body(TRY, "async function runPhoto(");
  assert.match(fn, /form\.append\("file", await downscalePhoto\(file\)\)/,
    "the demo puts the picked file on the wire again");
  // One append, so there is no second one carrying the original alongside it.
  assert.equal((fn.match(/form\.append\(/g) ?? []).length, 1);
});

test("/upload measures the bytes it is about to send, not the ones it was handed", () => {
  const fn = body(UPLOAD, "async function acceptFiles(");
  const redraw = fn.indexOf("await downscalePhotos(");
  const measure = fn.indexOf("overUploadLimit(");
  const keep = fn.indexOf("setDocFiles(");
  assert.ok(redraw > 0, "the selection is no longer redrawn");
  assert.ok(measure > redraw, "the cap is checked against the files as picked");
  assert.ok(keep > measure, "the selection is kept before it is measured");

  // One name for the redrawn files, carried through both. A second variable
  // here is how a screen weighs one thing and uploads another.
  const named = /(\w+) = await downscalePhotos\(/.exec(fn);
  assert.ok(named, "the redrawn files are not held in anything this can follow");
  assert.match(fn, new RegExp(`overUploadLimit\\(${named[1]}, locale\\)`),
    "the cap is checked against something other than the redrawn files");
  assert.match(fn, new RegExp(`setDocFiles\\(${named[1]}\\)`),
    "the screen keeps something other than the redrawn files");
});

test("a second pick cannot be overtaken by the one it replaced", () => {
  // The redraw is the first thing on this screen that takes long enough for a
  // student to drop a second selection during it, and the loser writing the
  // zone would leave five photos on screen that nothing is going to upload.
  const fn = body(UPLOAD, "async function acceptFiles(");
  assert.match(fn, /const seq = \+\+pickSeq\.current;/, "nothing marks which pick this is");
  assert.match(fn, /if \(seq !== pickSeq\.current\) return false;/, "a superseded pick still writes the screen");
  assert.match(fn, /if \(seq === pickSeq\.current\) setPreparing\(0\);/,
    "a superseded pick clears a spinner it doesn't own");
  // The mark is taken before the first await, or two picks can share a number.
  assert.ok(fn.indexOf("const seq = ") < fn.indexOf("await "), "the pick is numbered after it yields");
});

test("the screen says what it is doing while it does it", () => {
  // A second and a half of a zone that looks exactly as empty as it did before
  // the picker opened reads as a click that didn't land.
  assert.match(UPLOAD, /setPreparing\(chosen\.length\);/, "the count isn't shown while it waits");
  assert.match(UPLOAD, /\{preparing > 0 \? \(/, "the zone has nothing to say about the wait");
  const zone = UPLOAD.slice(UPLOAD.indexOf("{preparing > 0 ? ("));
  assert.match(zone.slice(0, 500), /t\("uploads\.selectedPhotos", \{ count: preparing \}\)/);
  assert.match(zone.slice(0, 500), /t\("common\.loading"\)/);
});
