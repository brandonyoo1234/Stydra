/**
 * Carries a pack generated on the public /try page through signup, so the
 * "aha" a stranger just experienced isn't thrown away when they make an
 * account. /try writes it, /claim reads it and saves it to the new user.
 *
 * localStorage (not sessionStorage) on purpose: the Google OAuth round-trip and
 * the email-confirmation link can both land in a new tab.
 */
export type PendingPack = {
  title: string;
  flashcards: { question: string; answer: string }[];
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

export function readPendingPack(): PendingPack | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingPack;
    if (
      typeof parsed?.title !== "string" ||
      !Array.isArray(parsed?.flashcards) ||
      parsed.flashcards.length === 0
    ) {
      return null;
    }
    if (typeof parsed.savedAt !== "number" || Date.now() - parsed.savedAt > MAX_AGE_MS) {
      clearPendingPack();
      return null;
    }
    return parsed;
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
