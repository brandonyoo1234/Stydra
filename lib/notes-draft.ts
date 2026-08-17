/**
 * The live-notes transcript autosave, so a refresh mid-lecture isn't a lost
 * lecture.
 *
 * Keyed per account (see lib/user-scope.ts). On a shared computer this screen
 * used to greet the next student who opened it with the previous one's lecture,
 * restored into their editor under a banner offering to carry on where they
 * left off — the most private thing this app stores, handed to a stranger.
 *
 * All three storage operations live here rather than in the page because they
 * are one invariant, not three: what's on screen and what's in storage have to
 * agree, and the order the writes happen in decides whether a failure loses
 * fifty minutes of unrepeatable audio. That is the kind of thing worth a test,
 * and a function inside a client component isn't testable.
 */
import { scopedKey } from "@/lib/user-scope";

export const DRAFT_KEY = "stydra-live-transcript";

/**
 * Adopt a draft written before drafts were keyed to an account.
 *
 * Once, to whoever opens this screen first: the legacy key is removed either
 * way, so the draft stops being shown to every account on the machine. On a
 * shared computer that can hand one real lecture to the wrong student, which
 * is worse than nothing and better than the two alternatives — deleting it
 * outright throws away fifty minutes that can't be recorded again, and leaving
 * it in place is the bug, in perpetuity.
 *
 * The copy is written before the original is removed. The other order is one
 * failed `setItem` away from deleting the lecture outright: quota is per-origin
 * and shared with every other key this app writes, and a `setItem` that throws
 * takes the `return` with it, so the caller never even gets the string back to
 * put on screen. Written first, a failure leaves the legacy key exactly where
 * it was — still readable, still claimable on the next visit.
 *
 * And the copy is read back before the original goes, because ordering alone
 * only covers the failure that throws. `kept` below is the other one: a store
 * that takes the write, raises nothing, and holds nothing. Without the check,
 * the delete on the next line runs on a copy that isn't there, and the fifty
 * minutes this whole module exists for are gone from the machine.
 */
function claimLegacyDraft(scoped: string): string | null {
  const legacy = localStorage.getItem(DRAFT_KEY);
  if (legacy === null) return null;
  // A blank draft is nothing to carry over, but it is still something to stop
  // showing to the next account — so it gets removed without being copied.
  if (legacy.trim() && !kept(scoped, legacy)) return null;
  localStorage.removeItem(DRAFT_KEY);
  return legacy;
}

/**
 * Write `value` at `key` and answer whether the store now has it.
 *
 * A `setItem` that returns is not a `setItem` that stored something. Private
 * mode and a full quota both throw and are caught by the callers; the third
 * failure is quieter and it is the one this app's students are most likely to
 * be in. A link opened from a TikTok profile runs in that app's own webview,
 * where the store may be partitioned, ephemeral, or a stub that accepts every
 * write into nothing — and answers `null` on the very next read.
 * lib/pending-pack.ts has read its write back for exactly this reason since it
 * was written; the module holding a lecture that happened once was still
 * inferring it.
 *
 * The comparison is `=== value` rather than a null check because a store can
 * also keep part of a string. What the caller is about to say out loud is that
 * the whole transcript is on the device.
 *
 * One synchronous string compare against a string the browser has just
 * serialised, on a screen whose other work is a microphone.
 */
function kept(key: string, value: string): boolean {
  localStorage.setItem(key, value);
  return localStorage.getItem(key) === value;
}

/**
 * The draft belonging to this account, or null if there isn't one.
 *
 * Storage can be off — private mode, a blocked third-party context, a full
 * quota — and none of that is worth an error on a screen whose job is to
 * record a lecture. It degrades to "no draft to restore".
 */
export function readDraft(userId: string | null | undefined): string | null {
  const key = scopedKey(DRAFT_KEY, userId);
  if (!key) return null;
  try {
    const saved = localStorage.getItem(key) ?? claimLegacyDraft(key);
    return saved && saved.trim().length > 0 ? saved : null;
  } catch {
    return null;
  }
}

/**
 * Save the transcript so far. Empty clears the draft rather than storing "".
 *
 * Answers whether storage now holds what it was handed. False means the words
 * on screen are the only copy left of a lecture that happened once: storage is
 * off — private mode, or the partitioned context an in-app browser gives a link
 * opened from TikTok, which is how most of this app's students arrive — or the
 * origin's one 5 MB allowance is full, shared as it is with every base64 photo
 * lib/solve-store.ts is holding, or the session hasn't resolved yet and there
 * is no account to key the draft to.
 *
 * This returned nothing at all until now, on the reasoning that the autosave
 * failing is not the recording failing and there is nothing the student could
 * do about it. The first half is true. The second was never true: they can put
 * the transcript somewhere that isn't this tab, and that is the whole distance
 * between a refresh costing a click and costing the lecture. Meanwhile the
 * screen went on printing "Saved on this device as you speak, so a refresh
 * won't lose it" underneath — a promise nothing was checking.
 *
 * It is checked by reading the draft back, not by the write having returned.
 * `true` used to mean only "`setItem` didn't throw", which is a fact about an
 * exception and not about a device: in a store that takes the write and keeps
 * nothing — see `kept` — the screen printed that sentence for the whole
 * lecture, the warning and its copy-out button never appeared, and the refresh
 * it promised to survive emptied the editor. That is this app's own students:
 * they arrive through a link in a TikTok profile, into that app's webview.
 */
export function persistDraft(userId: string | null | undefined, text: string): boolean {
  const key = scopedKey(DRAFT_KEY, userId);
  if (!key) return false;
  try {
    if (text.trim()) return kept(key, text);
    localStorage.removeItem(key);
    // The same question asked of a clear: storage holds what it was handed,
    // and what it was handed was nothing.
    return localStorage.getItem(key) === null;
  } catch {
    // Still swallowed rather than thrown: this is called from inside a speech
    // recognition event handler, and a throw there kills the transcription.
    return false;
  }
}
