/**
 * What an image actually is, on every path that hands one to the vision API.
 *
 * The list of formats lived in three places — app/solve/page.tsx, its route,
 * and lib/vision-extract.ts — and the browser half of it was reporting the
 * format it *asked* for rather than the one it got.
 *
 * `app/solve/page.tsx` redraws a photo through a canvas to downscale it, and
 * `canvas.toDataURL(type)` treats `type` as a request, not an instruction. PNG
 * is the only format the HTML spec requires an implementation to encode; for
 * anything it can't do, the spec says to answer PNG instead, silently. No
 * browser can encode GIF, so a student who uploaded one got PNG bytes back and
 * we posted them to Anthropic labelled `image/gif` — a payload whose declared
 * media type its own magic bytes contradict. That request cannot succeed, and
 * it fails as an upstream error, which reads to the student as "the AI is
 * broken" and reads in our logs as a provider problem. It would have done it
 * every single time, for a file the route explicitly accepts.
 *
 * So nothing here trusts a requested format. `readImagePayload` reads the media
 * type back out of the data URL the browser produced, because a data URL is
 * self-describing and is therefore the only honest source for it.
 */
import type { Locale } from "./i18n/config";
import { formatList } from "./i18n/format";


/**
 * The media types the Anthropic vision API accepts. The one list — a format
 * accepted by a route and refused by the client (or the reverse) is a file the
 * student can pick and then can't use.
 */
export const IMAGE_MIME = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

export type ImageMime = (typeof IMAGE_MIME)[number];

/**
 * What a file picker is told to offer. `accept` is a filter and not a check —
 * every picker has an "All Files" escape and a drag-drop consults it not at all
 * — so this is a convenience, and the check is `normalizeImageMime` below.
 *
 * It is derived because it was not. /upload's picker was written out by hand as
 * `image/jpeg,image/png,image/webp` and lost the GIF: dragging one in worked,
 * the route accepted it, and the server's own refusal message named GIF as a
 * format to use — but the Browse button greyed it out. The two doors into the
 * same screen disagreed, and only one of them was in this file's list.
 */
export const IMAGE_ACCEPT = IMAGE_MIME.join(",");

/**
 * What each of these is called when a student is the one reading it. Nobody
 * calls a photo an `image/jpeg`; the media type is the machine's name for the
 * format and "JPG" is everyone else's.
 */
export const IMAGE_LABEL: Readonly<Record<ImageMime, string>> = {
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/gif": "GIF",
  "image/webp": "WebP",
};

/**
 * "JPG, PNG, GIF, or WebP" — in the reader's language, with that language's own
 * separator and its own word for "or". Sentences that named the formats were
 * written out ten times each, once per dictionary, and two of them had been
 * three-quarters right since the GIF was added: they are built from this list
 * now, so a fifth format is a sentence in ten languages for free.
 *
 * The joining is lib/i18n/format.ts's, because every other Intl formatter in
 * the app is already there and this one was not — see `formatList` for what
 * that costs. What belongs here is only the list and its labels.
 */
export function imageFormats(locale: Locale): string {
  return formatList(locale, IMAGE_MIME.map((m) => IMAGE_LABEL[m]));
}

/**
 * The canonical spelling of a media type we can send, or null for one we can't.
 *
 * Accepts what real files carry rather than only the exact four strings:
 * `file.type` reaches us from the operating system's own type database, and
 * `image/jpg` — not a registered type, but what a good deal of software writes
 * — is the same format as `image/jpeg`. Returning the canonical form rather
 * than a boolean matters because callers forward this value to the API, and
 * forwarding the spelling the file arrived with is how `image/jpg` becomes a
 * rejected request for a perfectly ordinary photo.
 */
export function normalizeImageMime(value: unknown): ImageMime | null {
  if (typeof value !== "string") return null;
  // `type/subtype; charset=…` — parameters are part of the header, not the type.
  const bare = value.split(";")[0].trim().toLowerCase();
  const canonical = bare === "image/jpg" ? "image/jpeg" : bare;
  return (IMAGE_MIME as readonly string[]).includes(canonical) ? (canonical as ImageMime) : null;
}

/**
 * The format to ask a canvas to encode, for a file of the given type.
 *
 * JPEG for anything we can't keep as-is, because JPEG and PNG are the two every
 * implementation can actually write. GIF is here for a reason worth stating: no
 * browser encodes it, and `drawImage` only ever copied the first frame onto the
 * canvas anyway, so a GIF has already stopped being animated by this point. The
 * choice is between a still JPEG and a PNG mislabelled as a GIF.
 *
 * PNG stays PNG: screenshots of slides are the common case there, and text
 * survives a lossless re-encode better than a lossy one.
 */
export function encodeTargetMime(fileType: unknown): ImageMime {
  const known = normalizeImageMime(fileType);
  if (known === null || known === "image/gif") return "image/jpeg";
  return known;
}

/**
 * The media type and payload a data URL declares — which is not always the one
 * that was asked for. Null when the string isn't a base64 data URL carrying
 * both, so an empty canvas (`toDataURL` answers `"data:,"` for a zero-sized
 * one) can't become an empty upload.
 */
export function readDataUrl(dataUrl: unknown): { mimeType: string; base64: string } | null {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) return null;
  const marker = ";base64,";
  const at = dataUrl.indexOf(marker);
  // Only base64 payloads: the percent-encoded form of a data URL is a different
  // encoding, and handing those bytes over as base64 would be garbage.
  if (at === -1) return null;
  const mimeType = dataUrl.slice("data:".length, at).split(";")[0].trim().toLowerCase();
  const base64 = dataUrl.slice(at + marker.length);
  if (!mimeType || !base64) return null;
  return { mimeType, base64 };
}

/**
 * What to send for an image the browser just encoded: its bytes, and the media
 * type those bytes actually are. Null when the result is unusable — an empty
 * canvas, or a format the API won't take.
 */
export function readImagePayload(dataUrl: unknown): { base64: string; mimeType: ImageMime } | null {
  const parsed = readDataUrl(dataUrl);
  if (!parsed) return null;
  const mimeType = normalizeImageMime(parsed.mimeType);
  return mimeType ? { base64: parsed.base64, mimeType } : null;
}
