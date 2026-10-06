/**
 * Whether a press on the quiz's Next is one the student meant for Next.
 *
 * Next is drawn on the same render that marks the answer, and on a phone it is
 * pinned above the tab bar. On a short screen (375x667, an in-app browser at
 * 390x664, 320x568) that puts it over the lowest option, so the second tap of
 * a double tap on that option was a press on Next: the question left the
 * screen before the student saw which answer was right, or why.
 *
 * The button cannot simply be disabled for a moment. Focus is handed to it at
 * the press (`useFocusRescue`), `.focus()` on a disabled button does nothing,
 * and a greyed primary button is what was taken out when Next stopped waiting
 * for the explanation. So the button is live and the press is what gets asked
 * about. No React here, so the rule is tested without a renderer
 * (tests/next-press.test.ts).
 */

/**
 * How long after Next appears a press on it is taken to be the tail of the
 * press that made it appear.
 *
 * A double tap is two taps inside 300 ms: that is the window both phone
 * systems use to tell one from two single taps, and it is why mobile browsers
 * once held every click back that long. 400 leaves a third again on top for a
 * slow second tap and a busy main thread, and is still shorter than reading a
 * marked answer and reaching for the button takes, so nobody who means Next
 * meets it.
 */
export const NEXT_PRESS_GUARD_MS = 400;

/**
 * @param shownAt When Next appeared, on the clock `now` is read from, or null
 *   when it was not put there by a press on this visit: a quiz picked back up
 *   on a question already answered has had Next up since before the student
 *   arrived, and their first press is meant.
 * @param now The time of the press.
 */
export function nextPressTaken(shownAt: number | null, now: number): boolean {
  if (shownAt === null) return true;
  const waited = now - shownAt;
  // Anything that is not a short wait is a press: a clock that went backwards
  // or a time that is not a number must not leave a button that never works.
  return !(waited >= 0 && waited < NEXT_PRESS_GUARD_MS);
}

/**
 * A key held down is one press, however many times the keyboard repeats it.
 *
 * Enter on an option marks the answer and focus moves to Next, where the
 * repeats of that same Enter then land, a few every hundred milliseconds for
 * as long as the key is down, each one a click. The window above stops the
 * early ones; nothing but this stops the rest.
 *
 * Only the keys that press a button are held back. Focus sits on Next for as
 * long as the answer is on screen, so every other key the student holds goes
 * through this too, and an arrow or Page Down held to read the explanation
 * below is a scroll: stopping its repeats left the page one step down and
 * stuck there.
 */
export function heldKey(event: { repeat: boolean; key: string }): boolean {
  return event.repeat === true && PRESS_KEYS.has(event.key);
}

/** The keys a browser turns into a click on a focused button ("Spacebar" is the old name some webviews still send). */
const PRESS_KEYS: ReadonlySet<string> = new Set(["Enter", " ", "Spacebar"]);

/**
 * The clock both ends of the rule read: when the answering press was made and
 * when the press on Next was. Monotonic, so a phone correcting its wall clock
 * mid-quiz cannot stretch or shrink the window.
 */
export function pressClock(): number {
  return performance.now();
}
