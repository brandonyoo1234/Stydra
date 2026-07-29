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
