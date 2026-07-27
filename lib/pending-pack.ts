/**
 * Carries a pack generated on the public /try page through signup, so the
 * "aha" a stranger just experienced isn't thrown away when they make an
 * account. /try writes it, /claim reads it and saves it to the new user.
 *
 * localStorage (not sessionStorage) on purpose: the Google OAuth round-trip and
 * the email-confirmation link can both land in a new tab.
 */
import { coerceCard, coerceTitle, type Flashcard } from "@/lib/pack-shape";

export type PendingPack = {
  title: string;
  flashcards: Flashcard[];
  savedAt: number;
};

const KEY = "stydra-pending-pack";
// A stale pack shouldn't ambush someone who signs up a week later.
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function savePendingPack(pack: Omit<PendingPack, "savedAt">): void {
  try {
    if (!pack.title || pack.flashcards.length === 0) return;
    localStorage.setItem(KEY, JSON.stringify({ ...pack, savedAt: Date.now() }));
  } catch {
    // storage disabled / full — the funnel still works, it just won't carry over
  }
}

/**
 * The pack /claim is about to insert, or null if there isn't a usable one.
 *
 * Coerced through the same functions the streaming parser uses, not merely
 * shape-checked. What comes back is a JSON string a browser has been holding
 * for up to a week: a quota-truncated write, a version of this app that stored
 * a different shape, or an extension that rewrote the key all produce
 * something `Array.isArray` is perfectly happy with. /claim inserts the result
 * straight into `packs` and it becomes the first thing a new account ever
 * shows — so a half-card is dropped here rather than rendered as a blank one
 * forever, and a pack with nothing left in it is no pack at all.
 */
export function readPendingPack(): PendingPack | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingPack>;

    const title = coerceTitle(parsed?.title, "");
    const flashcards = Array.isArray(parsed?.flashcards)
      ? parsed.flashcards.map(coerceCard).filter((c): c is Flashcard => c !== null)
      : [];
    if (!title || flashcards.length === 0) return null;

    // A missing timestamp is treated as stale rather than fresh: it means this
    // wasn't written by the current savePendingPack, so its age is unknown and
    // "unknown" is the one answer that shouldn't win a seven-day argument.
    if (typeof parsed.savedAt !== "number" || Date.now() - parsed.savedAt > MAX_AGE_MS) {
      clearPendingPack();
      return null;
    }
    return { title, flashcards, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export function clearPendingPack(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

export function hasPendingPack(): boolean {
  return readPendingPack() !== null;
}
