/**
 * Whether an edit still owes the database a write.
 *
 * /upload is the one screen where a pack is editable the instant it appears,
 * and the only thing that ever sent an edit was the Save button inside that
 * particular editor. Close a step by clicking the next one, tap "New pack", or
 * simply leave — and the rewritten card stayed on screen looking exactly like a
 * card that had been saved, while `/pack/[id]` went on showing the original.
 * The comment above the writer already described the contract it wasn't
 * keeping: there is no Save button to press again, so a dropped write means the
 * rewritten card is gone the moment they navigate away and they never had a
 * hint.
 *
 * An autosave ends the losing and opens two ways to lose more.
 *
 * It can fire when there is no row to write to. "New pack" clears the four
 * arrays and nulls the pack id in a single batch, so an autosave that only
 * watched the content would write those empty arrays straight over the pack the
 * student just spent a month's quota generating.
 *
 * And it can fire on content nobody touched. The generation stream calls
 * `setFlashcards` once per card, every re-render re-runs the effect, and the
 * flush on the way out asks the same question again on every tab switch — so
 * without a comparison the same pack goes over the wire again and again for
 * nothing.
 *
 * Both are the same decision, so this is one function, out here where it can be
 * tested without a browser. What it compares is the payload *as the payload*:
 * the string it stamps is made from the exact object that gets sent, so a fifth
 * editable column cannot be added to the write and forgotten in the comparison.
 */

/** What is on screen, and where it would go. */
export type Draft<T> = {
  /**
   * The row to write to. `null` before the insert has landed, and `null` again
   * the instant "New pack" clears the screen — which is the whole reason the
   * decision is made here rather than by watching the content alone.
   */
  target: number | null;
  /**
   * Whose row it is. Named in the write as well as the id, so a mistaken id
   * matches nothing rather than somebody else's pack — see tests/owned-writes.
   */
  owner: string | null;
  /** Exactly what the update would set, in exactly the shape it would set it. */
  payload: T;
};

/** A write worth making, and the stamp to remember it by once it lands. */
export type PendingWrite<T> = {
  target: number;
  owner: string;
  payload: T;
  /**
   * Record this as the new `written` only after the database has confirmed the
   * row changed. Stamping the attempt instead would turn one failed write into
   * a permanently lost edit: the next comparison would find nothing to do.
   */
  stamp: string;
};

/**
 * A payload as one comparable string.
 *
 * Exported because the row written at generation time has to be stamped too —
 * otherwise the first render after a pack appears sees content that doesn't
 * match a stamp of `null` and writes the pack straight back over itself. Both
 * call sites build the payload through the same helper, because key order is
 * part of the string.
 */
export const stamp = (payload: unknown): string => JSON.stringify(payload);

/**
 * The write `draft` still owes, or `null` if it owes none.
 *
 * `written` is the stamp of the last write the database confirmed, or `null`
 * when nothing has been confirmed yet.
 */
export function pendingWrite<T>(
  draft: Draft<T>,
  written: string | null,
): PendingWrite<T> | null {
  // Falsy rather than `!== null`, matching the guard this replaces exactly: an
  // id of 0 is not a row this app can produce, and an empty string is not a
  // user id, so widening the test here would only ever let through a write
  // guaranteed to match nothing.
  if (!draft.target || !draft.owner) return null;

  const current = stamp(draft.payload);
  if (current === written) return null;

  return { target: draft.target, owner: draft.owner, payload: draft.payload, stamp: current };
}
