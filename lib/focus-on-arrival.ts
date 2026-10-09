"use client";

import { useEffect, useRef } from "react";

/**
 * Move focus onto the answer the moment it replaces the thing that asked for it.
 *
 * Three of this app's AI screens answer a question by unmounting the block the
 * question was asked from. /solve swaps the upload panel for the hint, and then
 * swaps the "See full solution" button for the solution. /deepdive swaps the
 * subject grid for the article. In every one of those, the control the student
 * just pressed is inside the block that goes away — so focus falls to `<body>`.
 * A keyboard user's next Tab starts again from the top of the document, and a
 * screen reader is left at the top of a page whose middle just changed, with
 * nothing said about it.
 *
 * WCAG 2.2 2.4.3 is the ordering half of this and 3.2.1 is about focus moving
 * *unexpectedly*; what happens here is the other failure, focus destroyed. And
 * the fix is also the announcement: sending focus to the heading of what
 * arrived reads that heading out, which is the right amount to say about an
 * article. A live region would recite the whole thing.
 *
 * The way back is the same failure. /deepdive's "Back to subjects" unmounts
 * itself along with the article, and the student lands on `<body>` again — so
 * the subject grid is an arrival too, and the only thing separating the two
 * directions is which block is on screen.
 *
 * `arrived` is a condition, not the value itself. Passing the article would
 * re-focus on every render that happened to build a new object, which yanks a
 * student out of whatever they had moved on to. A boolean only re-fires when it
 * goes back to false and returns — which is exactly what Regenerate does, and
 * exactly when focus needs moving again.
 *
 * Fired on the change rather than on the value, so a condition that is already
 * true when the screen mounts is not an arrival: the subject grid is what
 * /deepdive opens on, and focusing it on load would skip the page's own heading
 * and its skip link — the "focus moves unexpectedly" half of WCAG 3.2.1, which
 * is the failure this hook exists to avoid rather than to cause. Every caller
 * today starts false, so this only ever removes a way to get it wrong.
 *
 * The target needs `tabIndex={-1}` to be focusable at all. Programmatic focus
 * after a click doesn't match `:focus-visible`, so this doesn't paint a ring
 * around the article for mouse users, and does for keyboard ones.
 */
export function useFocusOnArrival<T extends HTMLElement>(arrived: boolean) {
  const ref = useRef<T>(null);
  // Seeded with the value at mount, so the first run is never a transition.
  const was = useRef(arrived);
  useEffect(() => {
    const justArrived = arrived && !was.current;
    was.current = arrived;
    if (justArrived) ref.current?.focus();
  }, [arrived]);
  return ref;
}

/**
 * Put focus on the control that takes over from one this screen just killed —
 * and only when this screen really did kill it.
 *
 * The hook above moves focus onto something that *arrived*. This is the other
 * half of the same failure: a control that is still on screen and has stopped
 * being one. The quiz's four options are the case it was written for. Picking
 * an answer disables all four — three of them were never going to do anything
 * and the fourth has already done it — and disabling the button the student
 * pressed takes focus off it, because a disabled element cannot hold focus. The
 * browser puts it on `<body>`, so the next Tab starts again at the skip link,
 * a whole page above the one button left to press.
 *
 * So `disabled` on its own trades one defect for another, and this is the rest
 * of it. Not a substitute for `disabled`: a dead control that still takes focus
 * is a control making a claim, and the answer to that is to turn it off and
 * hand focus on, not to leave it reachable.
 *
 * `document.activeElement` is checked rather than assumed, and that check is
 * the whole difference from the hook above. What takes over is not always
 * available in the frame the control dies in — the quiz's Next button spends a
 * wrong answer's explanation request disabled, and focus cannot be moved to a
 * disabled button at all, so `arrived` goes true a second or two later. By then
 * the student may have Tabbed somewhere themselves or opened the tutor, and
 * moving focus out from under them is the WCAG 3.2.1 failure this file's other
 * hook is careful not to cause. Focus still on `<body>` is the evidence that
 * nobody has taken it, and that is the only state worth rescuing.
 */
export function useFocusRescue<T extends HTMLElement>(arrived: boolean) {
  const ref = useRef<T>(null);
  // Seeded at mount, exactly as above: a condition already true when the screen
  // renders is not something this screen took focus away from.
  const was = useRef(arrived);
  useEffect(() => {
    const justArrived = arrived && !was.current;
    was.current = arrived;
    if (!justArrived) return;
    if (!focusIsFree()) return;
    ref.current?.focus();
  }, [arrived]);
  return ref;
}

/**
 * Whether nobody is standing on the focus: it is on `<body>`, or on an element
 * that can no longer hold it.
 *
 * Not `!document.activeElement`: the body is an element, and reads as somebody
 * standing there. And not the body alone, which is what this asked until it
 * was tried in Chrome. A button disabled while it holds focus does not hand
 * the focus to the body at once. Chrome goes on reporting that button as
 * `document.activeElement` through the effects of the render that disabled it
 * and lets go a frame later, so the rescue above looked, saw "somebody", and
 * left the focus to fall to the body behind its back. The quiz's Next button
 * never once received it. An element removed from the page is the same case,
 * in the browsers that keep reporting it.
 *
 * `matches` is asked for `:disabled` and not the `disabled` property, so a
 * button inside a disabled fieldset counts too.
 */
export function focusIsFree() {
  const active = document.activeElement;
  if (!active || active === document.body) return true;
  return !active.isConnected || active.matches(":disabled");
}
