/**
 * Two presses, and — the part that was missing — a way back after the first.
 *
 * Two destructive controls on the pack screen ask twice in the same place: the
 * Remove button beside each classmate's name, and the Leave button on a pack
 * somebody shared with you. The first press turned the button red and changed
 * its word; the second press did the thing. Nothing else in the app touched
 * that state, so once a student had armed one of these there was no way to put
 * it back except reloading the page:
 *
 *  - An owner who pressed Remove next to the wrong name had no Cancel. The
 *    button beside that classmate stayed red and one press from removing them
 *    for as long as the screen stayed open — including while the invite panel
 *    was collapsed and the row was nowhere on screen.
 *  - The armed press lands on the same pixels as the press that armed it. Two
 *    quick taps in one spot — the ordinary response to a phone that hasn't
 *    visibly reacted yet — is a removal. The delete-a-pack flow, the most
 *    destructive control in the app, is deliberately not built this way: its
 *    confirmation is a different button, in a different place, next to Cancel.
 *
 * So the state is a target and the moment it was armed, and a press within
 * `CONFIRM_SETTLE_MS` of arming is swallowed. The window is short enough not to
 * be felt by anyone who meant it and long enough to absorb a double tap.
 *
 * A clock that jumps backwards mid-session leaves `now - at` negative and the
 * button unconfirmable, which is the safe direction and not a dead end: Cancel
 * clears the state, and the next press arms it again against the new clock.
 */

/** What is armed, and when. `null` is "nothing is armed". */
export type Armed<T> = { target: T; at: number } | null;

/**
 * How long a freshly armed control ignores presses.
 *
 * Under the ~500ms a browser waits to tell a double tap from two clicks, so a
 * fast double tap is one arm and one swallowed press rather than a removal;
 * far under the time it takes to read the word that changed and press again.
 */
export const CONFIRM_SETTLE_MS = 400;

/**
 * What one press of an arm-then-confirm control means.
 *
 * @returns `act` is whether to do the thing. `armed` is the state to keep,
 *   which stays armed through a confirmed press — the caller clears it when the
 *   work finishes, because a failed removal leaves a row whose button should
 *   still say Confirm.
 *
 * Pressing a different target arms that one instead of confirming the old one:
 * in a list of names, the press that moves the confirmation to another person
 * must never be the press that removes the first.
 */
export function pressConfirm<T>(
  armed: Armed<T>,
  target: T,
  now: number = Date.now(),
): { armed: Armed<T>; act: boolean } {
  if (armed === null || armed.target !== target) return { armed: { target, at: now }, act: false };
  if (now - armed.at < CONFIRM_SETTLE_MS) return { armed, act: false };
  return { armed, act: true };
}

/** Is this the thing the student armed? What draws the button red. */
export function isArmed<T>(armed: Armed<T>, target: T): boolean {
  return armed !== null && armed.target === target;
}
