/**
 * A photo of a problem, and what we tell Anthropic that photo is.
 *
 * `lib/photo-downscale.ts` redraws every upload through a canvas to downscale
 * it — it was `app/solve/page.tsx`'s own code until /try and /upload needed the
 * same thing — and it then reported the format it *asked* `toDataURL` for. That is a request,
 * not an instruction: PNG is the only format the HTML spec requires an
 * implementation to encode, and for anything it can't do the spec says to
 * answer PNG instead, silently. No browser encodes GIF — verified in-page:
 * `toDataURL("image/gif")`, `("image/bmp")` and `("image/avif")` all come back
 * `data:image/png`. So a GIF, which both image routes explicitly accept, went
 * up as PNG bytes declared `image/gif`: a request whose own magic bytes
 * contradict its media type, which fails every time and fails as an *upstream*
 * error — "the AI is having trouble" to the student, a provider problem in our
 * logs, for a file we said was fine.
 *
 * None of that is visible in a typecheck or a build, and it needs a real GIF
 * and a real API key to see in a browser. So the decisions live in
 * lib/image-mime.ts as plain functions and are pinned here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  IMAGE_MIME,
  encodeTargetMime,
  normalizeImageMime,
  readDataUrl,
  readImagePayload,
} from "../lib/image-mime";
import { LOCALES } from "../lib/i18n/config";
import { withoutComments } from "./strip-comments";
import { sources } from "./source-scan";

const ROOT = join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

// ── what we can send ────────────────────────────────────────────────────────

test("the accepted formats are the four the vision API takes", () => {
  assert.deepEqual([...IMAGE_MIME].sort(), [
    "image/gif",
    "image/jpeg",
    "image/png",
    "image/webp",
  ]);
});

test("a format the vision API rejects is not normalized into one it accepts", () => {
  for (const bad of ["image/heic", "image/heif", "image/avif", "image/bmp", "image/svg+xml",
                     "image/tiff", "application/pdf", "text/html", "", "image/", "jpeg"]) {
    assert.equal(normalizeImageMime(bad), null, `${bad} should not be sendable`);
  }
});

test("a media type is read without its case or its parameters", () => {
  assert.equal(normalizeImageMime("IMAGE/PNG"), "image/png");
  assert.equal(normalizeImageMime("  image/webp  "), "image/webp");
  assert.equal(normalizeImageMime("image/png; charset=binary"), "image/png");
});

test("jpg and jpeg are the same format", () => {
  assert.equal(normalizeImageMime("image/jpg"), "image/jpeg");
  assert.equal(normalizeImageMime("IMAGE/JPG"), "image/jpeg");
});

test("something that is not a string is not a media type", () => {
  for (const bad of [null, undefined, 0, {}, [], ["image/png"]]) {
    assert.equal(normalizeImageMime(bad), null);
  }
});

// ── what we ask the canvas for ──────────────────────────────────────────────

test("a gif is encoded as something a canvas can actually produce", () => {
  // The whole defect: asking for image/gif gets PNG bytes back, and nobody
  // checked. Ask for what we will actually get.
  assert.equal(encodeTargetMime("image/gif"), "image/jpeg");
});

test("a png stays a png, so a screenshot of slides is not made lossy", () => {
  assert.equal(encodeTargetMime("image/png"), "image/png");
});

test("a jpeg photo is not re-encoded as a different format", () => {
  assert.equal(encodeTargetMime("image/jpeg"), "image/jpeg");
  assert.equal(encodeTargetMime("image/jpg"), "image/jpeg");
});

test("a webp keeps its own format", () => {
  assert.equal(encodeTargetMime("image/webp"), "image/webp");
});

test("a format we cannot send is converted rather than refused", () => {
  // A phone photo arrives as HEIC. The canvas can still decode and re-encode
  // it, so this path is the one that makes iPhone uploads work at all.
  for (const other of ["image/heic", "image/avif", "image/bmp", "", undefined, null]) {
    assert.equal(encodeTargetMime(other), "image/jpeg", `${other} should convert`);
  }
});

test("every format we ask a canvas for is one the vision API accepts", () => {
  for (const source of [...IMAGE_MIME, "image/heic", "image/bmp", "", "nonsense"]) {
    assert.ok(
      (IMAGE_MIME as readonly string[]).includes(encodeTargetMime(source)),
      `${source} produced an unsendable target`,
    );
  }
});

// ── what the browser actually gave us ───────────────────────────────────────

test("the media type a data url declares is the one that gets read back", () => {
  assert.deepEqual(readDataUrl("data:image/webp;base64,AAAA"), {
    mimeType: "image/webp",
    base64: "AAAA",
  });
});

test("a canvas that fell back to png is not reported as the format we asked for", () => {
  // Exactly what a browser answers for toDataURL("image/gif"). If this ever
  // reads image/gif again, we are back to posting bytes that contradict their
  // own label.
  const fellBack = readImagePayload("data:image/png;base64,iVBORw0KGgo=");
  assert.equal(fellBack?.mimeType, "image/png");
  assert.equal(fellBack?.base64, "iVBORw0KGgo=");
});

test("the whole base64 payload survives, punctuation and all", () => {
  // Splitting on "," was fine only because base64 has no commas; padding and
  // the +/ alphabet still have to come through untouched.
  const payload = "aGk+/wAA==";
  assert.equal(readDataUrl(`data:image/jpeg;base64,${payload}`)?.base64, payload);
});

test("a media type carrying parameters is read without them", () => {
  assert.equal(readDataUrl("data:image/png;charset=utf-8;base64,AA")?.mimeType, "image/png");
});

test("an empty canvas is refused instead of uploaded as nothing", () => {
  // A zero-width canvas — an image that decoded to no pixels — answers exactly
  // this, and `split(",")[1]` on it is an empty string we would have posted.
  assert.equal(readDataUrl("data:,"), null);
  assert.equal(readImagePayload("data:,"), null);
  assert.equal(readDataUrl("data:image/png;base64,"), null);
});

test("a data url with no media type at all is refused", () => {
  assert.equal(readDataUrl("data:;base64,AAAA"), null);
  assert.equal(readImagePayload("data:;base64,AAAA"), null);
});

test("a payload that is not base64 encoded is refused rather than sent as base64", () => {
  assert.equal(readDataUrl("data:image/png,%89PNG"), null);
});

test("something that is not a data url is refused", () => {
  const bads: unknown[] = ["https://stydra.xyz/x.png", "", "AAAA", null, undefined, 42, {}];
  // A URL that merely *contains* the shape of one. The prefix check is what
  // rejects this; without it the parser finds ";base64," and reads the query
  // string as a media type.
  bads.push("https://stydra.xyz/x?d=data:image/png;base64,AAAA");
  for (const bad of bads) {
    assert.equal(readDataUrl(bad), null);
    assert.equal(readImagePayload(bad), null);
  }
});

test("a real format we still cannot send is refused after decoding", () => {
  // The FileReader fallback reads whatever the file is. An HEIC read straight
  // off disk must not become an upload claiming to be a JPEG.
  assert.equal(readImagePayload("data:image/heic;base64,AAAA"), null);
  assert.deepEqual(readImagePayload("data:image/jpeg;base64,AAAA"), {
    mimeType: "image/jpeg",
    base64: "AAAA",
  });
});

test("a payload we accept always carries a media type we can send", () => {
  for (const type of ["image/png", "IMAGE/PNG", "image/jpg", "image/gif", "image/webp"]) {
    const payload = readImagePayload(`data:${type};base64,AAAA`);
    assert.ok(payload, `${type} should be sendable`);
    assert.ok(
      (IMAGE_MIME as readonly string[]).includes(payload.mimeType),
      `${type} normalized to ${payload.mimeType}`,
    );
  }
});

// ── the call sites ──────────────────────────────────────────────────────────

/**
 * The one file that draws on a canvas. Read by name here rather than swept for,
 * because every assertion below is about what that drawing does — and a second
 * copy of it somewhere else is the thing the next test guards against.
 */
const CANVAS = "lib/photo-downscale.ts";

test("the canvas sends the media type it produced, not the one it asked for", () => {
  const code = withoutComments(read(CANVAS));
  // Split across two expressions now: the module returns what the canvas
  // wrote, and the caller reads the type off it. So the rule is pinned at both
  // ends — the returned value is `toDataURL`'s own, and the format it was asked
  // for came from the file rather than from a guess.
  assert.match(code, /return drawn \? drawn\.canvas\.toDataURL\(/,
    "the canvas result is not what comes back");
  assert.match(code, /encodeTargetMime\(file\.type\)/,
    "the module picks its own encoding format again");
  assert.match(withoutComments(read("app/solve/page.tsx")), /readImagePayload\(await redrawDataUrl\(file\)\)/,
    "the solver no longer reads the type back off what the canvas produced");
  assert.doesNotMatch(code, /mimeType:\s*outMime/, "still reporting the requested format");
  assert.doesNotMatch(code, /mimeType:\s*"image\//, "still hardcoding a format");
  assert.doesNotMatch(code, /dataUrl\.split\(","\)/, "still splitting the data url by hand");
  // The other consumer takes a File rather than base64, and `toBlob` has the
  // same trapdoor: a format the browser declines comes back as PNG in a Blob
  // whose own `type` says so. Read it back, or the routes are handed a JPEG
  // called a GIF by the other door.
  assert.match(code, /normalizeImageMime\(blob\.type\)/,
    "the file path trusts the format it asked toBlob for");
});

test("the canvas checks its context instead of asserting it", () => {
  // `getContext("2d")!` throwing inside onload settles nothing: the promise
  // stays pending and the upload waits forever with no error to show.
  const code = withoutComments(read(CANVAS));
  assert.doesNotMatch(code, /getContext\("2d"\)!/, "non-null assertion is back");
  assert.match(code, /if\s*\(!ctx\)/, "no null check on the canvas context");
});

test("the canvas paints a background before encoding a format without alpha", () => {
  // Transparent pixels encode as black in JPEG, so a cropped screenshot would
  // reach the model as a black rectangle.
  const code = withoutComments(read(CANVAS));
  const fill = code.indexOf("fillRect(");
  const draw = code.indexOf("drawImage(");
  assert.ok(fill !== -1, "nothing fills the canvas");
  assert.ok(draw !== -1, "nothing draws the image");
  assert.ok(fill < draw, "the fill runs after the image, painting over it");
});

test("the failed-decode fallback does not claim every file is a jpeg", () => {
  const code = withoutComments(read("app/solve/page.tsx"));
  const from = code.indexOf("fileDataUrl(file)");
  assert.notEqual(from, -1, "the read-it-as-it-is fallback is gone");
  const reader = code.slice(from - 200, from + 200);
  assert.doesNotMatch(reader, /"image\/jpeg"/, "the fallback still hardcodes a format");
  assert.match(reader, /readImagePayload\(/, "the fallback does not read the real format");
});

test("no screen redraws a photo itself", () => {
  // Three screens send photos and they used to agree on nothing: /solve redrew
  // at 1600px, /upload measured the picked file and refused the selection
  // whole, /try put eight megabytes on a phone's upstream to earn a 413. The
  // four rules above are asserted of one module, so a screen that grows its own
  // canvas is a screen none of them reach.
  //
  // `app/` only, and deliberately. lib/avatar.ts is the other canvas in this
  // codebase and it is not this one: it square-crops a profile picture to a
  // fixed size at webp 0.85, which is a different job with a different answer,
  // and it sends nothing to a vision model. components/Confetti.tsx draws
  // shapes and encodes nothing at all.
  const drawers: string[] = [];
  for (const [rel, raw] of sources()) {
    if (!rel.startsWith("app/")) continue;
    if (/\.toDataURL\(|\.toBlob\(|drawImage\(/.test(withoutComments(raw))) drawers.push(rel);
  }
  assert.deepEqual(drawers, [], `${drawers.join(", ")} redraws its own photo instead of asking ${CANVAS}`);
});

test("the solve route forwards the media type it validated", () => {
  const code = withoutComments(read("app/api/solve/route.ts"));
  assert.match(code, /normalizeImageMime\(mimeType\)/, "the route does not normalize the type");
  assert.match(code, /media_type:\s*mediaType/, "the route forwards the unvalidated value");
});

test("the photo extractor forwards the media type it validated", () => {
  const code = withoutComments(read("app/api/extract-image/route.ts"));
  assert.match(code, /normalizeImageMime\(file\.type\)/, "the route does not normalize the type");
  // Open-ended after the second argument: what this is about is that the
  // validated value goes where the media type goes, not how many parameters
  // that function has this month.
  assert.match(code, /transcribeImage\(base64, mediaType[,)]/,
    "the route sends the raw file.type it never checked in that form");
});

test("the list of image formats has one home", () => {
  // Three copies of this array is how a format ends up accepted by a route and
  // refused by the page in front of it.
  const literal = /\[\s*"image\/jpeg",\s*"image\/png",\s*"image\/gif",\s*"image\/webp"/;
  for (const rel of [
    "app/solve/page.tsx",
    "lib/photo-downscale.ts",
    "app/api/solve/route.ts",
    "app/api/extract-image/route.ts",
    "lib/vision-extract.ts",
  ]) {
    assert.doesNotMatch(withoutComments(read(rel)), literal, `${rel} redefines the format list`);
  }
  assert.match(read("lib/image-mime.ts"), literal, "lib/image-mime.ts no longer defines it");
});

test("every language names all four formats it will accept", () => {
  // The routes take GIF; every dictionary used to offer three of the four.
  //
  // LOCALES, not a list written out here: a list is right on the day it is
  // written and silently short from the next locale onwards — it was nine
  // names, and Korean would have been the tenth nobody checked.
  for (const locale of LOCALES) {
    const dict = read(`lib/i18n/dictionaries/${locale}.ts`);
    const line = dict.split("\n").find((l) => l.includes("unsupportedImage:"));
    assert.ok(line, `${locale} has no unsupportedImage string`);
    for (const format of ["JPG", "PNG", "GIF", "WebP"]) {
      assert.ok(line.includes(format), `${locale} does not mention ${format}`);
    }
  }
});
