/**
 * What a signed-in student had typed on /upload when they pressed a checkout
 * link there, kept for the fresh page that may be what comes back.
 *
 * In Instagram's browser the checkout opens in the same tab, and the page it
 * returns to is not always the one it left. Without this, the student who paid
 * to build a pack from their notes came back to an empty box.
 *
 * It is not lib/pending-notes.ts, although it was for a while. That key belongs
 * to the device: it is written by a stranger on /try who has no account yet,
 * /try restores it to whoever opens the page signed out, and sign-out leaves it
 * where it is. A signed-in student's notes put there were handed to the next
 * person to open /try on the phone, and to a second account signed in on the
 * same tab. So this one is:
 *
 * - **Keyed to the account** (`scopedKey`). Only the student who wrote it can
 *   read it back, and without an account nothing is written at all.
 * - **Kept per tab** (sessionStorage). It is the same tab as the upgrade mark
 *   in lib/plan-refresh.ts, because the checkout that has to be survived is the
 *   one that opened in this tab. When the tab closes, the draft goes with it.
 * - **Taken as it is read**, and kept at most as long as the mark: an hour.
 *
 * It also holds which box the text came out of. The pending-notes store held
 * only text, so the box had to be guessed from the text's length. That guess
 * put a short paragraph of notes back into the topic box.
 */
import { scopedKey } from "@/lib/user-scope";
import { MARK_TTL_MS } from "@/lib/plan-refresh";

export type CheckoutDraft = { box: "notes" | "topic"; text: string };

type Stored = CheckoutDraft & { savedAt: number };

// Not `KEY`: tests/user-scope.test.ts resolves a bare identifier used as a
// storage key by finding its `const` across the whole app.
const CHECKOUT_DRAFT_KEY = "stydra-checkout-draft";

/**
 * Kept as pressed, blank included. A blank draft still says the student left
 * for the checkout from this screen, and that is what the fresh page needs to
 * know to hold back its free wall and say "You're on Pro" instead (see
 * app/upload/page.tsx). Never throws.
 */
export function saveCheckoutDraft(
  userId: string | null | undefined,
  draft: CheckoutDraft,
  now: number = Date.now(),
): void {
  const key = scopedKey(CHECKOUT_DRAFT_KEY, userId);
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify({ box: draft.box, text: draft.text, savedAt: now } satisfies Stored));
  } catch {
    // Private mode, or a full quota. The page the student comes back to is
    // missing the draft, which is where it was before this existed.
  }
}

/** This student's draft, removed as it is read. Null if there is none, it is older than an hour, or it can't be read. */
export function takeCheckoutDraft(userId: string | null | undefined, now: number = Date.now()): CheckoutDraft | null {
  const key = scopedKey(CHECKOUT_DRAFT_KEY, userId);
  if (!key) return null;
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Stored>;
    if (parsed?.box !== "notes" && parsed?.box !== "topic") return null;
    if (typeof parsed.text !== "string") return null;
    if (typeof parsed.savedAt !== "number" || parsed.savedAt > now || now - parsed.savedAt > MARK_TTL_MS) return null;
    return { box: parsed.box, text: parsed.text };
  } catch {
    return null;
  }
}

/** Spent: a pack saved from this screen used what was in the box. Never throws. */
export function clearCheckoutDraft(userId: string | null | undefined): void {
  const key = scopedKey(CHECKOUT_DRAFT_KEY, userId);
  if (!key) return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* Nothing to forget. */
  }
}
