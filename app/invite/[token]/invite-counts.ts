/**
 * The numbers the invitation's three counted sentences are filled with, and
 * whether its heading is the pack's own name.
 *
 * One function for the screen and for the first-paint table in ./layout.tsx.
 * The table holds each sentence already filled, in every language, so the
 * script can write it before the JavaScript arrives; if the layout counted
 * differently from the screen, a reader would see one number at first paint
 * and another after hydration. Client-safe: InviteView.tsx imports it.
 */
import { displayText } from "@/lib/model-json";

export type InviteCounted = { title: string; cardCount: number; previewCards?: readonly unknown[] };

export type InviteCounts = {
  /** Cards in the sample the route sent. */
  preview: number;
  /**
   * Cards behind the sample. `Math.max` because the count is the stored
   * array's length and the sample is what survived being read as cards.
   */
  rest: number;
  /** The pack has no name of its own, so the heading is `upload.untitledPack`. */
  untitled: boolean;
  /** `{count}` for each counted key that is on the screen. */
  byKey: Partial<Record<string, number>>;
};

export function inviteCounts(invite: InviteCounted): InviteCounts {
  const preview = invite.previewCards?.length ?? 0;
  const rest = Math.max(0, invite.cardCount - preview);
  const byKey: Partial<Record<string, number>> = { "invite.meta": invite.cardCount };
  if (preview > 0) {
    byKey["invite.previewCount"] = preview;
    if (rest > 0) byKey["invite.previewMore"] = rest;
  }
  return { preview, rest, untitled: displayText(invite.title) === null, byKey };
}
