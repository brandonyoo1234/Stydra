/**
 * What actually goes on the wire when a student hands this app a photograph.
 *
 * Not the file they picked. A phone camera writes 12 to 48 megapixels into 4 to
 * 8 MB, and every route that reads a photo caps one image at MAX_IMAGE_BYTES —
 * 3.5 MB, under Vercel's own body limit, because it is the vision API's ceiling
 * rather than ours. So the ordinary photograph of an ordinary page, taken on
 * the ordinary phone an advert delivers, was over the cap before the student
 * had finished framing it.
 *
 * The three screens answered that three different ways. /solve redrew the photo
 * through a canvas at 1600px and sent about 300 KB. /upload measured the file
 * and refused the selection — five photos of five pages is twenty megabytes,
 * which is to say the multi-photo path it offers could not be used for photos.
 * /try, the one screen a bought click lands on, sent the file whole: a minute
 * of a phone's upstream to earn a 413 and a sentence about cropping.
 *
 * One redraw, here, for all three. 1600px on the long side is the number /solve
 * had and is kept because it is right — the vision model reads a page of
 * handwriting at it, and a page photographed at 4000px is 4000px of paper
 * grain. What is new is the rule under `downscalePhoto`: a redraw that comes
 * out *heavier* than the file it redrew is not a downscale and is not sent. A
 * 900 KB PNG screenshot re-encodes to five megabytes of PNG, and that is the
 * exact shape of a student being told to crop a photo that was never too big.
 *
 * Nothing here is a cap. Every route still measures what it was sent, and
 * lib/upload-limits.ts is still what the screens ask — this only changes the
 * bytes that get measured. It also fails open in every direction a browser can
 * fail: a file the canvas cannot decode, a `getContext` that answers null in a
 * private window, a `toBlob` that gives back nothing. All of them hand the
 * original file back, which is exactly today's behaviour, and today's refusal.
 */
import { encodeTargetMime, normalizeImageMime, type ImageMime } from "./image-mime";


/** px, on the long side. See the note above for why this number and not another. */
export const MAX_DIMENSION = 1600;

/**
 * How hard to compress. JPEG's default is 0.92 in the one browser that
 * documents one, and a page of handwriting at 0.8 loses the thin strokes a
 * model has to read — the saving is not worth a transcription that guesses.
 */
const QUALITY = 0.92;

/**
 * The extension a re-encoded file is spelled with. Worked out rather than
 * written down: a table of the four formats here would be a fourth copy of
 * lib's list, and the copy that quietly drops the next format lib learns —
 * tests/image-formats.test.ts is the rule that says so. A media type is
 * `<type>/<subtype>` and the subtype is already the extension, in every case
 * but the one the world spells `.jpg`.
 */
export function extensionFor(mime: ImageMime): string {
  const subtype = mime.slice(mime.indexOf("/") + 1);
  return subtype === "jpeg" ? "jpg" : subtype;
}

/**
 * The size to draw an image at: inside a square of `max`, in proportion, and
 * never enlarged.
 *
 * `Math.max(1, …)` is not decoration. A 4000x2 panorama scales its short side
 * to 0.8, which rounds to zero, and a canvas with a zero dimension encodes to
 * `data:,` — an empty upload, from a file that was perfectly readable. The
 * inline arithmetic this replaces had that edge in it.
 */
export function fitWithin(
  width: number,
  height: number,
  max: number = MAX_DIMENSION,
): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  if (width <= max && height <= max) return { width, height };
  return width >= height
    ? { width: max, height: Math.max(1, Math.round((height / width) * max)) }
    : { width: Math.max(1, Math.round((width / height) * max)), height: max };
}

/** The picked file as an `<img>` the canvas can draw, or null when it can't. */
function decode(file: File): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = document.createElement("img");
    // Resolved, never rejected: a format the browser cannot decode is a fact
    // about the file, and the answer to it is to send the file. Throwing here
    // would turn "we could not shrink this" into "we could not read this".
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

/**
 * The photo redrawn onto a canvas, with the format that canvas should be asked
 * for — or null when any step of it didn't work.
 */
async function redraw(file: File): Promise<{ canvas: HTMLCanvasElement; mime: ImageMime } | null> {
  const img = await decode(file);
  if (!img) return null;

  const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight);
  if (width === 0 || height === 0) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const mime = encodeTargetMime(file.type);
  // JPEG has no alpha channel, so transparent pixels encode as black. A
  // screenshot cropped to a transparent background would reach the model as a
  // black rectangle; on paper it is white.
  if (mime === "image/jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }
  // `drawImage` applies the file's own EXIF orientation, which a raw upload
  // does not: the sideways photo every phone takes arrives upright only on
  // this path.
  ctx.drawImage(img, 0, 0, width, height);
  return { canvas, mime };
}

/**
 * The data URL a picked photo redraws to, or null when the browser couldn't.
 *
 * For the caller that wants base64 rather than a file. The media type is read
 * back off the result rather than assumed — `toDataURL`'s argument is a request
 * a browser may decline, and lib/image-mime.ts is the whole story of what that
 * cost. `readImagePayload` there is what turns this into something to send.
 */
export async function redrawDataUrl(file: File): Promise<string | null> {
  const drawn = await redraw(file);
  return drawn ? drawn.canvas.toDataURL(drawn.mime, QUALITY) : null;
}

/** A picked file read as-is, for the path that decided not to redraw it. */
export function fileDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(typeof e.target?.result === "string" ? e.target.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

/** `notes.png` re-encoded as a JPEG is `notes.jpg`, not a PNG full of JPEG. */
function renamed(name: string, mime: ImageMime): string {
  const base = name.replace(/\.[^./\\]*$/, "");
  return `${base || "photo"}.${extensionFor(mime)}`;
}

/**
 * The file to upload for a photo the student picked.
 *
 * The redrawn one when redrawing helped, and the original whenever it didn't —
 * the browser couldn't decode it, the canvas answered nothing, the result came
 * back in a format the API doesn't take, or it came back bigger. Never throws,
 * so no caller has to hold a failure that only means "as you were".
 *
 * The "or it came back bigger" test is skipped for a file the routes would
 * refuse on sight (HEIC off an iPhone, say): there is no sense keeping the
 * original's bytes when the original's format is the thing being fixed.
 */
export async function downscalePhoto(file: File): Promise<File> {
  const drawn = await redraw(file);
  if (!drawn) return file;

  const blob = await new Promise<Blob | null>((resolve) => {
    drawn.canvas.toBlob(resolve, drawn.mime, QUALITY);
  });
  // A Blob's type is the format the canvas actually wrote, not the one it was
  // asked for, so it is the honest one to forward — and the routes read the
  // type off the upload, so a format they refuse has to stop here.
  const written = blob ? normalizeImageMime(blob.type) : null;
  if (!blob || !written) return file;

  const sendable = normalizeImageMime(file.type) !== null;
  if (sendable && blob.size >= file.size) return file;

  return new File([blob], renamed(file.name, written), {
    type: written,
    lastModified: file.lastModified,
  });
}

/**
 * The same, for a selection.
 *
 * One at a time on purpose: five 48-megapixel decodes held at once is around a
 * gigabyte of bitmap, on the phone least able to spare it.
 */
export async function downscalePhotos(files: readonly File[]): Promise<File[]> {
  const out: File[] = [];
  for (const file of files) out.push(await downscalePhoto(file));
  return out;
}
