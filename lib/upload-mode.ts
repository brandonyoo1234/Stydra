/**
 * The three things a student can hand over, named once.
 *
 * `/upload` has a tab for each, and the search landing pages are each built
 * around one — and until this existed the two declared the same union
 * separately (`InputMode` in the upload page, `UseCaseInput` in the marketing
 * component) with nothing joining them. That is the same shape as the two other
 * bugs on this branch: a value known on one screen, needed on the next, and no
 * path between them.
 *
 * The concrete cost was that `/pdf-to-flashcards` — headlined "Turn a PDF into
 * flashcards", first step "Upload the PDF — drag it in" — sent its visitor
 * through signup and landed them on `/upload`'s **text** tab, a textarea. The
 * page knew what they were holding, the destination had a tab for it, and the
 * answer was thrown away at the door.
 */
export const UPLOAD_MODES = ["text", "pdf", "youtube"] as const;

export type UploadMode = (typeof UPLOAD_MODES)[number];

/**
 * A `?mode=` value, if it names a tab that exists.
 *
 * Returning `null` rather than a default is deliberate: the caller decides what
 * an unrecognised value means, and `/upload` renders its body with
 * `mode === "text"`-style checks, so a mode matching no tab shows a heading, a
 * row of buttons, and nothing under them. Validating here is what keeps a stale
 * or mistyped link from being an empty form rather than a wrong one.
 */
export function uploadModeFrom(value: string | null | undefined): UploadMode | null {
  return UPLOAD_MODES.includes(value as UploadMode) ? (value as UploadMode) : null;
}

/** Where to send someone who already knows what they want to hand over. */
export function uploadHref(mode: UploadMode): string {
  return `/upload?mode=${mode}`;
}
