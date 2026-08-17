"use client";

/**
 * What may become somebody's avatar, and where it lands.
 *
 * Two screens uploaded whatever they were handed:
 *
 *   const ext = file.name.split(".").pop();
 *   const path = `${userId}.${ext}`;
 *   supabase.storage.from("avatars").upload(path, file, { upsert: true });
 *
 * The only thing standing between that and an arbitrary file was
 * `accept="image/*"` on the input, and `accept` is a filter for the file
 * picker, not a check. Every picker has an "All Files" escape, and a drag-drop
 * or a scripted `DataTransfer` never consults it at all.
 *
 * Three things went wrong from there.
 *
 * The extension came from `file.name`, which is a string the person choosing
 * the file controls. Name it `me.html` and the object is stored as `<uid>.html`
 * in the avatars bucket — which is public, so `getPublicUrl` hands anyone a
 * link to it, and Supabase serves it with the content type the upload declared.
 * That is a page of our choosing on the storage origin: a domain whose response
 * headers we don't set. `image/svg+xml` is the same hole with a friendlier
 * extension, because an SVG is a document that can carry script.
 *
 * There was no size limit, on a screen whose own caption reads "JPG, PNG up to
 * 5MB". A 40 MB photo went straight up. Worse, it came straight back down: the
 * leaderboard and the friends list render every avatar they show at 40 pixels
 * square, so one oversized upload is a cost paid by everyone who ever sees that
 * person, forever.
 *
 * And the file was stored at its original size regardless. An avatar is never
 * displayed above 64px in this app.
 *
 * So: the type is read from the file's own bytes-declared MIME, never its name;
 * the extension is derived from that MIME; the size is capped at the number the
 * caption already promised; and the image is re-encoded small before it goes
 * anywhere. The re-encode is an optimisation and is allowed to fail — a browser
 * that can't decode the format still uploads the original, which has already
 * passed the allowlist and the cap.
 *
 * The allowlist itself lives in lib/avatar-store.ts, with the key shape it
 * decides and the sweep that has to recognise that shape when the account goes.
 */
import { AVATAR_TYPES } from "./avatar-store";

/** The number the "JPG, PNG up to 5MB" caption has always claimed. */
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

/** Twice the largest size this app ever draws an avatar, for retina screens. */
export const AVATAR_EDGE = 256;

/** Why a file was refused. Each one needs a different sentence. */
export type AvatarProblem = "type" | "size" | "empty";

/** For the caption and the too-big message, which must agree with the cap. */
export const MAX_AVATAR_MB = MAX_AVATAR_BYTES / (1024 * 1024);

/**
 * The sentence for a refusal, in the namespace of the screen doing the asking.
 *
 * Distinct on purpose. "Couldn't upload that picture" is the right thing to say
 * about a dropped connection and the wrong thing to say about a 40 MB file or a
 * PDF, because in those two cases the person can fix it in one move and the
 * generic sentence tells them to try the exact same thing again.
 */
export function avatarProblemKey(problem: AvatarProblem, namespace: "settings" | "profile"): string {
  if (problem === "size") return `${namespace}.avatarTooBig`;
  if (problem === "type") return `${namespace}.avatarWrongType`;
  return `${namespace}.avatarFailed`;
}

export type AvatarCheck =
  | { ok: true; path: string; contentType: string }
  | { ok: false; problem: AvatarProblem };

/** A checked, possibly shrunk picture and the object key to put it at. */
export type AvatarUpload =
  | { ok: true; body: Blob; path: string; contentType: string }
  | { ok: false; problem: AvatarProblem };

/**
 * Whether this file may be uploaded, and the object key it gets.
 *
 * The key stays `<uid>.<ext>` because that's the shape `isAvatarKey` sweeps for
 * when an account goes; a file that doesn't match that prefix survives the
 * deletion of the person in it, in a public bucket.
 *
 * The order of the checks is the answer, not an accident. What the file *is*
 * comes first, because both of the other sentences call it a picture — "That
 * picture is over 5MB", "Couldn't upload that picture" — and neither can be
 * said honestly about a PDF. Size used to be asked first, so a 6 MB HEIC
 * straight off an iPhone (the format is not on the allowlist, and `accept` is a
 * picker filter that drag-and-drop ignores) was told to be smaller; the student
 * who cropped it to 3 MB and came back was then told it had never been a
 * picture we could use. Two trips for one refusal, and the first trip's advice
 * could not have worked at any size.
 *
 * `overUploadLimit` in lib/upload-limits.ts orders its two rules on the same
 * reasoning: answer the refusal whose advice can actually be acted on.
 */
export function checkAvatar(file: { type: string; size: number }, userId: string): AvatarCheck {
  if (!userId) return { ok: false, problem: "empty" };

  // `file.type` is the browser's own sniff of the bytes, not part of the name.
  // Some browsers append parameters, e.g. `image/jpeg; charset=binary`.
  const mime = file.type.split(";")[0].trim().toLowerCase();
  const ext = AVATAR_TYPES[mime];
  if (!ext) return { ok: false, problem: "type" };

  // A zero-byte file uploads fine and renders as a broken image, which reads as
  // our bug rather than as the empty file it is.
  if (file.size <= 0) return { ok: false, problem: "empty" };
  if (file.size > MAX_AVATAR_BYTES) return { ok: false, problem: "size" };

  return { ok: true, path: `${userId}.${ext}`, contentType: mime };
}

/**
 * A public URL that changes when the picture does.
 *
 * The object key is derived from the user id, so replacing an avatar reuses the
 * exact URL the old one had — and every cache between here and the person
 * looking keeps serving the old photo. Someone changing their picture and
 * seeing the previous one come back has no way to tell that from a failed
 * upload.
 */
export function cacheBusted(url: string, stamp: number = Date.now()): string {
  return `${url}${url.includes("?") ? "&" : "?"}v=${stamp}`;
}

/**
 * The same picture, no wider than `edge`, re-encoded as WebP.
 *
 * Returns null rather than throwing when the browser can't do it — no decoder
 * for the format, a canvas that won't export, no DOM at all. The caller falls
 * back to the original file, which is already known to be a permitted type
 * under the size cap, so the worst case is the upload we used to do.
 */
export async function shrinkAvatar(file: File, edge: number = AVATAR_EDGE): Promise<Blob | null> {
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") return null;
  try {
    const bitmap = await createImageBitmap(file);
    // Already small enough to be worth leaving alone — re-encoding a 64px PNG
    // as WebP mostly costs it quality.
    if (bitmap.width <= edge && bitmap.height <= edge) {
      bitmap.close();
      return null;
    }
    const scale = edge / Math.max(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.85),
    );
    // A browser without WebP encoding hands back a PNG or nothing; only take
    // the result if it is what we asked for, so the stored extension and the
    // stored bytes can't disagree.
    return blob && blob.type === "image/webp" && blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

/**
 * Everything the two upload screens need, so neither can get half of it right.
 *
 * The shrink changes the format, so the key and the declared content type have
 * to change with it — an object stored as `<uid>.png` containing WebP bytes is
 * the same disagreement between name and content that this module exists to
 * remove, just pointing the other way.
 */
export async function prepareAvatar(file: File, userId: string): Promise<AvatarUpload> {
  const checked = checkAvatar(file, userId);
  if (!checked.ok) return checked;

  const shrunk = await shrinkAvatar(file);
  if (!shrunk) return { ok: true, body: file, path: checked.path, contentType: checked.contentType };
  return { ok: true, body: shrunk, path: `${userId}.webp`, contentType: "image/webp" };
}
