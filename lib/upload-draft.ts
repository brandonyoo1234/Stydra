/**
 * What a student has typed into /upload, kept on the device until it becomes
 * a pack.
 *
 * The notes box held its text in React state and nowhere else. A reload, the
 * dashboard link and back, a phone that dropped the tab while the student went
 * to copy the next slide — each one opened /upload on an empty box, and what
 * had been pasted there was gone without a word. For a student building their
 * first pack out of their own notes, that is the whole pack.
 *
 * Kept per account (lib/user-scope.ts), for the reason lib/notes-draft.ts is:
 * on a shared computer a draft keyed to the machine is one student's notes put
 * in front of the next. And read back after every write, like `kept` there —
 * a webview's store can take a write and hold nothing, and "saved" is only
 * worth saying about a draft that is there.
 *
 * Never the sample notes. Those are ours, they already have a pack, and a box
 * that fills itself with them on every visit is a box that is never empty for
 * the student's own.
 *
 * All four operations swallow storage failures. This is a convenience beside
 * the box, not the box: private mode, a full quota or a blocked context
 * degrade to what the screen did before — nothing kept, nothing restored.
 */
import { scopedKey } from "@/lib/user-scope";
import { sampleNotesLocale } from "@/lib/sample-match";

export const UPLOAD_DRAFT_KEY = "stydra-upload-draft";

export type UploadDraft = { notes: string; topic: string; topicOpen: boolean };

/** The part of a draft worth keeping — the sample notes are not the student's. */
function keepable(draft: UploadDraft): UploadDraft {
  const notes = draft.notes.trim() && sampleNotesLocale(draft.notes) === null ? draft.notes : "";
  return { notes, topic: draft.topic, topicOpen: draft.topicOpen };
}

function isEmpty(draft: UploadDraft): boolean {
  return !draft.notes.trim() && !draft.topic.trim();
}

/** Write and read back: see `kept` in lib/notes-draft.ts. */
function kept(key: string, value: string): boolean {
  localStorage.setItem(key, value);
  return localStorage.getItem(key) === value;
}

/**
 * Save what is in the form now. A form with nothing of the student's in it
 * clears the draft instead, so an emptied box stays empty after a reload.
 *
 * Answers whether storage now holds what it was handed.
 */
export function saveUploadDraft(userId: string | null | undefined, draft: UploadDraft): boolean {
  const key = scopedKey(UPLOAD_DRAFT_KEY, userId);
  if (!key) return false;
  try {
    const worth = keepable(draft);
    if (isEmpty(worth)) {
      localStorage.removeItem(key);
      return localStorage.getItem(key) === null;
    }
    return kept(key, JSON.stringify(worth));
  } catch {
    return false;
  }
}

/** This account's draft, or null when there is none or it can't be read. */
export function readUploadDraft(userId: string | null | undefined): UploadDraft | null {
  const key = scopedKey(UPLOAD_DRAFT_KEY, userId);
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const o = parsed as Record<string, unknown>;
    const draft = keepable({
      notes: typeof o.notes === "string" ? o.notes : "",
      topic: typeof o.topic === "string" ? o.topic : "",
      topicOpen: o.topicOpen === true,
    });
    return isEmpty(draft) ? null : draft;
  } catch {
    return null;
  }
}

/** Spent: the pack these notes were for has saved, or the student cleared them. */
export function clearUploadDraft(userId: string | null | undefined): void {
  const key = scopedKey(UPLOAD_DRAFT_KEY, userId);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to do: a store that can't remove can't have been read either.
  }
}

/**
 * Whether the draft goes back into the form, decided on everything else that
 * could have filled it by then.
 *
 * Last in line, on purpose. Notes carried in from /try (`?draft=try`), a
 * subject from onboarding (`?draft=topic`) and what was typed before a
 * checkout are each the student's latest act — they arrived *with* that — and
 * this is only what they left behind the last time. And only into a form that
 * is still empty: the account read this waits on can take seconds, and a
 * student who has started typing by then is not having it replaced.
 */
export function restorableDraft(input: {
  draft: UploadDraft | null;
  carriedFromTry: boolean;
  topicArrival: boolean;
  fromCheckout: boolean;
  notesNow: string;
  topicNow: string;
}): UploadDraft | null {
  const { draft } = input;
  if (!draft || isEmpty(draft)) return null;
  if (input.carriedFromTry || input.topicArrival || input.fromCheckout) return null;
  if (input.notesNow.trim() || input.topicNow.trim()) return null;
  return draft;
}
