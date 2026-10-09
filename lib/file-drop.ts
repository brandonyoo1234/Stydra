/**
 * A file dragged or pasted onto a page, taken by the page.
 *
 * A browser's own answer to a file dropped outside a drop zone is to open the
 * file in the tab. On /upload that zone was one label on one of three tabs, so
 * a lecture PDF dragged from Finder onto the notes box replaced the app with a
 * PDF viewer and the draft with nothing. /solve had the same one label, and no
 * ear for a pasted screenshot, which is how a laptop asks about a problem.
 *
 * The decisions live here, away from React and the DOM's globals, so they can
 * be run in a test: what counts as a file drag, which pasted item is the
 * picture, and when the page keeps its hands off.
 */

/** The marker a browser puts in `dataTransfer.types` when files are dragged. */
const FILES = "Files";

/**
 * Is this drag carrying files from outside the page?
 *
 * Selected text, a link and an image dragged within the page all report other
 * types, and each of those has a default the page must leave alone: text
 * dragged into the notes box is how some students move a paragraph.
 */
export function isFileDrag(types: ArrayLike<string> | null | undefined): boolean {
  if (!types) return false;
  return Array.from(types).includes(FILES);
}

/** One entry of `clipboardData.items`, as much of it as is read here. */
export interface ClipItem<F> {
  kind: string;
  type: string;
  getAsFile(): F | null;
}

/** The part of a paste's `clipboardData` that is read here. */
export interface ClipData<F> {
  items?: ArrayLike<ClipItem<F>> | null;
  files?: ArrayLike<F & { type: string }> | null;
}

/**
 * The first picture in a paste, or null when it holds none.
 *
 * `items` first, since a screenshot arrives there; `files` after, for the
 * browsers that fill only that list when a file is copied from a folder.
 */
export function pastedImage<F>(data: ClipData<F> | null | undefined): F | null {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
    const file = item.getAsFile();
    if (file) return file;
  }
  for (const file of Array.from(data.files ?? [])) {
    if (file.type.startsWith("image/")) return file;
  }
  return null;
}

/**
 * Does this paste also carry words?
 *
 * A cell copied from a spreadsheet or a line from a word processor arrives as
 * text and as a picture of that text. Into a text field, the text is the
 * paste.
 */
export function pasteHasText<F>(data: ClipData<F> | null | undefined): boolean {
  return Array.from(data?.items ?? []).some((i) => i.kind === "string" && i.type === "text/plain");
}

/**
 * Does /solve take a picture dropped on the page or pasted, right now?
 *
 * Only while its own picker is drawn: no photo held, and no wall standing
 * where the picker stood. The picker's three inputs are the only other way a
 * photo arrives, and they are not on the page once one is held, so a new
 * photo could never land on an answer being read. The page-wide listeners
 * first asked only "not loading, no wall in the picker's place", and the wall
 * the count raises waits while a photo is on screen: a free student reading
 * the fifth of five answers, photo still above it, pressed Cmd-V with a
 * screenshot on the clipboard and lost the answer and its kept copy to a
 * preview whose Analyze could only be refused. "Try another problem" is
 * hidden at a spent month for that same loss (lib/solve-wall.ts).
 *
 * So the listeners open and close with the picker. A held photo is changed
 * the way it always was, by Clear, which is a press the student meant.
 */
export function takesPagePhoto(screen: { photo: boolean; pickerReplaced: boolean }): boolean {
  return !screen.photo && !screen.pickerReplaced;
}

/** What a page does with the files it is handed. */
export interface PageFileHandlers<L, F> {
  /** Files dropped on the page, outside any zone that took them itself. */
  onDrop: (files: L) => void;
  /** A pasted picture. Left out, pastes are not listened for at all. */
  onPasteImage?: (file: F) => void;
}

interface DragLike<L> {
  defaultPrevented: boolean;
  preventDefault(): void;
  dataTransfer?: { types: ArrayLike<string>; files: L; dropEffect?: string } | null;
}

interface PasteLike<F> {
  defaultPrevented: boolean;
  preventDefault(): void;
  clipboardData?: ClipData<F> | null;
  target?: unknown;
}

/**
 * `window`, or anything that takes listeners the way it does. The listeners
 * are typed on the DOM's own `Event` so the real `window` fits; what each one
 * reads of its event is the narrower shape above.
 */
export interface Listenable {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

/** A field whose own paste is the one the student meant. */
function isTextField(target: unknown): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  if (!el) return false;
  return el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable === true;
}

/**
 * Listen on the whole page for a dropped file and, when asked, a pasted
 * picture. Returns the function that stops listening.
 *
 * `dragover` and `drop` are both answered with `preventDefault` whenever files
 * are what is dragged, whether or not the page then does anything with them:
 * that is what keeps the tab on the app. A drop some zone inside the page has
 * already taken (it called `preventDefault` on its way up) is not handed over
 * a second time. Anything that is not a file drag is not touched.
 */
export function listenForFiles<L, F>(
  target: Listenable,
  handlers: PageFileHandlers<L, F>,
): () => void {
  const onDragOver = (raw: Event) => {
    const event = raw as unknown as DragLike<L>;
    if (!isFileDrag(event.dataTransfer?.types)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  };
  const onDrop = (raw: Event) => {
    const event = raw as unknown as DragLike<L>;
    if (!event.dataTransfer || !isFileDrag(event.dataTransfer.types)) return;
    const taken = event.defaultPrevented;
    event.preventDefault();
    if (!taken) handlers.onDrop(event.dataTransfer.files);
  };
  const onPaste = (raw: Event) => {
    const event = raw as unknown as PasteLike<F>;
    if (event.defaultPrevented || !handlers.onPasteImage) return;
    const file = pastedImage(event.clipboardData);
    if (!file) return;
    if (isTextField(event.target) && pasteHasText(event.clipboardData)) return;
    event.preventDefault();
    handlers.onPasteImage(file);
  };

  target.addEventListener("dragover", onDragOver);
  target.addEventListener("drop", onDrop);
  if (handlers.onPasteImage) target.addEventListener("paste", onPaste);
  return () => {
    target.removeEventListener("dragover", onDragOver);
    target.removeEventListener("drop", onDrop);
    if (handlers.onPasteImage) target.removeEventListener("paste", onPaste);
  };
}
