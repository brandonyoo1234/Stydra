/**
 * What /upload's autosave may send, on top of what `pendingWrite` refuses.
 *
 * `pendingWrite` (lib/autosave.ts) answers "is there a row, an owner and a
 * change". That is the whole question on the pack page, where a student can
 * delete a card and an emptier write is what they meant. On /upload it is not
 * enough, and the gap cost a real pack its study guide.
 *
 * "+ New pack" used to stay on screen while a pack was still streaming in. A
 * student who pressed it cleared the three sections, but the run they had
 * walked away from kept reading: its concepts and cards went on painting into
 * the cleared screen, its steps had all arrived already so nothing put those
 * back, and at the end it inserted the whole pack and handed its id to the
 * screen. The autosave then compared what was on screen — no steps, every
 * concept, every card — with the stamp of the row it had just written, found a
 * difference, and PATCHed the row down to match. Five steps in the insert,
 * zero in the row a second later.
 *
 * The page no longer offers the button mid-stream and no longer lets an
 * abandoned run write to the screen. This is the rule underneath both, stated
 * where it can be tested without a browser: /upload has no control that
 * removes a step, a concept or a card — every edit it offers rewrites one in
 * place — so a write with fewer of any of them than the row it would overwrite
 * is never an edit. It is a screen that has fallen out of step with its row,
 * and the row is the one to believe. Nor is anything written while a stream is
 * still arriving: the sections are still growing, and the insert at the end is
 * what saves them.
 */
import { pendingWrite, type Draft, type PendingWrite } from "@/lib/autosave";

/** The three lists a pack row holds, by the column names the write uses. */
export const PACK_SECTIONS = ["study_guide", "key_concepts", "flashcards"] as const;

type Sections = { [K in (typeof PACK_SECTIONS)[number]]: readonly unknown[] };

/** The autosave's draft, plus whether a generation is still streaming in. */
export type EditDraft<T> = Draft<T> & { streaming: boolean };

/**
 * Whether `payload` has fewer items in any section than the row `written`
 * stamped. False when there is no stamp to compare with, or one this can't
 * read — `pendingWrite` has already decided those.
 */
export function shrinksASection(payload: Sections, written: string | null): boolean {
  if (written === null) return false;
  let row: unknown;
  try {
    row = JSON.parse(written);
  } catch {
    return false;
  }
  if (!row || typeof row !== "object") return false;
  return PACK_SECTIONS.some((section) => {
    const had = (row as Record<string, unknown>)[section];
    return Array.isArray(had) && payload[section].length < had.length;
  });
}

/**
 * The write /upload's Save, debounce and flush may send, or null.
 *
 * `pendingWrite`'s answer, withheld while a pack is streaming and whenever it
 * would shrink a section of the row it overwrites.
 */
export function editWrite<T extends Sections>(
  draft: EditDraft<T>,
  written: string | null,
): PendingWrite<T> | null {
  if (draft.streaming) return null;
  const w = pendingWrite(draft, written);
  if (!w || shrinksASection(w.payload, written)) return null;
  return w;
}
