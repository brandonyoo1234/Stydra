import { useState, type ReactNode } from "react";

/**
 * The sample's way on, as a session summary draws it: the node, and whether it
 * is the question (components/TopicStart) that the summary makes room for.
 */
export type HeldBridge = { node: ReactNode; asks: boolean };

const NOTHING: HeldBridge = { node: null, asks: false };

/**
 * What a summary draws for the bridge: what it was when the summary opened,
 * until the summary closes.
 *
 * Which bridge the sample's owner gets waits on a read — `ownsOtherPack` on the
 * pack page — and the answer can land while the summary is on screen: a read
 * slower than the student, or a student who presses Exit on the first card.
 * The answer used to be drawn where it landed, and the 39px "Create new pack"
 * and the summary's 48px icon became the 104px question under the student's
 * eyes, moving everything below it, "Copy link" included. With the read held
 * back until the summary was up, that was a layout shift of 0.033 to 0.042 on
 * every one of the sixteen summaries measured (finished and paused, study and
 * recall, en and si, 390 and 320 wide). On the same walk without the hold,
 * the read answered 3.8 to 19 seconds before the summary opened, so almost
 * everyone is asked; the one it lands late for keeps the button they were
 * shown, and is asked on the next summary.
 *
 * Closed, it holds nothing, so the next summary starts from whatever the page
 * says then. `asks` without a node is not asking.
 */
export function holdBridge(
  held: HeldBridge | null,
  open: boolean,
  node: ReactNode,
  asks: boolean | undefined,
): HeldBridge | null {
  if (!open) return null;
  return held ?? { node: node ?? null, asks: !!node && asks === true };
}

/**
 * `holdBridge` kept across renders. Set during render, and only when it
 * changes — React's pattern for information from previous renders — so the
 * render that opens the summary already draws what it holds, and the pass
 * after it finds nothing to change.
 */
export function useHeldBridge(open: boolean, node: ReactNode, asks: boolean | undefined): HeldBridge {
  const [held, setHeld] = useState<HeldBridge | null>(null);
  const next = holdBridge(held, open, node, asks);
  if (next !== held) setHeld(next);
  return next ?? NOTHING;
}
